import { Request, Response } from 'express';
import { z } from 'zod';
import {
  TelemetryService,
  computeProcCpuDelta,
  parseProcLoadavg,
  parseProcMeminfo,
  parseProcStat,
} from '../services/telemetry.service.js';
import { emitSocketEvent } from '../services/socket_hub.js';

const procfsParseSchema = z.object({
  stat1: z.string().min(5).max(65536),
  stat2: z.string().min(5).max(65536),
  meminfo: z.string().min(5).max(65536),
  loadavg: z.string().min(3).max(4096),
});

export class TelemetryController {
  static current(req: Request, res: Response): void {
    const data = TelemetryService.collectSnapshot(true);
    res.json({ status: 'ok', data });
  }

  static history(req: Request, res: Response): void {
    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 60;
    const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, rawLimit)) : 60;
    const data = TelemetryService.getHistory(limit);
    res.json({ status: 'ok', data });
  }

  static probeNow(req: Request, res: Response): void {
    const snap = TelemetryService.collectSnapshot(true);
    emitSocketEvent('metrics:updated', snap);
    res.json({ status: 'ok', data: snap });
  }

  static parseProcfsFixture(req: Request, res: Response): void {
    const parsed = procfsParseSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid ProcFS payload',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const t1 = parseProcStat(parsed.data.stat1);
    const t2 = parseProcStat(parsed.data.stat2);
    if (!t1 || !t2) {
      res.status(400).json({ status: 'error', message: 'Could not parse cpu line from stat1/stat2' });
      return;
    }

    res.json({
      status: 'ok',
      data: {
        cpu: computeProcCpuDelta(t1, t2),
        memory: parseProcMeminfo(parsed.data.meminfo),
        loadavg: parseProcLoadavg(parsed.data.loadavg),
      },
    });
  }
}

