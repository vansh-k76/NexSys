import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TEST_PORT = 5055;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_PATH = path.resolve('tests/.tmp_phase5_test.db');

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

const CLASSIC_ALLOCATION = [
  [0, 1, 0],
  [2, 0, 0],
  [3, 0, 2],
  [2, 1, 1],
  [0, 0, 2],
];

const CLASSIC_MAX = [
  [7, 5, 3],
  [3, 2, 2],
  [9, 0, 2],
  [2, 2, 2],
  [4, 3, 3],
];

const CLASSIC_AVAILABLE = [3, 3, 2];

test('Phase 5 Integration: Banker Algorithm Safety, Resource-Request & Deadlock Detection', async (t) => {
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

  await t.test('Health endpoint reports phase >= 5', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.ok(body.phase >= 5);
  });

  await t.test('Zod validation blocks Allocation > Max and mismatched dimensions', async () => {
    const allocExceedsMax = await fetch(`${BASE_URL}/api/deadlocks/bankers/safety`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocation: [[3, 0], [0, 1]],
        max: [[2, 2], [1, 1]],
        available: [1, 1],
      }),
    });
    assert.equal(allocExceedsMax.status, 400);

    const badDimensions = await fetch(`${BASE_URL}/api/deadlocks/detect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocation: [[1, 0], [0, 1]],
        request: [[0, 1]],
        available: [0, 0],
      }),
    });
    assert.equal(badDimensions.status, 400);
  });

  await t.test("Banker's Safety Algorithm computes Need matrix and Safe Sequence for classic 5x3 case", async () => {
    const res = await fetch(`${BASE_URL}/api/deadlocks/bankers/safety`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocation: CLASSIC_ALLOCATION,
        max: CLASSIC_MAX,
        available: CLASSIC_AVAILABLE,
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');

    const data = body.data;
    assert.equal(data.label, 'SIMULATED_ALGORITHM');
    assert.equal(data.isSafe, true);
    // Deterministic lowest-index-first scan yields valid Silberschatz sequence <P1, P3, P0, P2, P4>
    assert.deepEqual(data.safeSequence, ['P1', 'P3', 'P0', 'P2', 'P4']);
    assert.deepEqual(data.need, [
      [7, 4, 3],
      [1, 2, 2],
      [6, 0, 0],
      [0, 1, 1],
      [4, 3, 1],
    ]);
    assert.equal(data.steps.length, 5);
    assert.deepEqual(data.steps[4].workAfter, [10, 5, 7]);
    assert.equal(data.ragData.processes.length, 5);
    assert.equal(data.ragData.resources.length, 3);
  });

  await t.test("Banker's Safety Algorithm detects Unsafe State and distinguishes it from immediate deadlock", async () => {
    const res = await fetch(`${BASE_URL}/api/deadlocks/bankers/safety`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocation: [
          [2, 0],
          [1, 1],
        ],
        max: [
          [4, 2],
          [3, 2],
        ],
        available: [1, 0],
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    const data = body.data;
    assert.equal(data.isSafe, false);
    assert.deepEqual(data.safeSequence, []);
    assert.deepEqual(data.unfinishedProcesses, ['P0', 'P1']);
    assert.match(data.explanation, /unsafe state is NOT necessarily an immediate deadlock/i);
  });

  await t.test("Banker's Resource-Request handles GRANTED, DENIED_UNSAFE_STATE, DENIED_EXCEEDS_MAX_CLAIM, and MUST_WAIT", async () => {
    // 1. Safe Grant: P1 requests [1, 0, 2]
    const grantRes = await fetch(`${BASE_URL}/api/deadlocks/bankers/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocation: CLASSIC_ALLOCATION,
        max: CLASSIC_MAX,
        available: CLASSIC_AVAILABLE,
        processIndex: 1,
        request: [1, 0, 2],
      }),
    });
    assert.equal(grantRes.status, 200);
    const grantBody = await grantRes.json();
    assert.equal(grantBody.data.granted, true);
    assert.equal(grantBody.data.decision, 'GRANTED');
    assert.equal(grantBody.data.safetyResult.isSafe, true);
    assert.deepEqual(grantBody.data.safetyResult.available, [2, 3, 0]);

    // 2. Unsafe Rejection: P4 requests [3, 3, 0] -> Available becomes [0, 0, 2], no process can finish
    const unsafeRes = await fetch(`${BASE_URL}/api/deadlocks/bankers/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocation: CLASSIC_ALLOCATION,
        max: CLASSIC_MAX,
        available: CLASSIC_AVAILABLE,
        processIndex: 4,
        request: [3, 3, 0],
      }),
    });
    assert.equal(unsafeRes.status, 200);
    const unsafeBody = await unsafeRes.json();
    assert.equal(unsafeBody.data.granted, false);
    assert.equal(unsafeBody.data.decision, 'DENIED_UNSAFE_STATE');
    // Request was denied, so original safe baseline state is restored
    assert.equal(unsafeBody.data.safetyResult.isSafe, true);
    assert.match(unsafeBody.data.reason, /UNSAFE state.*original state restored/i);

    // 3. Exceeds Max Claim: P1 Need is [1, 2, 2], requesting [2, 0, 0]
    const exceedsRes = await fetch(`${BASE_URL}/api/deadlocks/bankers/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocation: CLASSIC_ALLOCATION,
        max: CLASSIC_MAX,
        available: CLASSIC_AVAILABLE,
        processIndex: 1,
        request: [2, 0, 0],
      }),
    });
    assert.equal(exceedsRes.status, 200);
    const exceedsBody = await exceedsRes.json();
    assert.equal(exceedsBody.data.granted, false);
    assert.equal(exceedsBody.data.decision, 'DENIED_EXCEEDS_MAX_CLAIM');

    // 4. Insufficient Available: P0 Need is [7, 4, 3], requesting [4, 0, 0] > Available [3, 3, 2]
    const waitRes = await fetch(`${BASE_URL}/api/deadlocks/bankers/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocation: CLASSIC_ALLOCATION,
        max: CLASSIC_MAX,
        available: CLASSIC_AVAILABLE,
        processIndex: 0,
        request: [4, 0, 0],
      }),
    });
    assert.equal(waitRes.status, 200);
    const waitBody = await waitRes.json();
    assert.equal(waitBody.data.granted, false);
    assert.equal(waitBody.data.decision, 'MUST_WAIT_INSUFFICIENT_RESOURCES');
  });

  await t.test('Deadlock Detection identifies Single-Instance Wait-For Graph cycles', async () => {
    const res = await fetch(`${BASE_URL}/api/deadlocks/detect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocation: [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        request: [
          [0, 1, 0],
          [0, 0, 1],
          [1, 0, 0],
        ],
        available: [0, 0, 0],
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    const data = body.data;
    assert.equal(data.deadlockDetected, true);
    assert.equal(data.isSingleInstanceSystem, true);
    assert.equal(data.detectionMethod, 'WAIT_FOR_GRAPH_CYCLE');
    assert.ok(data.cycles.length >= 1);
    assert.deepEqual(data.deadlockedProcesses, ['P0', 'P1', 'P2']);
    assert.ok(data.ragData.edges.some((e) => e.inCycle === true));
  });

  await t.test('Deadlock Detection handles Multi-Instance Matrix Reduction (deadlocked & safe)', async () => {
    // Multi-instance deadlocked: P0 can finish (releases [0,1,0]), leaving P1..P4 deadlocked
    const deadRes = await fetch(`${BASE_URL}/api/deadlocks/detect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocation: [
          [0, 1, 0],
          [2, 0, 0],
          [3, 0, 3],
          [2, 1, 1],
          [0, 0, 2],
        ],
        request: [
          [0, 0, 0],
          [2, 0, 2],
          [0, 0, 1],
          [1, 0, 0],
          [0, 0, 2],
        ],
        available: [0, 0, 0],
      }),
    });
    assert.equal(deadRes.status, 200);
    const deadData = (await deadRes.json()).data;
    assert.equal(deadData.deadlockDetected, true);
    assert.equal(deadData.isSingleInstanceSystem, false);
    assert.equal(deadData.detectionMethod, 'MULTI_INSTANCE_MATRIX_REDUCTION');
    assert.deepEqual(deadData.safeReductionOrder, ['P0']);
    assert.deepEqual(deadData.deadlockedProcesses, ['P1', 'P2', 'P3', 'P4']);

    // Multi-instance non-deadlocked: change P2 request from [0,0,1] to [0,0,0]
    const safeRes = await fetch(`${BASE_URL}/api/deadlocks/detect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocation: [
          [0, 1, 0],
          [2, 0, 0],
          [3, 0, 3],
          [2, 1, 1],
          [0, 0, 2],
        ],
        request: [
          [0, 0, 0],
          [2, 0, 2],
          [0, 0, 0],
          [1, 0, 0],
          [0, 0, 2],
        ],
        available: [0, 0, 0],
      }),
    });
    assert.equal(safeRes.status, 200);
    const safeData = (await safeRes.json()).data;
    assert.equal(safeData.deadlockDetected, false);
    assert.deepEqual(safeData.deadlockedProcesses, []);
    assert.equal(safeData.safeReductionOrder.length, 5);
  });
});

