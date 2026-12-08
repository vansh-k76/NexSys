import crypto from 'crypto';
import os from 'os';
import { Worker } from 'worker_threads';
import { getDatabase } from '../repositories/db.js';
import { ProcessRepository } from '../repositories/process.repository.js';
import { emitSystemNotification } from './socket_hub.js';
import { BenchmarkRunInput, HistoryQueryInput } from '../validators/analytics.validator.js';

export interface BenchmarkPoint {
  threads: number;
  durationMs: number;
  empiricalSpeedup: number;
  amdahlSpeedup: number;
  idealSpeedup: number;
  efficiencyPercent: number;
  checksum: number;
}

export interface BenchmarkResult {
  workloadId: string;
  runId: string;
  executionMode: 'NODE_WORKER_THREADS';
  hostCpuCores: number;
  workloadType: 'PRIME_SIEVE' | 'MATRIX_MULTIPLY';
  problemSize: number;
  parallelFraction: number;
  baselineMs: number;
  baselineChecksum: number;
  checksumMatchedAll: boolean;
  peakSpeedup: number;
  points: BenchmarkPoint[];
}

const PRIME_WORKER_CODE = `
const { parentPort, workerData } = require('worker_threads');
const { start, end } = workerData;
let count = 0;
for (let n = start; n <= end; n++) {
  if (n < 2) continue;
  let prime = true;
  for (let d = 2; d * d <= n; d++) {
    if (n % d === 0) {
      prime = false;
      break;
    }
  }
  if (prime) count++;
}
parentPort.postMessage(count);
`;

const MATRIX_WORKER_CODE = `
const { parentPort, workerData } = require('worker_threads');
const { dim, rowStart, rowEnd } = workerData;
let partialSum = 0;
for (let i = rowStart; i < rowEnd; i++) {
  for (let j = 0; j < dim; j++) {
    let cell = 0;
    for (let k = 0; k < dim; k++) {
      const a = ((i * 7 + k * 3) % 19) + 1;
      const b = ((k * 5 + j * 11) % 17) + 1;
      cell += a * b;
    }
    partialSum += (cell % 97);
  }
}
parentPort.postMessage(partialSum);
`;

function spawnEvalWorker(code: string, workerData: Record<string, unknown>): Promise<number> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(code, { eval: true, workerData });
    let result = 0;
    worker.on('message', (val: number) => {
      result = val;
    });
    worker.on('error', reject);
    worker.on('exit', (exitCode) => {
      if (exitCode !== 0) {
        reject(new Error(`Benchmark worker exited with code ${exitCode}`));
      } else {
        resolve(result);
      }
    });
  });
}

async function runPrimeThreads(limit: number, threads: number): Promise<{ durationMs: number; checksum: number }> {
  const startNs = process.hrtime.bigint();
  const totalRange = Math.max(1, limit - 1);
  const chunk = Math.ceil(totalRange / threads);
  const tasks: Promise<number>[] = [];

  for (let t = 0; t < threads; t++) {
    const rangeStart = 2 + t * chunk;
    if (rangeStart > limit) break;
    const rangeEnd = Math.min(limit, rangeStart + chunk - 1);
    tasks.push(spawnEvalWorker(PRIME_WORKER_CODE, { start: rangeStart, end: rangeEnd }));
  }

  const counts = await Promise.all(tasks);
  const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
  return {
    durationMs: Number(Math.max(0.1, elapsedMs).toFixed(2)),
    checksum: counts.reduce((acc, v) => acc + v, 0),
  };
}

async function runMatrixThreads(dim: number, threads: number): Promise<{ durationMs: number; checksum: number }> {
  const startNs = process.hrtime.bigint();
  const rowsPerWorker = Math.ceil(dim / threads);
  const tasks: Promise<number>[] = [];

  for (let t = 0; t < threads; t++) {
    const rowStart = t * rowsPerWorker;
    if (rowStart >= dim) break;
    const rowEnd = Math.min(dim, rowStart + rowsPerWorker);
    tasks.push(spawnEvalWorker(MATRIX_WORKER_CODE, { dim, rowStart, rowEnd }));
  }

  const sums = await Promise.all(tasks);
  const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
  return {
    durationMs: Number(Math.max(0.1, elapsedMs).toFixed(2)),
    checksum: sums.reduce((acc, v) => acc + v, 0),
  };
}

export class AnalyticsService {
  public static async runBenchmark(input: BenchmarkRunInput): Promise<BenchmarkResult> {
    const workloadId = `w-bench-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const t0 = Date.now();

    const defaultSize = input.workloadType === 'PRIME_SIEVE' ? 220_000 : 140;
    const problemSize = input.problemSize ?? defaultSize;
    const sortedThreads = Array.from(new Set([1, ...input.threadCounts])).sort((a, b) => a - b);

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Benchmark ${input.workloadType} (Size=${problemSize})`,
      type: `BENCHMARK_${input.workloadType}`,
      status: 'RUNNING',
      config: { ...input, problemSize, threadCounts: sortedThreads },
    });
    ProcessRepository.createExecutionRun(runId, workloadId);

    const execFn = input.workloadType === 'PRIME_SIEVE' ? runPrimeThreads : runMatrixThreads;
    const baseline = await execFn(problemSize, 1);

    const points: BenchmarkPoint[] = [];
    for (const threadCount of sortedThreads) {
      const res = threadCount === 1 ? baseline : await execFn(problemSize, threadCount);
      const empiricalSpeedup = Number((baseline.durationMs / res.durationMs).toFixed(2));
      const p = input.parallelFraction;
      const amdahlSpeedup = Number((1 / ((1 - p) + p / threadCount)).toFixed(2));
      const efficiencyPercent = Number(((empiricalSpeedup / threadCount) * 100).toFixed(2));

      points.push({
        threads: threadCount,
        durationMs: res.durationMs,
        empiricalSpeedup,
        amdahlSpeedup,
        idealSpeedup: threadCount,
        efficiencyPercent,
        checksum: res.checksum,
      });
    }

    const checksumMatchedAll = points.every((pt) => pt.checksum === baseline.checksum);
    const peakSpeedup = points.reduce((m, pt) => Math.max(m, pt.empiricalSpeedup), 1);

    ProcessRepository.appendLog(
      workloadId,
      'INFO',
      'BACKEND',
      `Completed ${input.workloadType} benchmark (${sortedThreads.join('/')} threads): baseline=${baseline.durationMs}ms, peakSpeedup=${peakSpeedup}x, checksum=${baseline.checksum}.`
    );
    ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - t0, `${peakSpeedup}x peak`);
    ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

    emitSystemNotification({
      category: 'WORKLOAD_COMPLETED',
      severity: 'success',
      title: 'Parallel Benchmark Completed',
      message: `${input.workloadType} achieved ${peakSpeedup}x peak speedup across ${sortedThreads.join('/')} threads.`,
      workloadId,
    });

    return {
      workloadId,
      runId,
      executionMode: 'NODE_WORKER_THREADS',
      hostCpuCores: os.cpus().length,
      workloadType: input.workloadType,
      problemSize,
      parallelFraction: input.parallelFraction,
      baselineMs: baseline.durationMs,
      baselineChecksum: baseline.checksum,
      checksumMatchedAll,
      peakSpeedup,
      points,
    };
  }

  public static getHistoricalAnalytics(filters: HistoryQueryInput) {
    const db = getDatabase();
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.workloadType) {
      conditions.push('w.type = ?');
      params.push(filters.workloadType);
    }
    if (filters.status) {
      conditions.push('w.status = ?');
      params.push(filters.status);
    }
    if (filters.fromDate) {
      conditions.push('w.created_at >= ?');
      params.push(filters.fromDate);
    }
    if (filters.toDate) {
      conditions.push("w.created_at <= datetime(?, '+1 day')");
      params.push(filters.toDate);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const records = db
      .prepare(
        `SELECT w.id as workloadId, w.name, w.type, w.status, w.created_at as createdAt, w.completed_at as completedAt,
                COALESCE(er.duration_ms, 0) as durationMs, er.outcome
         FROM workloads w
         LEFT JOIN execution_runs er ON er.workload_id = w.id
         ${whereClause}
         ORDER BY w.created_at DESC, w.rowid DESC
         LIMIT ?`
      )
      .all(...params, filters.limit) as Array<{
      workloadId: string;
      name: string;
      type: string;
      status: string;
      createdAt: string;
      completedAt: string | null;
      durationMs: number;
      outcome: string | null;
    }>;

    const totalWorkloads = records.length;
    const completedCount = records.filter((r) => r.status === 'COMPLETED').length;
    const failedCount = records.filter((r) => r.status === 'FAILED').length;
    const cancelledCount = records.filter((r) => r.status === 'CANCELLED').length;
    const durations = records.map((r) => r.durationMs).filter((d) => typeof d === 'number');
    const avgDurationMs =
      durations.length > 0 ? Number((durations.reduce((s, v) => s + v, 0) / durations.length).toFixed(2)) : 0;
    const minDurationMs = durations.length > 0 ? Math.min(...durations) : 0;
    const maxDurationMs = durations.length > 0 ? Math.max(...durations) : 0;

    const byTypeMap = new Map<string, { type: string; count: number; completed: number; failed: number; totalDur: number }>();
    for (const r of records) {
      const bucket = byTypeMap.get(r.type) ?? { type: r.type, count: 0, completed: 0, failed: 0, totalDur: 0 };
      bucket.count++;
      if (r.status === 'COMPLETED') bucket.completed++;
      if (r.status === 'FAILED') bucket.failed++;
      bucket.totalDur += r.durationMs;
      byTypeMap.set(r.type, bucket);
    }

    const byType = Array.from(byTypeMap.values()).map((b) => ({
      type: b.type,
      count: b.count,
      completed: b.completed,
      failed: b.failed,
      avgDurationMs: Number((b.totalDur / Math.max(1, b.count)).toFixed(2)),
    }));

    const rawSchedRows = db
      .prepare(`SELECT algorithm, metrics_json FROM scheduling_results`)
      .all() as Array<{ algorithm: string; metrics_json: string }>;

    const schedMap = new Map<
      string,
      { algorithm: string; count: number; wt: number; tat: number; rt: number; cpu: number }
    >();
    for (const row of rawSchedRows) {
      try {
        const m = JSON.parse(row.metrics_json) as Record<string, number>;
        const b = schedMap.get(row.algorithm) ?? {
          algorithm: row.algorithm,
          count: 0,
          wt: 0,
          tat: 0,
          rt: 0,
          cpu: 0,
        };
        b.count++;
        b.wt += Number(m.avgWaitingTime ?? 0);
        b.tat += Number(m.avgTurnaroundTime ?? 0);
        b.rt += Number(m.avgResponseTime ?? 0);
        b.cpu += Number(m.cpuUtilizationPercent ?? 0);
        schedMap.set(row.algorithm, b);
      } catch {
        // skip malformed metrics json
      }
    }

    const schedulingEfficiency = Array.from(schedMap.values())
      .sort((a, b) => a.algorithm.localeCompare(b.algorithm))
      .map((b) => ({
        algorithm: b.algorithm,
        sampleCount: b.count,
        avgWaitingTime: Number((b.wt / b.count).toFixed(2)),
        avgTurnaroundTime: Number((b.tat / b.count).toFixed(2)),
        avgResponseTime: Number((b.rt / b.count).toFixed(2)),
        avgCpuUtilization: Number((b.cpu / b.count).toFixed(2)),
      }));

    const availableTypes = (
      db.prepare(`SELECT DISTINCT type FROM workloads ORDER BY type`).all() as Array<{ type: string }>
    ).map((r) => r.type);

    return {
      summary: {
        totalWorkloads,
        completedCount,
        failedCount,
        cancelledCount,
        successRatePercent:
          totalWorkloads > 0 ? Number(((completedCount / totalWorkloads) * 100).toFixed(2)) : 0,
        avgDurationMs,
        minDurationMs,
        maxDurationMs,
      },
      availableTypes,
      byType,
      schedulingEfficiency,
      records,
    };
  }

  public static exportCsv(records: ReturnType<typeof AnalyticsService.getHistoricalAnalytics>['records']): string {
    const header = 'workloadId,name,type,status,durationMs,outcome,createdAt,completedAt';
    const escape = (val: string | number | null) => {
      const s = val === null ? '' : String(val);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = records.map((r) =>
      [r.workloadId, r.name, r.type, r.status, r.durationMs, r.outcome, r.createdAt, r.completedAt]
        .map(escape)
        .join(',')
    );
    return [header, ...rows].join('\n');
  }
}

