import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TEST_PORT = 5070;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_PATH = path.resolve('tests/.tmp_phase10_test.db');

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

test('Phase 10 Integration: Unified Workloads, Thread Monitor, System Settings & Notifications', async (t) => {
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

  await t.test('Health endpoint reports phase >= 10', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.ok(body.phase >= 10);
  });

  await t.test('System settings GET/PATCH validates and updates synchronized theme & polling', async () => {
    const getRes = await fetch(`${BASE_URL}/api/system/settings`);
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.settings.theme, 'dark-cyan');
    assert.ok('workloads' in getBody.tableCounts);

    const badRes = await fetch(`${BASE_URL}/api/system/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: 'invalid-theme' }),
    });
    assert.equal(badRes.status, 400);

    const patchRes = await fetch(`${BASE_URL}/api/system/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        theme: 'high-contrast',
        telemetryIntervalMs: 1500,
        restFallbackIntervalMs: 3000,
      }),
    });
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.settings.theme, 'high-contrast');
    assert.equal(patchBody.settings.telemetryIntervalMs, 1500);
    assert.equal(patchBody.settings.restFallbackIntervalMs, 3000);
  });

  await t.test('Thread pool execution populates /api/workloads, /api/workloads/:id, and /api/workloads/threads', async () => {
    const poolRes = await fetch(`${BASE_URL}/api/sync/thread-pool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ numThreads: 3, workUnits: 20000 }),
    });
    assert.equal(poolRes.status, 200);
    const poolBody = await poolRes.json();
    const workloadId = poolBody.data.workloadId;
    assert.ok(workloadId);

    const listRes = await fetch(`${BASE_URL}/api/workloads?status=COMPLETED`);
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.ok(listBody.workloads.some((w) => w.id === workloadId));

    const detailRes = await fetch(`${BASE_URL}/api/workloads/${encodeURIComponent(workloadId)}`);
    assert.equal(detailRes.status, 200);
    const detailBody = await detailRes.json();
    assert.equal(detailBody.workload.id, workloadId);
    assert.equal(detailBody.threads.length, 3);

    const thrRes = await fetch(`${BASE_URL}/api/workloads/threads?workloadId=${encodeURIComponent(workloadId)}`);
    assert.equal(thrRes.status, 200);
    const thrBody = await thrRes.json();
    assert.equal(thrBody.threads.length, 3);
    assert.ok(thrBody.threads.every((th) => th.state === 'TERMINATED'));

    const activeRes = await fetch(`${BASE_URL}/api/workloads/active`);
    assert.equal(activeRes.status, 200);
    const activeBody = await activeRes.json();
    assert.equal(typeof activeBody.activeCount, 'number');
  });

  await t.test('Notification diagnostic events & REST fallback buffer record WORKLOAD_COMPLETED and LOCK_TIMEOUT', async () => {
    const testRes = await fetch(`${BASE_URL}/api/system/test-event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'LOCK_TIMEOUT' }),
    });
    assert.equal(testRes.status, 200);
    const testBody = await testRes.json();
    assert.equal(testBody.notification.category, 'LOCK_TIMEOUT');

    const ntfRes = await fetch(`${BASE_URL}/api/system/notifications?limit=10`);
    assert.equal(ntfRes.status, 200);
    const ntfBody = await ntfRes.json();
    assert.ok(ntfBody.notifications.some((n) => n.category === 'LOCK_TIMEOUT'));
    assert.ok(ntfBody.notifications.some((n) => n.category === 'WORKLOAD_COMPLETED'));
  });

  await t.test('Frontend integrates all active routes cleanly', async () => {
    const appSource = fs.readFileSync(path.resolve('frontend/src/App.tsx'), 'utf8');
    const expectedRoutes = [
      'overview',
      'mlfq',
      'scheduler',
      'deadlocks',
      'memory',
      'disk',
      'history',
      'settings',
    ];
    for (const r of expectedRoutes) {
      assert.ok(appSource.includes(`id: '${r}'`), `Missing route '${r}' in App.tsx navigation`);
    }
    assert.ok(fs.existsSync(path.resolve('frontend/dist/index.html')), 'Frontend dist/index.html missing');
  });
});
