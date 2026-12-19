import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('../backend/node_modules/better-sqlite3');

const TEST_PORT = 5054;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_PATH = path.resolve('tests/.tmp_phase4_test.db');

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

test('Phase 4 Verification: C++ POSIX Multithreading & Synchronization Sources', () => {
  const thrHpp = path.resolve('execution-engine/include/thread_manager.hpp');
  const thrCpp = path.resolve('execution-engine/src/thread_manager.cpp');
  const syncHpp = path.resolve('execution-engine/include/sync_primitives.hpp');
  const syncCpp = path.resolve('execution-engine/src/sync_primitives.cpp');

  for (const f of [thrHpp, thrCpp, syncHpp, syncCpp]) {
    assert.ok(fs.existsSync(f), `${f} must exist`);
  }

  const thrSrc = fs.readFileSync(thrCpp, 'utf8');
  for (const sym of ['pthread_create', 'pthread_join', 'pthread_mutex_lock', 'pthread_mutex_unlock']) {
    assert.ok(thrSrc.includes(sym), `thread_manager.cpp must use ${sym}`);
  }

  const syncSrc = fs.readFileSync(syncCpp, 'utf8');
  for (const sym of ['sem_init', 'sem_wait', 'sem_post', 'pthread_rwlock_rdlock', 'pthread_rwlock_wrlock']) {
    assert.ok(syncSrc.includes(sym), `sync_primitives.cpp must use ${sym}`);
  }
});

test('Phase 4 Integration: Race Condition, Thread Pool, Producer-Consumer, Readers-Writers & Dining Philosophers', async (t) => {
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

  await t.test('Zod validation blocks out-of-range thread/buffer parameters', async () => {
    const badRace = await fetch(`${BASE_URL}/api/sync/race-condition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ numThreads: 99, iterationsPerThread: 500, synchronized: false }),
    });
    assert.equal(badRace.status, 400);

    const badBuf = await fetch(`${BASE_URL}/api/sync/producer-consumer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bufferSize: 1, producers: 2, consumers: 2, itemsPerProducer: 2 }),
    });
    assert.equal(badBuf.status, 400);
  });

  await t.test('Unsynchronized race condition loses updates while Mutex-synchronized passes 100%', async () => {
    const unsyncRes = await fetch(`${BASE_URL}/api/sync/race-condition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ numThreads: 6, iterationsPerThread: 4000, synchronized: false }),
    });
    assert.equal(unsyncRes.status, 200);
    const unsync = await unsyncRes.json();
    assert.equal(unsync.data.expectedCount, 24000);
    assert.ok(
      unsync.data.actualCount < unsync.data.expectedCount,
      `Expected lost updates in unsynchronized mode, got actual=${unsync.data.actualCount}`
    );
    assert.equal(unsync.data.raceDetected, true);

    const syncRes = await fetch(`${BASE_URL}/api/sync/race-condition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ numThreads: 6, iterationsPerThread: 4000, synchronized: true }),
    });
    assert.equal(syncRes.status, 200);
    const syncBody = await syncRes.json();
    assert.equal(syncBody.data.expectedCount, 24000);
    assert.equal(syncBody.data.actualCount, 24000);
    assert.equal(syncBody.data.missedUpdates, 0);
    assert.equal(syncBody.data.raceDetected, false);
  });

  await t.test('Parallel Thread Pool computes exact prime count across worker threads', async () => {
    const res = await fetch(`${BASE_URL}/api/sync/thread-pool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ numThreads: 4, workUnits: 40000 }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.parallelPrimes, body.data.sequentialPrimes);
    assert.equal(body.data.threads.length, 4);
  });

  await t.test('Producer-Consumer bounded buffer completes with zero overflow/underflow', async () => {
    const res = await fetch(`${BASE_URL}/api/sync/producer-consumer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bufferSize: 4, producers: 2, consumers: 2, itemsPerProducer: 3, delayMs: 10 }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.producedTotal, 6);
    assert.equal(body.data.consumedTotal, 6);
    assert.equal(body.data.finalBufferCount, 0);
    assert.equal(body.data.integrityVerified, true);
  });

  await t.test('Readers-Writers lock preserves shared counter integrity', async () => {
    const res = await fetch(`${BASE_URL}/api/sync/readers-writers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ readers: 3, writers: 2, iterations: 3, delayMs: 10 }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.expectedFinalValue, 6);
    assert.equal(body.data.actualFinalValue, 6);
    assert.equal(body.data.integrityVerified, true);
  });

  await t.test('Dining Philosophers completes deadlock-free and persists threads & sync_events', async () => {
    const res = await fetch(`${BASE_URL}/api/sync/dining-philosophers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ philosophers: 5, rounds: 2, strategy: 'RESOURCE_HIERARCHY', delayMs: 10 }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.totalMealsEaten, 10);
    assert.equal(body.data.deadlockFree, true);

    const db = new Database(TEST_DB_PATH);
    const threadCnt = db.prepare('SELECT COUNT(*) AS cnt FROM threads').get().cnt;
    const evtCnt = db.prepare('SELECT COUNT(*) AS cnt FROM sync_events').get().cnt;
    assert.ok(threadCnt >= 10, 'threads table must persist worker thread records');
    assert.ok(evtCnt >= 20, 'sync_events table must persist synchronization events');
    db.close();
  });
});

