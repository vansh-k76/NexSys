import { getDatabase } from './db.js';

export interface ThreadRow {
  id: string;
  workload_id: string;
  pthread_id: string;
  task_index: number;
  state: string;
  started_at: string;
  completed_at: string | null;
  execution_duration_ms: number;
}

export interface SyncEventRow {
  id: string;
  run_id: string;
  thread_id: string | null;
  event_type: string;
  resource_name: string;
  details_json: string | null;
  timestamp: string;
}

export class SyncRepository {
  static upsertThread(params: {
    id: string;
    workloadId: string;
    pthreadId: string;
    taskIndex: number;
    state: string;
    durationMs?: number;
    completed?: boolean;
  }): void {
    const db = getDatabase();
    db.prepare(`
      INSERT INTO threads (id, workload_id, pthread_id, task_index, state, execution_duration_ms, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE NULL END)
      ON CONFLICT(id) DO UPDATE SET
        state = excluded.state,
        execution_duration_ms = excluded.execution_duration_ms,
        completed_at = COALESCE(excluded.completed_at, threads.completed_at)
    `).run(
      params.id,
      params.workloadId,
      params.pthreadId,
      params.taskIndex,
      params.state,
      params.durationMs ?? 0,
      params.completed ? 1 : 0
    );
  }

  static insertSyncEvent(params: {
    id: string;
    runId: string;
    threadId?: string | null;
    eventType: string;
    resourceName: string;
    details?: Record<string, unknown>;
  }): void {
    const db = getDatabase();
    db.prepare(`
      INSERT INTO sync_events (id, run_id, thread_id, event_type, resource_name, details_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      params.id,
      params.runId,
      params.threadId ?? null,
      params.eventType,
      params.resourceName,
      params.details ? JSON.stringify(params.details) : null
    );
  }

  static listThreads(limit = 40): ThreadRow[] {
    const db = getDatabase();
    return db
      .prepare('SELECT * FROM threads ORDER BY started_at DESC, rowid DESC LIMIT ?')
      .all(Math.min(Math.max(limit, 1), 100)) as ThreadRow[];
  }

  static listRecentSyncEvents(limit = 50): SyncEventRow[] {
    const db = getDatabase();
    return db
      .prepare('SELECT * FROM sync_events ORDER BY timestamp DESC, rowid DESC LIMIT ?')
      .all(Math.min(Math.max(limit, 1), 200)) as SyncEventRow[];
  }
}

