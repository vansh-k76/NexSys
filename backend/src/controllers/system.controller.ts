import { Request, Response } from 'express';
import { CONFIG } from '../config/index.js';
import { getDatabase } from '../repositories/db.js';
import { TelemetryService } from '../services/telemetry.service.js';
import {
  emitSystemNotification,
  getConnectedSocketCount,
  getRecentNotifications,
} from '../services/socket_hub.js';
import { systemSettingsPatchSchema, testNotificationSchema } from '../validators/system.validator.js';

interface PlatformSettings {
  telemetryEnabled: boolean;
  telemetryIntervalMs: number;
  restFallbackIntervalMs: number;
  theme: 'dark-cyan' | 'high-contrast' | 'emerald-terminal';
  toastNotifications: boolean;
  maxHistoryLimit: number;
}

const settingsState: PlatformSettings = {
  telemetryEnabled: true,
  telemetryIntervalMs: 1000,
  restFallbackIntervalMs: 2500,
  theme: 'dark-cyan',
  toastNotifications: true,
  maxHistoryLimit: 100,
};

export class SystemController {
  static getSettings(_req: Request, res: Response): void {
    const db = getDatabase();
    const polling = TelemetryService.getPollingConfig();
    settingsState.telemetryEnabled = polling.enabled;
    settingsState.telemetryIntervalMs = polling.intervalMs;

    const tableNames = [
      'workloads',
      'execution_runs',
      'processes',
      'threads',
      'scheduling_results',
      'sync_events',
      'file_operations',
      'execution_logs',
      'system_metrics',
    ];

    const tableCounts: Record<string, number> = {};
    for (const table of tableNames) {
      const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
      tableCounts[table] = row?.count ?? 0;
    }

    res.json({
      status: 'ok',
      settings: settingsState,
      environment: {
        platform: process.platform,
        nodeVersion: process.version,
        port: CONFIG.PORT,
        sandboxDir: CONFIG.SANDBOX_DIR,
        dbPath: CONFIG.DB_PATH,
        connectedSockets: getConnectedSocketCount(),
      },
      tableCounts,
    });
  }

  static patchSettings(req: Request, res: Response): void {
    const parsed = systemSettingsPatchSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid settings update',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const patch = parsed.data;
    if (typeof patch.telemetryEnabled === 'boolean') {
      settingsState.telemetryEnabled = patch.telemetryEnabled;
    }
    if (typeof patch.telemetryIntervalMs === 'number') {
      settingsState.telemetryIntervalMs = patch.telemetryIntervalMs;
    }
    if (typeof patch.restFallbackIntervalMs === 'number') {
      settingsState.restFallbackIntervalMs = patch.restFallbackIntervalMs;
    }
    if (patch.theme) {
      settingsState.theme = patch.theme;
    }
    if (typeof patch.toastNotifications === 'boolean') {
      settingsState.toastNotifications = patch.toastNotifications;
    }
    if (typeof patch.maxHistoryLimit === 'number') {
      settingsState.maxHistoryLimit = patch.maxHistoryLimit;
    }

    TelemetryService.configurePolling({
      enabled: settingsState.telemetryEnabled,
      intervalMs: settingsState.telemetryIntervalMs,
    });

    emitSystemNotification({
      category: 'SYSTEM_INFO',
      severity: 'info',
      title: 'Platform Settings Updated',
      message: `Theme=${settingsState.theme}, Telemetry=${settingsState.telemetryEnabled ? `${settingsState.telemetryIntervalMs}ms` : 'paused'}, Fallback=${settingsState.restFallbackIntervalMs}ms`,
    });

    res.json({
      status: 'ok',
      settings: settingsState,
    });
  }

  static getNotifications(req: Request, res: Response): void {
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 20;
    res.json({
      status: 'ok',
      notifications: getRecentNotifications(Number.isFinite(limit) ? limit : 20),
    });
  }

  static triggerTestNotification(req: Request, res: Response): void {
    const parsed = testNotificationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid notification payload',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const { category, title, message } = parsed.data;
    const defaults: Record<string, { severity: 'success' | 'warning' | 'error' | 'info'; title: string; message: string }> = {
      WORKLOAD_COMPLETED: {
        severity: 'success',
        title: 'Workload Completed',
        message: 'Background OS workload finished and persisted to SQLite.',
      },
      LOCK_TIMEOUT: {
        severity: 'warning',
        title: 'Mutex Lock Timeout',
        message: 'Synchronization worker exceeded semaphore wait threshold (diagnostic alert).',
      },
      DEADLOCK_DETECTED: {
        severity: 'error',
        title: 'Deadlock Cycle Detected',
        message: 'Circular Wait-For Graph edge detected across shared resource allocation.',
      },
      WORKLOAD_FAILED: {
        severity: 'error',
        title: 'Workload Failed',
        message: 'Supervised execution exited with a non-zero status code.',
      },
      WORKLOAD_STARTED: {
        severity: 'info',
        title: 'Workload Dispatched',
        message: 'Execution task queued on supervisor control plane.',
      },
      SYSTEM_INFO: {
        severity: 'info',
        title: 'NexSys Diagnostics',
        message: 'Control plane health and WebSocket broadcast verified.',
      },
    };

    const d = defaults[category] ?? defaults.SYSTEM_INFO;
    const note = emitSystemNotification({
      category,
      severity: d.severity,
      title: title || d.title,
      message: message || d.message,
    });

    res.json({ status: 'ok', notification: note });
  }
}

