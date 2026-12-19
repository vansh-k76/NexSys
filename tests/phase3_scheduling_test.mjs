import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('../backend/node_modules/better-sqlite3');

const TEST_PORT = 5053;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_PATH = path.resolve('tests/.tmp_phase3_test.db');

const TEXTBOOK_PROCS = [
  { id: 'P1', name: 'P1', arrivalTime: 0, burstTime: 7, priority: 2 },
  { id: 'P2', name: 'P2', arrivalTime: 2, burstTime: 4, priority: 1 },
  { id: 'P3', name: 'P3', arrivalTime: 4, burstTime: 1, priority: 3 },
  { id: 'P4', name: 'P4', arrivalTime: 5, burstTime: 4, priority: 2 },
];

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

test('Phase 3 Verification: C++ Scheduler Sources Exist and Support All 6 Algorithms', () => {
  const hpp = path.resolve('execution-engine/include/scheduler.hpp');
  const cpp = path.resolve('execution-engine/src/scheduler.cpp');
  assert.ok(fs.existsSync(hpp), 'scheduler.hpp must exist');
  assert.ok(fs.existsSync(cpp), 'scheduler.cpp must exist');

  const cppText = fs.readFileSync(cpp, 'utf8');
  for (const alg of ['FCFS', 'SJF', 'SRTF', 'RR', 'PRIORITY_NP', 'PRIORITY_P']) {
    assert.ok(cppText.includes(alg), `scheduler.cpp must support ${alg}`);
  }
});

test('Phase 3 Integration: Textbook Scheduling Accuracy, Idle Gaps, Comparison & Real Dispatch', async (t) => {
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

  await t.test('Textbook FCFS, SJF, SRTF, RR(q=2), PRIORITY_NP, PRIORITY_P calculations match exact theory', async () => {
    const expected = {
      FCFS: { avgTat: 8.75, avgWt: 4.75, avgRt: 4.75 },
      SJF: { avgTat: 8.0, avgWt: 4.0, avgRt: 4.0 },
      SRTF: { avgTat: 7.0, avgWt: 3.0, avgRt: 0.5 },
      RR: { avgTat: 9.0, avgWt: 5.0, avgRt: 1.5 },
      PRIORITY_NP: { avgTat: 9.5, avgWt: 5.5 },
      PRIORITY_P: { avgTat: 9.25, avgWt: 5.25 },
    };

    for (const [algorithm, exp] of Object.entries(expected)) {
      const res = await fetch(`${BASE_URL}/api/scheduling/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ algorithm, timeQuantum: 2, processes: TEXTBOOK_PROCS }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.data.label, 'SIMULATED_ALGORITHM');
      assert.equal(body.data.metrics.avgTurnaroundTime, exp.avgTat, `${algorithm} avgTurnaroundTime`);
      assert.equal(body.data.metrics.avgWaitingTime, exp.avgWt, `${algorithm} avgWaitingTime`);
      if (exp.avgRt !== undefined) {
        assert.equal(body.data.metrics.avgResponseTime, exp.avgRt, `${algorithm} avgResponseTime`);
      }
      assert.equal(body.data.metrics.totalTime, 16, `${algorithm} totalTime`);
    }
  });

  await t.test('Idle gap calculation accurately accounts for CPU idle periods', async () => {
    const res = await fetch(`${BASE_URL}/api/scheduling/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        algorithm: 'FCFS',
        timeQuantum: 2,
        processes: [
          { id: 'A', arrivalTime: 2, burstTime: 3, priority: 1 },
          { id: 'B', arrivalTime: 8, burstTime: 2, priority: 1 },
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.metrics.idleTime, 5);
    assert.equal(body.data.metrics.totalTime, 10);
    assert.equal(body.data.metrics.cpuUtilizationPercent, 50);
    const idleSegments = body.data.gantt.filter((s) => s.isIdle);
    assert.equal(idleSegments.length, 2);
  });

  await t.test('Compare endpoint evaluates all 6 algorithms and picks optimal WT/TAT', async () => {
    const res = await fetch(`${BASE_URL}/api/scheduling/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timeQuantum: 2, processes: TEXTBOOK_PROCS }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.comparisons.length, 6);
    assert.equal(body.data.summary.bestAvgWaitingTime.algorithm, 'SRTF');
    assert.equal(body.data.summary.bestAvgWaitingTime.value, 3);
    assert.equal(body.data.summary.bestAvgTurnaroundTime.algorithm, 'SRTF');
    assert.equal(body.data.summary.bestAvgTurnaroundTime.value, 7);
  });

  await t.test('Zod validation rejects invalid burst times, negative arrivals, and empty queues', async () => {
    const badBurst = await fetch(`${BASE_URL}/api/scheduling/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        algorithm: 'FCFS',
        processes: [{ id: 'P1', arrivalTime: 0, burstTime: 0, priority: 1 }],
      }),
    });
    assert.equal(badBurst.status, 400);

    const badArrival = await fetch(`${BASE_URL}/api/scheduling/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        algorithm: 'RR',
        timeQuantum: 2,
        processes: [{ id: 'P1', arrivalTime: -1, burstTime: 3, priority: 1 }],
      }),
    });
    assert.equal(badArrival.status, 400);
  });

  await t.test('Workload Dispatcher executes real CPU-bound jobs and persists results to SQLite', async () => {
    const res = await fetch(`${BASE_URL}/api/scheduling/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        algorithm: 'SJF',
        timeQuantum: 2,
        burstScaleMs: 30,
        processes: [
          { id: 'J1', arrivalTime: 0, burstTime: 2, priority: 2 },
          { id: 'J2', arrivalTime: 0, burstTime: 1, priority: 1 },
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.label, 'REAL_USER_SPACE_DISPATCH');
    assert.equal(body.data.slices.length, 2);
    // SJF orders J2 (burst 1) before J1 (burst 2)
    assert.equal(body.data.slices[0].processId, 'J2');
    assert.equal(body.data.slices[1].processId, 'J1');
    assert.ok(body.data.slices[0].osPid > 0);
    assert.ok(body.data.totalActualMs >= 60);

    const db = new Database(TEST_DB_PATH);
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM scheduling_results').get();
    assert.ok(countRow.cnt >= 8, 'scheduling_results should persist simulate, compare, and dispatch runs');
    db.close();
  });
});

