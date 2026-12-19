import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { io } = require('../frontend/node_modules/socket.io-client');

const TEST_PORT = 5058;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_PATH = path.resolve('tests/.tmp_phase8_test.db');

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

test('Phase 8 Verification: C++ ProcFS Telemetry Probe Sources', () => {
  const hppPath = path.resolve('execution-engine/include/telemetry_probe.hpp');
  const cppPath = path.resolve('execution-engine/src/telemetry_probe.cpp');
  assert.ok(fs.existsSync(hppPath), 'telemetry_probe.hpp must exist');
  assert.ok(fs.existsSync(cppPath), 'telemetry_probe.cpp must exist');

  const cppSrc = fs.readFileSync(cppPath, 'utf8');
  for (const sym of ['/proc/stat', '/proc/meminfo', '/proc/loadavg', 'getrusage', 'RUSAGE_CHILDREN']) {
    assert.ok(cppSrc.includes(sym), `telemetry_probe.cpp must reference ${sym}`);
  }
});

test('Phase 8 Integration: Host Telemetry, ProcFS Parsing, SQLite History & Socket.io 1s Stream', async (t) => {
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);

  const serverProc = spawn(process.execPath, ['backend/dist/server.js'], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB_PATH,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  t.after(() => {
    if (!serverProc.killed) serverProc.kill('SIGTERM');
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${TEST_DB_PATH}${suffix}`;
      if (fs.existsSync(f)) {
        try {
          fs.unlinkSync(f);
        } catch {
          // ignore
        }
      }
    }
  });

  await waitForServer(BASE_URL);

  await t.test('Health endpoint reports phase >= 8', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.ok(body.phase >= 8);
  });

  await t.test('Live telemetry endpoint returns genuine CPU, memory, loadavg, rusage & workloads', async () => {
    const res = await fetch(`${BASE_URL}/api/telemetry/current`);
    assert.equal(res.status, 200);
    const snap = (await res.json()).data;

    assert.ok(snap.source === 'PROCFS_LINUX' || snap.source === 'NODE_OS_HOST');
    assert.ok(snap.cpu.cores >= 1);
    assert.ok(snap.cpu.totalPercent >= 0 && snap.cpu.totalPercent <= 100);
    assert.ok(snap.memory.totalMb > 0);
    assert.ok(snap.memory.usedMb >= 0);
    assert.ok(typeof snap.loadavg.load1m === 'number');
    assert.ok(snap.rusage.maxRssKb > 0);
    assert.ok(typeof snap.workloads.totalWorkloads === 'number');
  });

  await t.test('ProcFS parser computes exact CPU delta, Meminfo & Loadavg from Linux /proc fixtures', async () => {
    const badRes = await fetch(`${BASE_URL}/api/telemetry/parse-procfs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stat1: 'bad', stat2: 'bad', meminfo: 'bad', loadavg: 'bad' }),
    });
    assert.equal(badRes.status, 400);

    const fixtureRes = await fetch(`${BASE_URL}/api/telemetry/parse-procfs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stat1: 'cpu  1000 100 300 8400 200 0 0 0 0 0\ncpu0 500 50 150 4200 100 0 0 0 0 0',
        stat2: 'cpu  1250 150 400 8900 300 0 0 0 0 0\ncpu0 625 75 200 4450 150 0 0 0 0 0',
        meminfo: [
          'MemTotal:       16384000 kB',
          'MemFree:         2048000 kB',
          'MemAvailable:    8192000 kB',
          'Buffers:          512000 kB',
          'Cached:          4096000 kB',
        ].join('\n'),
        loadavg: '1.42 0.98 0.76 3/412 18422',
      }),
    });
    assert.equal(fixtureRes.status, 200);
    const data = (await fixtureRes.json()).data;

    // Total delta = 250+50+100+500+100 = 1000 ticks. Idle+iowait delta = 600 -> CPU busy = 40%
    assert.equal(data.cpu.totalPercent, 40);
    assert.equal(data.cpu.userPercent, 30);
    assert.equal(data.cpu.systemPercent, 10);
    assert.equal(data.cpu.iowaitPercent, 10);

    assert.equal(data.memory.totalMb, 16000);
    assert.equal(data.memory.availableMb, 8000);
    assert.equal(data.memory.usedMb, 8000);
    assert.equal(data.memory.usedPercent, 50);

    assert.equal(data.loadavg.load1m, 1.42);
    assert.equal(data.loadavg.runnableEntities, 3);
    assert.equal(data.loadavg.totalEntities, 412);
  });

  await t.test('Telemetry probe persists samples into SQLite system_metrics history', async () => {
    const probeRes = await fetch(`${BASE_URL}/api/telemetry/probe`, { method: 'POST' });
    assert.equal(probeRes.status, 200);

    const histRes = await fetch(`${BASE_URL}/api/telemetry/history?limit=10`);
    assert.equal(histRes.status, 200);
    const history = (await histRes.json()).data;
    assert.ok(Array.isArray(history) && history.length >= 2);
    assert.ok(typeof history[0].cpuPercent === 'number');
    assert.ok(history[0].memoryTotalMb > 0);
  });

  await t.test('Socket.io broadcasts metrics:updated ticks from background polling loop', async () => {
    const socket = io(BASE_URL, {
      transports: ['websocket'],
      reconnection: false,
    });

    const received = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        socket.disconnect();
        reject(new Error('Did not receive metrics:updated within 3000ms'));
      }, 3000);

      socket.on('metrics:updated', (payload) => {
        clearTimeout(timeout);
        socket.disconnect();
        resolve(payload);
      });

      socket.on('connect_error', (err) => {
        clearTimeout(timeout);
        socket.disconnect();
        reject(err);
      });
    });

    assert.ok(received.cpu && typeof received.cpu.totalPercent === 'number');
    assert.ok(received.memory && received.memory.totalMb > 0);
  });
});

