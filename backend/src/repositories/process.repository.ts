import { getDatabase } from './db.js';

export interface WorkloadRow {
  id: string;
  name: string;
  type: string;
  status: string;
  config_json: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  error_message: string | null;
}

export interface ProcessRow {
  id: string;
  workload_id: string;
  pid: number;
  ppid: number;
  state: string;
  command: string;
  started_at: string;
  terminated_at: string | null;
  exit_code: number | null;
  cpu_time_ms: number;
  memory_rss_kb: number;
  execution_mode: string;
  duration_ms: number;
  details_json: string;
  workload_name?: string;
  workload_type?: string;
  workload_status?: string;
}

export interface ExecutionLogRow {
  id: number;
  workload_id: string;
  log_level: string;
  source: string;
  message: string;
  timestamp: string;
}

export class ProcessRepository {
  static createWorkload(params: {
    id: string;
    name: string;
    type: string;
    status?: string;
    config: Record<string, unknown>;
  }): void {
    const db = getDatabase();
    db.prepare(`
      INSERT INTO workloads (id, name, type, status, config_json, started_at)
      VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(
      params.id,
      params.name,
      params.type,
      params.status ?? 'RUNNING',
      JSON.stringify(params.config)
    );
  }

  static updateWorkloadStatus(
    workloadId: string,
    status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED',
    errorMessage?: string
  ): void {
    const db = getDatabase();
    const isTerminal = status === 'COMPLETED' || status === 'FAILED' || status === 'CANCELLED';
    if (isTerminal) {
      db.prepare(`
        UPDATE workloads
        SET status = ?, completed_at = CURRENT_TIMESTAMP, error_message = ?
        WHERE id = ?
      `).run(status, errorMessage ?? null, workloadId);
    } else {
      db.prepare(`
        UPDATE workloads SET status = ?, error_message = ? WHERE id = ?
      `).run(status, errorMessage ?? null, workloadId);
    }
  }

  static createExecutionRun(id: string, workloadId: string): void {
    const db = getDatabase();
    db.prepare(`
      INSERT INTO execution_runs (id, workload_id, outcome)
      VALUES (?, ?, 'RUNNING')
    `).run(id, workloadId);
  }

  static completeExecutionRun(
    runId: string,
    outcome: 'COMPLETED' | 'FAILED' | 'CANCELLED',
    durationMs: number,
    exitReason?: string
  ): void {
    const db = getDatabase();
    db.prepare(`
      UPDATE execution_runs
      SET ended_at = CURRENT_TIMESTAMP, duration_ms = ?, outcome = ?, exit_reason = ?
      WHERE id = ?
    `).run(durationMs, outcome, exitReason ?? null, runId);
  }

  static upsertProcess(params: {
    id: string;
    workloadId: string;
    pid: number;
    ppid: number;
    state: string;
    command: string;
    executionMode: string;
    cpuTimeMs?: number;
    memoryRssKb?: number;
    durationMs?: number;
    details?: Record<string, unknown>;
  }): void {
    const db = getDatabase();
    db.prepare(`
      INSERT INTO processes (
        id, workload_id, pid, ppid, state, command,
        cpu_time_ms, memory_rss_kb, execution_mode, duration_ms, details_json
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        ppid = excluded.ppid,
        state = excluded.state,
        cpu_time_ms = excluded.cpu_time_ms,
        memory_rss_kb = excluded.memory_rss_kb,
        duration_ms = excluded.duration_ms,
        details_json = excluded.details_json
    `).run(
      params.id,
      params.workloadId,
      params.pid,
      params.ppid,
      params.state,
      params.command,
      params.cpuTimeMs ?? 0,
      params.memoryRssKb ?? 0,
      params.executionMode,
      params.durationMs ?? 0,
      JSON.stringify(params.details ?? {})
    );
  }

  static updateProcessState(
    workloadId: string,
    pid: number,
    state: string,
    updates?: {
      ppid?: number;
      exitCode?: number | null;
      cpuTimeMs?: number;
      memoryRssKb?: number;
      durationMs?: number;
      details?: Record<string, unknown>;
      terminated?: boolean;
    }
  ): void {
    const db = getDatabase();
    const existing = db
      .prepare('SELECT id, ppid, cpu_time_ms, memory_rss_kb, duration_ms, details_json FROM processes WHERE workload_id = ? AND pid = ?')
      .get(workloadId, pid) as
      | { id: string; ppid: number; cpu_time_ms: number; memory_rss_kb: number; duration_ms: number; details_json: string }
      | undefined;

    if (!existing) return;

    let mergedDetails: Record<string, unknown> = {};
    try {
      mergedDetails = JSON.parse(existing.details_json || '{}');
    } catch {
      mergedDetails = {};
    }
    if (updates?.details) {
      mergedDetails = { ...mergedDetails, ...updates.details };
    }

    const isTerminated = updates?.terminated || state === 'TERMINATED' || state === 'CANCELLED';
    db.prepare(`
      UPDATE processes
      SET state = ?,
          ppid = ?,
          exit_code = COALESCE(?, exit_code),
          cpu_time_ms = ?,
          memory_rss_kb = ?,
          duration_ms = ?,
          details_json = ?,
          terminated_at = CASE WHEN ? = 1 THEN COALESCE(terminated_at, CURRENT_TIMESTAMP) ELSE terminated_at END
      WHERE id = ?
    `).run(
      state,
      updates?.ppid ?? existing.ppid,
      updates?.exitCode ?? null,
      updates?.cpuTimeMs ?? existing.cpu_time_ms,
      updates?.memoryRssKb ?? existing.memory_rss_kb,
      updates?.durationMs ?? existing.duration_ms,
      JSON.stringify(mergedDetails),
      isTerminated ? 1 : 0,
      existing.id
    );
  }

  static appendLog(
    workloadId: string,
    level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG',
    source: 'ENGINE' | 'BACKEND' | 'SUPERVISOR',
    message: string
  ): void {
    const db = getDatabase();
    db.prepare(`
      INSERT INTO execution_logs (workload_id, log_level, source, message)
      VALUES (?, ?, ?, ?)
    `).run(workloadId, level, source, message);
  }

  static listProcesses(options?: { limit?: number; workloadId?: string; activeOnly?: boolean }): ProcessRow[] {
    const db = getDatabase();
    const limit = Math.min(Math.max(options?.limit ?? 60, 1), 200);
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (options?.workloadId) {
      clauses.push('p.workload_id = ?');
      params.push(options.workloadId);
    }
    if (options?.activeOnly) {
      clauses.push("p.state NOT IN ('TERMINATED', 'CANCELLED')");
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(limit);

    return db
      .prepare(`
        SELECT p.*, w.name AS workload_name, w.type AS workload_type, w.status AS workload_status
        FROM processes p
        JOIN workloads w ON w.id = p.workload_id
        ${whereSql}
        ORDER BY p.started_at DESC, p.rowid DESC
        LIMIT ?
      `)
      .all(...params) as ProcessRow[];
  }

  static listRecentWorkloads(limit = 20): WorkloadRow[] {
    const db = getDatabase();
    return db
      .prepare(`
        SELECT * FROM workloads
        ORDER BY created_at DESC, rowid DESC
        LIMIT ?
      `)
      .all(limit) as WorkloadRow[];
  }

  static getWorkloadDetail(workloadId: string): {
    workload: WorkloadRow;
    processes: ProcessRow[];
    logs: ExecutionLogRow[];
  } | null {
    const db = getDatabase();
    const workload = db.prepare('SELECT * FROM workloads WHERE id = ?').get(workloadId) as WorkloadRow | undefined;
    if (!workload) return null;

    const processes = db
      .prepare('SELECT * FROM processes WHERE workload_id = ? ORDER BY rowid ASC')
      .all(workloadId) as ProcessRow[];
    const logs = db
      .prepare('SELECT * FROM execution_logs WHERE workload_id = ? ORDER BY id ASC')
      .all(workloadId) as ExecutionLogRow[];

    return { workload, processes, logs };
  }
}

