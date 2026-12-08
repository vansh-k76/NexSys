import fs from 'fs';
import os from 'os';
import { getDatabase } from '../repositories/db.js';
import { emitSocketEvent } from './socket_hub.js';
import { ProcessService } from './process.service.js';

export interface ProcCpuTicks {
  user: number;
  nice: number;
  system: number;
  idle: number;
  iowait: number;
  irq: number;
  softirq: number;
}

export interface HostTelemetrySnapshot {
  timestamp: string;
  source: 'PROCFS_LINUX' | 'NODE_OS_HOST';
  platform: string;
  hostname: string;
  uptimeSec: number;
  cpu: {
    cores: number;
    model: string;
    totalPercent: number;
    userPercent: number;
    systemPercent: number;
    iowaitPercent: number;
    idlePercent: number;
  };
  memory: {
    totalMb: number;
    usedMb: number;
    freeMb: number;
    availableMb: number;
    buffersMb: number;
    cachedMb: number;
    usedPercent: number;
  };
  loadavg: {
    load1m: number;
    load5m: number;
    load15m: number;
    runnableEntities?: number;
    totalEntities?: number;
  };
  rusage: {
    userCpuMs: number;
    systemCpuMs: number;
    maxRssKb: number;
    voluntaryCtxSwitches: number;
    involuntaryCtxSwitches: number;
  };
  workloads: {
    totalWorkloads: number;
    runningWorkloads: number;
    activeProcesses: number;
    activeThreads: number;
    hostProcesses?: number;
    recentQueue: Array<{
      id: string;
      name: string;
      type: string;
      status: string;
      createdAt: string;
    }>;
  };
}

export function parseProcStat(content: string): ProcCpuTicks | null {
  const lines = content.split(/\r?\n/);
  const cpuLine = lines.find((l) => l.startsWith('cpu '));
  if (!cpuLine) return null;
  const parts = cpuLine.trim().split(/\s+/).slice(1).map(Number);
  if (parts.length < 4 || parts.some((n) => !Number.isFinite(n))) return null;
  return {
    user: parts[0] ?? 0,
    nice: parts[1] ?? 0,
    system: parts[2] ?? 0,
    idle: parts[3] ?? 0,
    iowait: parts[4] ?? 0,
    irq: parts[5] ?? 0,
    softirq: parts[6] ?? 0,
  };
}

export function computeProcCpuDelta(prev: ProcCpuTicks, curr: ProcCpuTicks) {
  const prevTotal = prev.user + prev.nice + prev.system + prev.idle + prev.iowait + prev.irq + prev.softirq;
  const currTotal = curr.user + curr.nice + curr.system + curr.idle + curr.iowait + curr.irq + curr.softirq;
  const deltaTotal = Math.max(1, currTotal - prevTotal);

  const deltaUser = Math.max(0, curr.user + curr.nice - (prev.user + prev.nice));
  const deltaSystem = Math.max(0, curr.system + curr.irq + curr.softirq - (prev.system + prev.irq + prev.softirq));
  const deltaIowait = Math.max(0, curr.iowait - prev.iowait);
  const deltaIdle = Math.max(0, curr.idle + curr.iowait - (prev.idle + prev.iowait));

  const totalPercent = Number((((deltaTotal - deltaIdle) / deltaTotal) * 100).toFixed(2));
  const userPercent = Number(((deltaUser / deltaTotal) * 100).toFixed(2));
  const systemPercent = Number(((deltaSystem / deltaTotal) * 100).toFixed(2));
  const iowaitPercent = Number(((deltaIowait / deltaTotal) * 100).toFixed(2));
  const idlePercent = Number(Math.max(0, 100 - totalPercent).toFixed(2));

  return { totalPercent, userPercent, systemPercent, iowaitPercent, idlePercent };
}

export function parseProcMeminfo(content: string) {
  const map = new Map<string, number>();
  for (const line of content.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_()]+):\s+(\d+)/.exec(line.trim());
    if (m) {
      map.set(m[1], Number(m[2]));
    }
  }
  const totalKb = map.get('MemTotal') ?? 0;
  const freeKb = map.get('MemFree') ?? 0;
  const availableKb = map.get('MemAvailable') ?? freeKb;
  const buffersKb = map.get('Buffers') ?? 0;
  const cachedKb = map.get('Cached') ?? 0;
  const usedKb = Math.max(0, totalKb - availableKb);

  const toMb = (kb: number) => Number((kb / 1024).toFixed(2));
  return {
    totalMb: toMb(totalKb),
    usedMb: toMb(usedKb),
    freeMb: toMb(freeKb),
    availableMb: toMb(availableKb),
    buffersMb: toMb(buffersKb),
    cachedMb: toMb(cachedKb),
    usedPercent: totalKb > 0 ? Number(((usedKb / totalKb) * 100).toFixed(2)) : 0,
  };
}

export function parseProcLoadavg(content: string) {
  const parts = content.trim().split(/\s+/);
  const load1m = Number(parts[0]) || 0;
  const load5m = Number(parts[1]) || 0;
  const load15m = Number(parts[2]) || 0;
  let runnableEntities = 0;
  let totalEntities = 0;
  if (parts[3] && parts[3].includes('/')) {
    const [r, t] = parts[3].split('/').map(Number);
    runnableEntities = Number.isFinite(r) ? r : 0;
    totalEntities = Number.isFinite(t) ? t : 0;
  }
  return { load1m, load5m, load15m, runnableEntities, totalEntities };
}

interface NodeCpuAggregate {
  user: number;
  sys: number;
  idle: number;
  irq: number;
  total: number;
}

export class TelemetryService {
  private static prevProcTicks: ProcCpuTicks | null = null;
  private static prevNodeCpu: NodeCpuAggregate | null = null;
  private static timer: NodeJS.Timeout | null = null;
  private static latestSnapshot: HostTelemetrySnapshot | null = null;
  private static cachedHostProcessCount: number = 0;
  private static lastHostCountSampleTime: number = 0;

  private static readNodeCpuDelta() {
    const cpus = os.cpus();
    let user = 0;
    let sys = 0;
    let idle = 0;
    let irq = 0;

    for (const core of cpus) {
      user += core.times.user + core.times.nice;
      sys += core.times.sys;
      idle += core.times.idle;
      irq += core.times.irq;
    }
    const total = user + sys + idle + irq;
    const curr: NodeCpuAggregate = { user, sys, idle, irq, total };

    let pct = {
      totalPercent: 0,
      userPercent: 0,
      systemPercent: 0,
      iowaitPercent: 0,
      idlePercent: 100,
    };

    if (this.prevNodeCpu && curr.total > this.prevNodeCpu.total) {
      const dt = curr.total - this.prevNodeCpu.total;
      const dUser = Math.max(0, curr.user - this.prevNodeCpu.user);
      const dSys = Math.max(0, curr.sys + curr.irq - (this.prevNodeCpu.sys + this.prevNodeCpu.irq));
      const dIdle = Math.max(0, curr.idle - this.prevNodeCpu.idle);
      const totalPercent = Number((((dt - dIdle) / dt) * 100).toFixed(2));
      pct = {
        totalPercent,
        userPercent: Number(((dUser / dt) * 100).toFixed(2)),
        systemPercent: Number(((dSys / dt) * 100).toFixed(2)),
        iowaitPercent: 0,
        idlePercent: Number(Math.max(0, 100 - totalPercent).toFixed(2)),
      };
    } else {
      const active = user + sys + irq;
      const totalPercent = total > 0 ? Number(((active / total) * 100).toFixed(2)) : 0;
      pct = {
        totalPercent,
        userPercent: total > 0 ? Number(((user / total) * 100).toFixed(2)) : 0,
        systemPercent: total > 0 ? Number((((sys + irq) / total) * 100).toFixed(2)) : 0,
        iowaitPercent: 0,
        idlePercent: Number(Math.max(0, 100 - totalPercent).toFixed(2)),
      };
    }

    this.prevNodeCpu = curr;
    return {
      cores: cpus.length,
      model: cpus[0]?.model || 'Host CPU',
      ...pct,
    };
  }

  private static queryDbWorkloadsSummary() {
    const db = getDatabase();
    const workloadCounts = db
      .prepare(
        `SELECT COUNT(*) as totalWorkloads,
                SUM(CASE WHEN status = 'RUNNING' THEN 1 ELSE 0 END) as runningWorkloads
         FROM workloads`
      )
      .get() as { totalWorkloads: number; runningWorkloads: number | null };

    const activeProcRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM processes WHERE state = 'RUNNING'`)
      .get() as { cnt: number };

    const activeThreadRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM threads WHERE state = 'RUNNING'`)
      .get() as { cnt: number };

    const recentQueue = db
      .prepare(
        `SELECT id, name, type, status, created_at as createdAt
         FROM workloads
         ORDER BY created_at DESC, rowid DESC
         LIMIT 8`
      )
      .all() as Array<{ id: string; name: string; type: string; status: string; createdAt: string }>;

    const now = Date.now();
    if (now - this.lastHostCountSampleTime > 5000) {
      this.lastHostCountSampleTime = now;
      ProcessService.getHostProcesses()
        .then((res) => {
          this.cachedHostProcessCount = res.count;
        })
        .catch(() => {});
    }

    return {
      totalWorkloads: workloadCounts.totalWorkloads ?? 0,
      runningWorkloads: workloadCounts.runningWorkloads ?? 0,
      activeProcesses: activeProcRow.cnt ?? 0,
      activeThreads: activeThreadRow.cnt ?? 0,
      hostProcesses: this.cachedHostProcessCount,
      recentQueue,
    };
  }

  public static collectSnapshot(persist = false): HostTelemetrySnapshot {
    const cpus = os.cpus();
    const isLinuxProc = process.platform === 'linux' && fs.existsSync('/proc/stat') && fs.existsSync('/proc/meminfo');

    let source: 'PROCFS_LINUX' | 'NODE_OS_HOST' = 'NODE_OS_HOST';
    let cpuMetrics = this.readNodeCpuDelta();
    let memoryMetrics = (() => {
      const totalBytes = os.totalmem();
      const freeBytes = os.freemem();
      const usedBytes = Math.max(0, totalBytes - freeBytes);
      const toMb = (b: number) => Number((b / (1024 * 1024)).toFixed(2));
      return {
        totalMb: toMb(totalBytes),
        usedMb: toMb(usedBytes),
        freeMb: toMb(freeBytes),
        availableMb: toMb(freeBytes),
        buffersMb: 0,
        cachedMb: 0,
        usedPercent: totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(2)) : 0,
      };
    })();
    let loadavgMetrics: HostTelemetrySnapshot['loadavg'] = (() => {
      const [l1, l5, l15] = os.loadavg();
      return {
        load1m: Number((l1 || 0).toFixed(2)),
        load5m: Number((l5 || 0).toFixed(2)),
        load15m: Number((l15 || 0).toFixed(2)),
      };
    })();

    if (isLinuxProc) {
      source = 'PROCFS_LINUX';
      const statStr = fs.readFileSync('/proc/stat', 'utf8');
      const memStr = fs.readFileSync('/proc/meminfo', 'utf8');
      const loadStr = fs.existsSync('/proc/loadavg') ? fs.readFileSync('/proc/loadavg', 'utf8') : '';

      const ticks = parseProcStat(statStr);
      if (ticks) {
        if (this.prevProcTicks) {
          const delta = computeProcCpuDelta(this.prevProcTicks, ticks);
          cpuMetrics = {
            cores: cpus.length,
            model: cpus[0]?.model || 'Linux CPU',
            ...delta,
          };
        }
        this.prevProcTicks = ticks;
      }
      memoryMetrics = parseProcMeminfo(memStr);
      if (loadStr) {
        loadavgMetrics = parseProcLoadavg(loadStr);
      }
    }

    const ru = process.resourceUsage();
    const workloads = this.queryDbWorkloadsSummary();

    const snapshot: HostTelemetrySnapshot = {
      timestamp: new Date().toISOString(),
      source,
      platform: process.platform,
      hostname: os.hostname(),
      uptimeSec: Math.round(os.uptime()),
      cpu: cpuMetrics,
      memory: memoryMetrics,
      loadavg: loadavgMetrics,
      rusage: {
        userCpuMs: Number((ru.userCPUTime / 1000).toFixed(2)),
        systemCpuMs: Number((ru.systemCPUTime / 1000).toFixed(2)),
        maxRssKb: ru.maxRSS,
        voluntaryCtxSwitches: ru.voluntaryContextSwitches,
        involuntaryCtxSwitches: ru.involuntaryContextSwitches,
      },
      workloads,
    };

    this.latestSnapshot = snapshot;

    if (persist) {
      this.persistMetricSample(snapshot);
    }

    return snapshot;
  }

  private static persistMetricSample(snapshot: HostTelemetrySnapshot): void {
    try {
      const db = getDatabase();
      db.prepare(
        `INSERT INTO system_metrics (cpu_percent, memory_used_mb, memory_total_mb, active_processes, active_threads)
         VALUES (?, ?, ?, ?, ?)`
      ).run(
        snapshot.cpu.totalPercent,
        snapshot.memory.usedMb,
        snapshot.memory.totalMb,
        snapshot.workloads.activeProcesses,
        snapshot.workloads.activeThreads
      );

      db.prepare(
        `DELETE FROM system_metrics
         WHERE id NOT IN (SELECT id FROM system_metrics ORDER BY id DESC LIMIT 500)`
      ).run();
    } catch {
      // non-fatal telemetry persistence failure
    }
  }

  public static getHistory(limit = 60) {
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT id, cpu_percent as cpuPercent, memory_used_mb as memoryUsedMb,
                memory_total_mb as memoryTotalMb, active_processes as activeProcesses,
                active_threads as activeThreads, recorded_at as recordedAt
         FROM system_metrics
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(limit) as Array<{
      id: number;
      cpuPercent: number;
      memoryUsedMb: number;
      memoryTotalMb: number;
      activeProcesses: number;
      activeThreads: number;
      recordedAt: string;
    }>;

    return rows.reverse();
  }

  public static getLatestSnapshot(): HostTelemetrySnapshot {
    return this.latestSnapshot ?? this.collectSnapshot(true);
  }

  private static pollingEnabled = true;
  private static pollingIntervalMs = 1000;

  public static getPollingConfig() {
    return {
      enabled: this.pollingEnabled,
      intervalMs: this.pollingIntervalMs,
    };
  }

  public static configurePolling(opts: { enabled?: boolean; intervalMs?: number }): void {
    if (typeof opts.enabled === 'boolean') {
      this.pollingEnabled = opts.enabled;
    }
    if (typeof opts.intervalMs === 'number' && Number.isFinite(opts.intervalMs)) {
      this.pollingIntervalMs = Math.min(10000, Math.max(500, Math.round(opts.intervalMs)));
    }
    this.stopPolling();
    if (this.pollingEnabled) {
      this.startPolling(this.pollingIntervalMs);
    }
  }

  public static startPolling(intervalMs = 1000): void {
    if (this.timer) return;
    this.pollingIntervalMs = intervalMs;
    this.pollingEnabled = true;
    this.collectSnapshot(true);
    this.timer = setInterval(() => {
      try {
        const snap = this.collectSnapshot(true);
        emitSocketEvent('metrics:updated', snap);
      } catch {
        // swallow transient polling errors
      }
    }, intervalMs);
    this.timer.unref();
  }

  public static stopPolling(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

