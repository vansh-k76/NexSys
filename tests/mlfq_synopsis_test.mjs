import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TEST_PORT = 5085;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_PATH = path.resolve('tests/.tmp_mlfq_test.db');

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

test('MLFQ Verification: Per-Queue Algorithm Selection, Demotions & Aging', async (t) => {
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

  await t.test('POST /api/mlfq/simulate supports selecting algorithm per queue (RR, SJF, FCFS)', async () => {
    const res = await fetch(`${BASE_URL}/api/mlfq/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        processes: [
          { id: 'P1', name: 'Interactive', arrivalTime: 0, burstTime: 2, priority: 1 },
          { id: 'P2', name: 'ComputeHog', arrivalTime: 1, burstTime: 14, priority: 2 },
          { id: 'P3', name: 'BatchTask', arrivalTime: 4, burstTime: 6, priority: 2 },
        ],
        queueAlgorithms: ['RR', 'RR', 'SJF', 'FCFS'],
        queueQuanta: [2, 4, 8, 16],
        agingThreshold: 15,
      }),
    });

    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.status, 'ok');
    const data = json.data;

    assert.equal(data.algorithm, 'MLFQ');
    assert.deepEqual(data.queueAlgorithms, ['RR', 'RR', 'SJF', 'FCFS']);
    assert.deepEqual(data.queueQuanta, [2, 4, 8, 16]);
    assert.ok(data.gantt.length > 0, 'Must have gantt segments');
    assert.ok(data.timeline.length > 0, 'Must have queue snapshots');

    // Verify P2 demotion
    const p2Metrics = data.processes.find((p) => p.id === 'P2');
    assert.ok(p2Metrics, 'P2 metrics must exist');
    assert.ok(p2Metrics.demotions >= 2, 'P2 must be demoted at least twice');
  });

  await t.test('POST /api/mlfq/priority-inheritance verifies priority inversion fix', async () => {
    const res = await fetch(`${BASE_URL}/api/mlfq/priority-inheritance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enablePriorityInheritance: true,
        lowPriorityArrivalTime: 0,
        lowPriorityBurstTime: 8,
        lowPriorityCriticalStart: 2,
        lowPriorityCriticalDuration: 4,
        medPriorityArrivalTime: 3,
        medPriorityBurstTime: 6,
        highPriorityArrivalTime: 4,
        highPriorityBurstTime: 4,
        highPriorityCriticalDuration: 2,
      }),
    });

    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.status, 'ok');

    const { withoutPip, withPip } = json.data;
    assert.equal(withoutPip.metrics.priorityInversionOccurred, true);
    assert.equal(withPip.metrics.priorityInversionOccurred, false);
  });
});
