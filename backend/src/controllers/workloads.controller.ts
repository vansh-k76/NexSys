import { Request, Response } from 'express';
import { getDatabase } from '../repositories/db.js';
import { ProcessRepository } from '../repositories/process.repository.js';
import { EngineBridge } from '../services/engine_bridge.js';
import { SyncRepository } from '../repositories/sync.repository.js';

export class WorkloadsController {
  static listWorkloads(req: Request, res: Response): void {
    const db = getDatabase();
    const status = req.query.status ? String(req.query.status).trim() : '';
    const type = req.query.type ? String(req.query.type).trim() : '';
    const search = req.query.search ? String(req.query.search).trim() : '';
    const rawLimit = req.query.limit ? parseInt(String(req.query.limit), 10) : 60;
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 250) : 60;

    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (status && status !== 'ALL') {
      clauses.push('w.status = ?');
      params.push(status);
    }
    if (type && type !== 'ALL') {
      clauses.push('w.type = ?');
      params.push(type);
    }
    if (search) {
      clauses.push('(w.name LIKE ? OR w.id LIKE ? OR w.type LIKE ?)');
      const pat = `%${search}%`;
      params.push(pat, pat, pat);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(limit);

    const workloads = db
      .prepare(`
        SELECT w.*,
               (SELECT COUNT(*) FROM processes p WHERE p.workload_id = w.id) AS process_count,
               (SELECT COUNT(*) FROM threads t WHERE t.workload_id = w.id) AS thread_count,
               (SELECT er.duration_ms FROM execution_runs er WHERE er.workload_id = w.id ORDER BY er.rowid DESC LIMIT 1) AS duration_ms,
               (SELECT er.outcome FROM execution_runs er WHERE er.workload_id = w.id ORDER BY er.rowid DESC LIMIT 1) AS outcome
        FROM workloads w
        ${whereSql}
        ORDER BY w.created_at DESC, w.rowid DESC
        LIMIT ?
      `)
      .all(...params);

    const typeRows = db
      .prepare('SELECT DISTINCT type FROM workloads ORDER BY type ASC')
      .all() as Array<{ type: string }>;

    const activeRows = db
      .prepare(`
        SELECT id, name, type, status, started_at, created_at
        FROM workloads
        WHERE status IN ('RUNNING', 'PENDING')
        ORDER BY created_at DESC, rowid DESC
        LIMIT 20
      `)
      .all();

    res.json({
      status: 'ok',
      activeCount: activeRows.length,
      activeWorkloads: activeRows,
      availableTypes: typeRows.map((r) => r.type),
      workloads,
    });
  }

  static listActive(req: Request, res: Response): void {
    const db = getDatabase();
    const bridge = EngineBridge.getInstance();
    const active = db
      .prepare(`
        SELECT id, name, type, status, started_at, created_at
        FROM workloads
        WHERE status IN ('RUNNING', 'PENDING')
        ORDER BY created_at DESC, rowid DESC
        LIMIT 25
      `)
      .all();

    res.json({
      status: 'ok',
      activeCount: active.length,
      engineActiveIds: bridge.getActiveWorkloadIds(),
      activeWorkloads: active,
      timestamp: new Date().toISOString(),
    });
  }

  static listThreads(req: Request, res: Response): void {
    const db = getDatabase();
    const state = req.query.state ? String(req.query.state).trim() : '';
    const workloadId = req.query.workloadId ? String(req.query.workloadId).trim() : '';
    const rawLimit = req.query.limit ? parseInt(String(req.query.limit), 10) : 80;
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 80;

    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (state && state !== 'ALL') {
      clauses.push('t.state = ?');
      params.push(state);
    }
    if (workloadId) {
      clauses.push('t.workload_id = ?');
      params.push(workloadId);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(limit);

    const threads = db
      .prepare(`
        SELECT t.*, w.name AS workload_name, w.type AS workload_type, w.status AS workload_status
        FROM threads t
        JOIN workloads w ON w.id = t.workload_id
        ${whereSql}
        ORDER BY t.started_at DESC, t.rowid DESC
        LIMIT ?
      `)
      .all(...params);

    const summary = db
      .prepare(`
        SELECT state, COUNT(*) AS count
        FROM threads
        GROUP BY state
      `)
      .all() as Array<{ state: string; count: number }>;

    const recentSyncEvents = SyncRepository.listRecentSyncEvents(30);

    res.json({
      status: 'ok',
      threads,
      stateSummary: summary,
      recentSyncEvents,
    });
  }

  static getWorkloadDetail(req: Request, res: Response): void {
    const db = getDatabase();
    const workloadId = String(req.params.id);
    const base = ProcessRepository.getWorkloadDetail(workloadId);
    if (!base) {
      res.status(404).json({ status: 'error', message: `Workload ${workloadId} not found` });
      return;
    }

    const runs = db
      .prepare('SELECT * FROM execution_runs WHERE workload_id = ? ORDER BY rowid DESC')
      .all(workloadId);
    const threads = db
      .prepare('SELECT * FROM threads WHERE workload_id = ? ORDER BY task_index ASC, rowid ASC')
      .all(workloadId);
    const syncEvents = db
      .prepare(`
        SELECT se.*
        FROM sync_events se
        JOIN execution_runs er ON er.id = se.run_id
        WHERE er.workload_id = ?
        ORDER BY se.timestamp DESC, se.rowid DESC
        LIMIT 100
      `)
      .all(workloadId);

    res.json({
      status: 'ok',
      ...base,
      runs,
      threads,
      syncEvents,
    });
  }
}

