import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TEST_PORT = 5071;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_PATH = path.resolve('tests/.tmp_phase11_test.db');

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

test('Phase 11 Security Hardening, E2E Cycle & Release QA Suite', async (t) => {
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

  await t.test('Health endpoint reports v2.0.0 and Phase 11', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('x-powered-by'), null);

    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.version, '2.0.0');
    assert.equal(body.phase, 11);
  });

  await t.test('Malformed JSON returns 400 INVALID_JSON and >1MB payload returns 413 PAYLOAD_TOO_LARGE', async () => {
    const badJsonRes = await fetch(`${BASE_URL}/api/processes/launch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"program": "COMPUTE_PRIME", ',
    });
    assert.equal(badJsonRes.status, 400);
    const badJsonBody = await badJsonRes.json();
    assert.equal(badJsonBody.code, 'INVALID_JSON');

    const hugePayload = JSON.stringify({ content: 'A'.repeat(1_200_000), path: 'big.txt' });
    const hugeRes = await fetch(`${BASE_URL}/api/files/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: hugePayload,
    });
    assert.equal(hugeRes.status, 413);
    const hugeBody = await hugeRes.json();
    assert.equal(hugeBody.code, 'PAYLOAD_TOO_LARGE');
  });

  await t.test('Security hardening blocks DoS bounds & path traversal across all endpoints', async () => {
    // 1. CPU dispatch duration explosion (> 15000ms)
    const dispatchRes = await fetch(`${BASE_URL}/api/scheduling/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        algorithm: 'FCFS',
        timeQuantum: 2,
        burstScaleMs: 400,
        processes: [{ id: 'P1', arrivalTime: 0, burstTime: 100, priority: 1 }],
      }),
    });
    assert.equal(dispatchRes.status, 400);

    // 2. Oversized procfs fixture (> 64KB)
    const procfsRes = await fetch(`${BASE_URL}/api/telemetry/parse-procfs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stat1: 'cpu  ' + '1 '.repeat(40000),
        stat2: 'cpu  1 2 3 4',
        meminfo: 'MemTotal: 1000 kB',
        loadavg: '0.1 0.2 0.3 1/100 10',
      }),
    });
    assert.equal(procfsRes.status, 400);

    // 3. Matrix DoS (> 320) & Process arbitrary shell rejection
    const matrixRes = await fetch(`${BASE_URL}/api/analytics/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workloadType: 'MATRIX_MULTIPLY', problemSize: 1024, threadCounts: [1, 2] }),
    });
    assert.equal(matrixRes.status, 400);

    const shellRes = await fetch(`${BASE_URL}/api/processes/launch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ program: 'sh -c cat /etc/passwd', count: 1 }),
    });
    assert.equal(shellRes.status, 400);

    // 4. Null byte & traversal defense on Files tree
    const treeNullRes = await fetch(`${BASE_URL}/api/files/tree?path=${encodeURIComponent('foo\0bar')}`);
    assert.equal(treeNullRes.status, 400);

    const treeTraversalRes = await fetch(`${BASE_URL}/api/files/tree?path=${encodeURIComponent('../../etc')}`);
    assert.equal(treeTraversalRes.status, 403);
  });

  await t.test('End-to-End Submission -> Execution -> History Trace -> Analytics CSV cycle', async () => {
    const launchRes = await fetch(`${BASE_URL}/api/processes/launch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        program: 'COMPUTE_PRIME',
        count: 2,
        durationMs: 300,
        label: 'Phase 11 E2E Smoke Job',
      }),
    });
    assert.equal(launchRes.status, 200);
    const launchBody = await launchRes.json();
    const workloadId = launchBody.data.workloadId;
    assert.ok(workloadId);

    const historyRes = await fetch(`${BASE_URL}/api/workloads?search=${encodeURIComponent('Phase 11 E2E')}`);
    assert.equal(historyRes.status, 200);
    const historyBody = await historyRes.json();
    assert.ok(historyBody.workloads.some((w) => w.id === workloadId && w.status === 'COMPLETED'));

    const traceRes = await fetch(`${BASE_URL}/api/workloads/${encodeURIComponent(workloadId)}`);
    assert.equal(traceRes.status, 200);
    const traceBody = await traceRes.json();
    assert.equal(traceBody.processes.length, 2);
    assert.ok(traceBody.runs.length >= 1);

    const csvRes = await fetch(`${BASE_URL}/api/analytics/export?format=csv`);
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes(workloadId));
  });

  await t.test('Release Documentation & Audit Scripts exist cleanly', async () => {
    const requiredDocs = [
      'README.md',
      'ARCHITECTURE.md',
      'SYLLABUS_MAPPING.md',
      'PROJECT_STATUS.md',
      'ACTION_PLAN.md',
      'docs/WSL2_SETUP_MANUAL.md',
      'scripts/audit_engine.sh',
      'execution-engine/tests/engine_unit_tests.cpp',
    ];
    for (const rel of requiredDocs) {
      assert.ok(fs.existsSync(path.resolve(rel)), `Missing required release artifact: ${rel}`);
    }
  });
});

