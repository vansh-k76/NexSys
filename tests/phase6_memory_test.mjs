import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TEST_PORT = 5056;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_PATH = path.resolve('tests/.tmp_phase6_test.db');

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

const TEXTBOOK_REF_STRING = [7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2, 1, 2, 0, 1, 7, 0, 1];
const BELADY_REF_STRING = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5];

test('Phase 6 Integration: Contiguous Allocation, Paging/TLB Translation & Page Replacement', async (t) => {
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

  await t.test('Health endpoint reports phase >= 6', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.ok(body.phase >= 6);
  });

  await t.test('Zod validation blocks non-power-of-2 pageSize and invalid page replacement params', async () => {
    const badPageSize = await fetch(`${BASE_URL}/api/memory/paging/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pageSize: 1000,
        logicalAddress: 500,
      }),
    });
    assert.equal(badPageSize.status, 400);

    const emptyRef = await fetch(`${BASE_URL}/api/memory/page-replacement/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        referenceString: [],
        frameCount: 3,
        algorithm: 'FIFO',
      }),
    });
    assert.equal(emptyRef.status, 400);
  });

  await t.test('Contiguous Allocation compares First/Best/Worst Fit, Fixed Internal Frag & Compaction', async () => {
    const cmpRes = await fetch(`${BASE_URL}/api/memory/contiguous/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        partitions: [100, 500, 200, 300, 600],
        requests: [{ size: 212 }, { size: 417 }, { size: 112 }, { size: 426 }],
        partitionMode: 'DYNAMIC',
      }),
    });
    assert.equal(cmpRes.status, 200);
    const cmpData = (await cmpRes.json()).data;
    assert.equal(cmpData.recommendedAlgorithm, 'BEST_FIT');

    const firstFit = cmpData.results.find((r) => r.algorithm === 'FIRST_FIT');
    const bestFit = cmpData.results.find((r) => r.algorithm === 'BEST_FIT');
    const worstFit = cmpData.results.find((r) => r.algorithm === 'WORST_FIT');

    assert.equal(firstFit.allocatedCount, 3);
    assert.equal(firstFit.failedCount, 1);
    assert.ok(firstFit.externalFragmentation > 0);

    assert.equal(bestFit.allocatedCount, 4);
    assert.equal(bestFit.failedCount, 0);

    assert.equal(worstFit.allocatedCount, 3);
    assert.equal(worstFit.failedCount, 1);

    // Fixed partition mode reports positive internal fragmentation
    const fixedRes = await fetch(`${BASE_URL}/api/memory/contiguous/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        partitions: [500, 300],
        requests: [{ size: 212 }],
        algorithm: 'FIRST_FIT',
        partitionMode: 'FIXED',
      }),
    });
    assert.equal(fixedRes.status, 200);
    const fixedData = (await fixedRes.json()).data;
    assert.equal(fixedData.internalFragmentation, 288);

    // Compaction coalesces scattered holes
    const compactRes = await fetch(`${BASE_URL}/api/memory/contiguous/compact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blocks: firstFit.blocks }),
    });
    assert.equal(compactRes.status, 200);
    const compactData = (await compactRes.json()).data;
    assert.ok(compactData.holesCoalesced >= 2);
    const compactedFree = compactData.afterBlocks.filter((b) => b.status === 'FREE');
    assert.equal(compactedFree.length, 1);
    assert.equal(compactedFree[0].size, firstFit.freeMemory);
  });

  await t.test('Paging & 2-Level Page Table + TLB handles TLB Hit, Table Walk & Page Fault', async () => {
    const commonTable = {
      pageSize: 1024,
      innerTableSize: 4,
      tlb: [{ pageNumber: 1, frameNumber: 9 }],
      pageTable: [
        { pageNumber: 1, frameNumber: 9, valid: true },
        { pageNumber: 2, frameNumber: 12, valid: true },
        { pageNumber: 4, frameNumber: 3, valid: false },
      ],
    };

    // 1. TLB Hit (1500 = page 1, offset 476)
    const hitRes = await fetch(`${BASE_URL}/api/memory/paging/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...commonTable, logicalAddress: 1500 }),
    });
    assert.equal(hitRes.status, 200);
    const hitData = (await hitRes.json()).data;
    assert.equal(hitData.tlbLookup.hit, true);
    assert.equal(hitData.pageNumber, 1);
    assert.equal(hitData.offset, 476);
    assert.equal(hitData.physicalAddress, 9 * 1024 + 476);
    assert.equal(hitData.memoryAccessCount, 1);

    // 2. TLB Miss -> 2-Level Page Table Hit (2500 = page 2, offset 452)
    const walkRes = await fetch(`${BASE_URL}/api/memory/paging/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...commonTable, logicalAddress: 2500 }),
    });
    assert.equal(walkRes.status, 200);
    const walkData = (await walkRes.json()).data;
    assert.equal(walkData.tlbLookup.hit, false);
    assert.equal(walkData.pageTableLookup.pageFault, false);
    assert.equal(walkData.twoLevel.outerDirectoryIndex, 0);
    assert.equal(walkData.twoLevel.innerTableIndex, 2);
    assert.equal(walkData.physicalAddress, 12 * 1024 + 452);
    assert.equal(walkData.memoryAccessCount, 3);

    // 3. Page Fault (4500 = page 4, valid=false)
    const faultRes = await fetch(`${BASE_URL}/api/memory/paging/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...commonTable, logicalAddress: 4500 }),
    });
    assert.equal(faultRes.status, 200);
    const faultData = (await faultRes.json()).data;
    assert.equal(faultData.pageTableLookup.pageFault, true);
    assert.equal(faultData.physicalAddress, null);
  });

  await t.test('Page Replacement matches exact textbook counts (FIFO=15, LRU=12, OPT=9) and detects Belady Anomaly', async () => {
    const cmpRes = await fetch(`${BASE_URL}/api/memory/page-replacement/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        referenceString: TEXTBOOK_REF_STRING,
        frameCount: 3,
      }),
    });
    assert.equal(cmpRes.status, 200);
    const cmpData = (await cmpRes.json()).data;

    const fifo = cmpData.results.find((r) => r.algorithm === 'FIFO');
    const lru = cmpData.results.find((r) => r.algorithm === 'LRU');
    const opt = cmpData.results.find((r) => r.algorithm === 'OPTIMAL');

    assert.equal(fifo.pageFaults, 15);
    assert.equal(fifo.pageHits, 5);
    assert.equal(lru.pageFaults, 12);
    assert.equal(lru.pageHits, 8);
    assert.equal(opt.pageFaults, 9);
    assert.equal(opt.pageHits, 11);

    // Belady's Anomaly on FIFO: 3 frames -> 9 faults, 4 frames -> 10 faults
    const beladyRes = await fetch(`${BASE_URL}/api/memory/page-replacement/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        referenceString: BELADY_REF_STRING,
        frameCount: 3,
        algorithm: 'FIFO',
        checkBelady: true,
      }),
    });
    assert.equal(beladyRes.status, 200);
    const beladyData = (await beladyRes.json()).data;
    assert.equal(beladyData.pageFaults, 9);
    assert.equal(beladyData.beladyAnalysis.expandedFaults, 10);
    assert.equal(beladyData.beladyAnalysis.anomalyDetected, true);
  });
});

