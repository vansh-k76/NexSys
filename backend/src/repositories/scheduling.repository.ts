import { getDatabase } from './db.js';

export interface SchedulingResultRow {
  id: string;
  run_id: string;
  algorithm: string;
  time_quantum: number | null;
  metrics_json: string;
  gantt_json: string;
  created_at: string;
  workload_id?: string;
  workload_name?: string;
  workload_type?: string;
}

export class SchedulingRepository {
  static insertSchedulingResult(params: {
    id: string;
    runId: string;
    algorithm: string;
    timeQuantum: number | null;
    metrics: Record<string, unknown>;
    gantt: unknown[];
  }): void {
    const db = getDatabase();
    db.prepare(`
      INSERT INTO scheduling_results (id, run_id, algorithm, time_quantum, metrics_json, gantt_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      params.id,
      params.runId,
      params.algorithm,
      params.timeQuantum,
      JSON.stringify(params.metrics),
      JSON.stringify(params.gantt)
    );
  }

  static listRecentSchedules(limit = 15): SchedulingResultRow[] {
    const db = getDatabase();
    const safeLimit = Math.min(Math.max(limit, 1), 50);
    return db
      .prepare(`
        SELECT sr.*, er.workload_id, w.name AS workload_name, w.type AS workload_type
        FROM scheduling_results sr
        JOIN execution_runs er ON er.id = sr.run_id
        JOIN workloads w ON w.id = er.workload_id
        ORDER BY sr.created_at DESC, sr.rowid DESC
        LIMIT ?
      `)
      .all(safeLimit) as SchedulingResultRow[];
  }
}

