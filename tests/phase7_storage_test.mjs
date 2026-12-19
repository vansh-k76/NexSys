import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TEST_PORT = 5057;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_PATH = path.resolve('tests/.tmp_phase7_test.db');
const TEST_SANDBOX_DIR = path.resolve('tests/.tmp_phase7_sandbox');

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

test('Phase 7 Integration: Disk Scheduling Algorithms & Sandboxed File Security', async (t) => {
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  if (fs.existsSync(TEST_SANDBOX_DIR)) fs.rmSync(TEST_SANDBOX_DIR, { recursive: true, force: true });

  const serverProc = spawn(process.execPath, ['backend/dist/server.js'], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB_PATH,
      SANDBOX_DIR: TEST_SANDBOX_DIR,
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
    if (fs.existsSync(TEST_SANDBOX_DIR)) {
      try {
        fs.rmSync(TEST_SANDBOX_DIR, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  });

  await waitForServer(BASE_URL);

  await t.test('Health endpoint reports phase >= 7', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.ok(body.phase >= 7);
  });

  await t.test('Disk Scheduling validates bounds and matches textbook head movements for all 6 algorithms', async () => {
    const badReq = await fetch(`${BASE_URL}/api/disk/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [50, 250],
        headStart: 53,
        diskSize: 200,
        algorithm: 'FCFS',
      }),
    });
    assert.equal(badReq.status, 400);

    const classicRequests = [98, 183, 37, 122, 14, 124, 65, 67];

    // Compare All 6 in UP direction
    const cmpUpRes = await fetch(`${BASE_URL}/api/disk/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: classicRequests,
        headStart: 53,
        diskSize: 200,
        direction: 'UP',
      }),
    });
    assert.equal(cmpUpRes.status, 200);
    const upResults = (await cmpUpRes.json()).data.results;
    const byAlg = Object.fromEntries(upResults.map((r) => [r.algorithm, r]));

    assert.equal(byAlg.FCFS.totalHeadMovement, 640);
    assert.deepEqual(byAlg.FCFS.seekSequence, [53, 98, 183, 37, 122, 14, 124, 65, 67]);

    assert.equal(byAlg.SSTF.totalHeadMovement, 236);
    assert.deepEqual(byAlg.SSTF.seekSequence, [53, 65, 67, 37, 14, 98, 122, 124, 183]);

    assert.equal(byAlg.SCAN.totalHeadMovement, 331);
    assert.ok(byAlg.SCAN.seekSequence.includes(199));

    assert.equal(byAlg.C_SCAN.totalHeadMovement, 382);
    assert.ok(byAlg.C_SCAN.seekSequence.includes(199) && byAlg.C_SCAN.seekSequence.includes(0));

    assert.equal(byAlg.LOOK.totalHeadMovement, 299);
    assert.ok(!byAlg.LOOK.seekSequence.includes(199) && !byAlg.LOOK.seekSequence.includes(0));

    assert.equal(byAlg.C_LOOK.totalHeadMovement, 322);
    assert.deepEqual(byAlg.C_LOOK.seekSequence, [53, 65, 67, 98, 122, 124, 183, 14, 37]);

    // SCAN in DOWN direction = 236
    const scanDownRes = await fetch(`${BASE_URL}/api/disk/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: classicRequests,
        headStart: 53,
        diskSize: 200,
        direction: 'DOWN',
        algorithm: 'SCAN',
      }),
    });
    assert.equal(scanDownRes.status, 200);
    assert.equal((await scanDownRes.json()).data.totalHeadMovement, 236);
  });

  await t.test('Security guard blocks path traversal & out-of-sandbox access with HTTP 403', async () => {
    const readTraversal = await fetch(
      `${BASE_URL}/api/files/read?path=${encodeURIComponent('../../etc/passwd')}`
    );
    assert.equal(readTraversal.status, 403);
    const readBody = await readTraversal.json();
    assert.equal(readBody.code, 'PATH_TRAVERSAL_BLOCKED');

    const createTraversal = await fetch(`${BASE_URL}/api/files/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '../escape.txt', content: 'pwn' }),
    });
    assert.equal(createTraversal.status, 403);

    const mkdirAbsolute = await fetch(`${BASE_URL}/api/files/mkdir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '/etc/evil' }),
    });
    assert.equal(mkdirAbsolute.status, 403);

    const deleteRootEscape = await fetch(
      `${BASE_URL}/api/files/delete?path=${encodeURIComponent('..')}`,
      { method: 'DELETE' }
    );
    assert.equal(deleteRootEscape.status, 403);

    const winDriveChmod = await fetch(`${BASE_URL}/api/files/chmod`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'C:\\Windows\\System32\\cmd.exe', mode: '0777' }),
    });
    assert.equal(winDriveChmod.status, 403);
  });

  await t.test('Controlled sandboxed file lifecycle (mkdir, create, append, read, stat, chmod, delete, audit)', async () => {
    const mkdirRes = await fetch(`${BASE_URL}/api/files/mkdir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'notes' }),
    });
    assert.equal(mkdirRes.status, 200);
    assert.equal((await mkdirRes.json()).data.metadata.type, 'directory');

    const createRes = await fetch(`${BASE_URL}/api/files/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'notes/lab7.txt', content: 'Hello OS' }),
    });
    assert.equal(createRes.status, 200);
    assert.equal((await createRes.json()).data.metadata.size, 8);

    const appendRes = await fetch(`${BASE_URL}/api/files/write`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'notes/lab7.txt', content: ' + Appended', append: true }),
    });
    assert.equal(appendRes.status, 200);
    assert.equal((await appendRes.json()).data.metadata.size, 19);

    const readRes = await fetch(`${BASE_URL}/api/files/read?path=notes/lab7.txt`);
    assert.equal(readRes.status, 200);
    const readData = (await readRes.json()).data;
    assert.equal(readData.content, 'Hello OS + Appended');
    assert.ok(readData.metadata.inode > 0);
    assert.ok(readData.metadata.modeSymbolic.length === 10);

    // chmod 0444 (read-only) blocks subsequent write with 403, then 0644 restores writable state
    const roRes = await fetch(`${BASE_URL}/api/files/chmod`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'notes/lab7.txt', mode: '0444' }),
    });
    assert.equal(roRes.status, 200);

    const blockedWrite = await fetch(`${BASE_URL}/api/files/write`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'notes/lab7.txt', content: 'should fail', append: false }),
    });
    assert.equal(blockedWrite.status, 403);

    const rwRes = await fetch(`${BASE_URL}/api/files/chmod`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'notes/lab7.txt', mode: '0644' }),
    });
    assert.equal(rwRes.status, 200);

    const delRes = await fetch(`${BASE_URL}/api/files/delete?path=notes/lab7.txt`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);

    const auditRes = await fetch(`${BASE_URL}/api/files/audit?limit=25`);
    assert.equal(auditRes.status, 200);
    const logs = (await auditRes.json()).data;
    assert.ok(logs.some((l) => l.status === 'BLOCKED'));
    assert.ok(logs.some((l) => l.status === 'SUCCESS'));
  });
});

