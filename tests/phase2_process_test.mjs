import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('../backend/node_modules/better-sqlite3');

const TEST_PORT = 5052;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_PATH = path.resolve('tests/.tmp_phase2_test.db');

async function waitForServer(url, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Backend server failed to become ready in time');
}

test('Phase 2 Verification: C++ Engine POSIX Process Manager Sources', () => {
  const hppPath = path.resolve('execution-engine/include/process_manager.hpp');
  const cppPath = path.resolve('execution-engine/src/process_manager.cpp');
  const mainPath = path.resolve('execution-engine/src/main.cpp');
  const cmakePath = path.resolve('execution-engine/CMakeLists.txt');

  assert.ok(fs.existsSync(hppPath), 'process_manager.hpp must exist');
  assert.ok(fs.existsSync(cppPath), 'process_manager.cpp must exist');

  const cpp = fs.readFileSync(cppPath, 'utf8');
  for (const symbol of ['::fork(', '::execve(', '::waitpid(', '::pipe(', 'CLOCK_MONOTONIC', '/proc/', 'SIGTERM']) {
    assert.ok(cpp.includes(symbol), `process_manager.cpp must implement ${symbol}`);
  }

  const main = fs.readFileSync(mainPath, 'utf8');
  for (const action of ['FORK_EXEC', 'IPC_PIPE', 'ZOMBIE_ORPHAN', 'INSPECT_PROC']) {
    assert.ok(main.includes(action), `main.cpp must dispatch action ${action}`);
  }

  const cmake = fs.readFileSync(cmakePath, 'utf8');
  assert.ok(cmake.includes('src/process_manager.cpp'), 'CMakeLists.txt must compile process_manager.cpp');
});

test('Phase 2 Integration: Backend Process API, Validation, IPC, Lifecycle & Cancellation', async (t) => {
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }

  const serverProc = spawn(process.execPath, ['backend/dist/server.js'], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB_PATH,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  t.after(() => {
    if (!serverProc.killed) {
      serverProc.kill('SIGTERM');
    }
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${TEST_DB_PATH}${suffix}`;
      if (fs.existsSync(f)) {
        try {
          fs.unlinkSync(f);
        } catch {
          // ignore on Windows lock timing
        }
      }
    }
  });

  await waitForServer(BASE_URL);

  await t.test('Health endpoint reports Phase >= 2 and connected DB', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.ok(body.phase >= 2, 'Health phase should be >= 2');
    assert.equal(body.services.database, 'connected');
  });

  await t.test('Migration 002 columns exist on processes table', () => {
    const db = new Database(TEST_DB_PATH);
    const cols = db.prepare('PRAGMA table_info(processes)').all().map((c) => c.name);
    assert.ok(cols.includes('execution_mode'), 'processes.execution_mode must exist');
    assert.ok(cols.includes('duration_ms'), 'processes.duration_ms must exist');
    assert.ok(cols.includes('details_json'), 'processes.details_json must exist');
    db.close();
  });

  await t.test('Zod validation blocks arbitrary commands and out-of-range parameters', async () => {
    const badProgram = await fetch(`${BASE_URL}/api/processes/fork-exec`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ program: 'rm -rf /', count: 1, durationMs: 500 }),
    });
    assert.equal(badProgram.status, 400);

    const badCount = await fetch(`${BASE_URL}/api/processes/launch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ program: 'SLEEP_WORKER', count: 50, durationMs: 500 }),
    });
    assert.equal(badCount.status, 400);

    const badPipe = await fetch(`${BASE_URL}/api/processes/ipc-pipe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload: '', transform: 'UPPERCASE_CHECKSUM' }),
    });
    assert.equal(badPipe.status, 400);

    const badHold = await fetch(`${BASE_URL}/api/processes/zombie-orphan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'BOTH', holdMs: 999999 }),
    });
    assert.equal(badHold.status, 400);
  });

  await t.test('Fork-Exec spawns real child processes and persists to SQLite', async () => {
    const res = await fetch(`${BASE_URL}/api/processes/fork-exec`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ program: 'ECHO_ENV', count: 2, durationMs: 200 }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.data.processes.length, 2);
    for (const p of body.data.processes) {
      assert.ok(p.pid > 0, 'Child PID must be positive');
      assert.ok(p.ppid > 0, 'Parent PID must be positive');
      assert.equal(p.exit_code, 0);
    }

    const listRes = await fetch(`${BASE_URL}/api/processes?workloadId=${body.data.workloadId}`);
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.processes.length, 2);
  });

  await t.test('POSIX Pipe IPC verifies byte integrity across child pipe', async () => {
    const res = await fetch(`${BASE_URL}/api/processes/ipc-demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payload: 'NexSys Pipe Check',
        transform: 'UPPERCASE_CHECKSUM',
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.integrityVerified, true);
    assert.equal(body.data.bytesWritten, 17);
    assert.ok(body.data.outputPayload.startsWith('NEXSYS PIPE CHECK [CRC31='));
    assert.ok(body.data.childPid > 0);
  });

  await t.test('Zombie & Orphan lifecycle completes with deterministic cleanup', async () => {
    const res = await fetch(`${BASE_URL}/api/processes/zombie-demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'BOTH', holdMs: 300 }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.zombie.observedProcState, 'Z');
    assert.equal(body.data.zombie.reapedCleanly, true);
    assert.equal(body.data.orphan.adoptedPpid, 1);
    assert.equal(body.data.orphan.selfTerminated, true);
  });

  await t.test('Graceful cancellation terminates running workload early', async () => {
    const launchPromise = fetch(`${BASE_URL}/api/processes/launch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ program: 'SLEEP_WORKER', count: 1, durationMs: 8000 }),
    });

    let activeWid = null;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const listRes = await fetch(`${BASE_URL}/api/processes`);
      const listBody = await listRes.json();
      if (listBody.activeWorkloads && listBody.activeWorkloads.length > 0) {
        activeWid = listBody.activeWorkloads[0];
        break;
      }
    }
    assert.ok(activeWid, 'Active workload ID must be registered during execution');

    const cancelRes = await fetch(`${BASE_URL}/api/processes/${activeWid}/cancel`, {
      method: 'POST',
    });
    assert.equal(cancelRes.status, 200);
    const cancelBody = await cancelRes.json();
    assert.equal(cancelBody.data.cancelled, true);

    const launchRes = await launchPromise;
    const launchBody = await launchRes.json();
    assert.equal(launchBody.data.cancelled, true);
  });
});

