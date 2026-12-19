import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TEST_PORT = 5059;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_PATH = path.resolve('tests/.tmp_phase9_test.db');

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

test('Phase 9 Integration: Parallel Benchmarking, Amdahl Curve, Historical Analytics & Export', async (t) => {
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

  await t.test('Health endpoint reports phase >= 9', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.ok(body.phase >= 9);
  });

  await t.test('Zod validation blocks unsafe matrix dimensions and tiny prime limits', async () => {
    const badMatrix = await fetch(`${BASE_URL}/api/analytics/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workloadType: 'MATRIX_MULTIPLY', problemSize: 1000 }),
    });
    assert.equal(badMatrix.status, 400);

    const badPrime = await fetch(`${BASE_URL}/api/analytics/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workloadType: 'PRIME_SIEVE', problemSize: 100 }),
    });
    assert.equal(badPrime.status, 400);
  });

  await t.test('Parallel Prime Benchmark runs 1/2/4/8 threads, verifies checksum & computes Amdahl Law curve', async () => {
    const res = await fetch(`${BASE_URL}/api/analytics/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workloadType: 'PRIME_SIEVE',
        problemSize: 200000,
        threadCounts: [1, 2, 4, 8],
        parallelFraction: 0.95,
      }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()).data;

    assert.equal(data.executionMode, 'NODE_WORKER_THREADS');
    assert.equal(data.baselineChecksum, 17984);
    assert.equal(data.checksumMatchedAll, true);
    assert.equal(data.points.length, 4);
    assert.equal(data.points[0].empiricalSpeedup, 1);

    // Amdahl for p=0.95, N=8: 1 / (0.05 + 0.95/8) = 5.93
    assert.equal(data.points[3].amdahlSpeedup, 5.93);

    if (data.hostCpuCores >= 2) {
      assert.ok(data.peakSpeedup > 1, `Expected speedup > 1 on ${data.hostCpuCores} cores, got ${data.peakSpeedup}`);
    }
  });

  await t.test('Matrix Multiplication Benchmark preserves exact checksum across 1/2/4 threads', async () => {
    const res = await fetch(`${BASE_URL}/api/analytics/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workloadType: 'MATRIX_MULTIPLY',
        problemSize: 90,
        threadCounts: [1, 2, 4],
        parallelFraction: 0.9,
      }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()).data;
    assert.equal(data.checksumMatchedAll, true);
    assert.equal(data.points.length, 3);
    assert.ok(data.baselineChecksum > 0);
  });

  await t.test('Historical Analytics aggregates SQLite workloads, scheduling radar & CSV/JSON export', async () => {
    // Seed 2 scheduling runs so schedulingEfficiency radar aggregates are non-empty
    const procs = [
      { id: 'P1', name: 'P1', arrivalTime: 0, burstTime: 6, priority: 2 },
      { id: 'P2', name: 'P2', arrivalTime: 1, burstTime: 3, priority: 1 },
    ];
    const s1 = await fetch(`${BASE_URL}/api/scheduling/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ algorithm: 'FCFS', processes: procs }),
    });
    assert.equal(s1.status, 200);
    const s2 = await fetch(`${BASE_URL}/api/scheduling/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ algorithm: 'SRTF', processes: procs }),
    });
    assert.equal(s2.status, 200);

    const histRes = await fetch(`${BASE_URL}/api/analytics/history?limit=50`);
    assert.equal(histRes.status, 200);
    const hist = (await histRes.json()).data;

    assert.ok(hist.summary.totalWorkloads >= 4);
    assert.equal(hist.summary.successRatePercent, 100);
    assert.ok(hist.schedulingEfficiency.some((s) => s.algorithm === 'FCFS'));
    assert.ok(hist.schedulingEfficiency.some((s) => s.algorithm === 'SRTF'));

    // Filtered query by workloadType
    const filteredRes = await fetch(
      `${BASE_URL}/api/analytics/history?workloadType=BENCHMARK_PRIME_SIEVE`
    );
    assert.equal(filteredRes.status, 200);
    const filtered = (await filteredRes.json()).data;
    assert.ok(filtered.records.length >= 1);
    assert.ok(filtered.records.every((r) => r.type === 'BENCHMARK_PRIME_SIEVE'));

    // CSV & JSON export endpoints
    const csvRes = await fetch(`${BASE_URL}/api/analytics/export?format=csv`);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') || '', /text\/csv/i);
    const csvText = await csvRes.text();
    assert.ok(csvText.startsWith('workloadId,name,type,status,durationMs,outcome,createdAt,completedAt'));
    assert.ok(csvText.includes('BENCHMARK_PRIME_SIEVE'));

    const jsonRes = await fetch(`${BASE_URL}/api/analytics/export?format=json`);
    assert.equal(jsonRes.status, 200);
    const jsonParsed = JSON.parse(await jsonRes.text());
    assert.ok(Array.isArray(jsonParsed.records));
  });
});

