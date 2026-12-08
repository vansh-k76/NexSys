import { Request, Response } from 'express';
import {
  compareScheduleSchema,
  dispatchScheduleSchema,
  simulateScheduleSchema,
} from '../validators/scheduling.validator.js';
import { SchedulingService } from '../services/scheduling.service.js';
import { SchedulingRepository } from '../repositories/scheduling.repository.js';

export class SchedulingController {
  static history(req: Request, res: Response): void {
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 15;
    const rows = SchedulingRepository.listRecentSchedules(Number.isNaN(limit) ? 15 : limit);
    res.json({ status: 'ok', history: rows });
  }

  static async simulate(req: Request, res: Response): Promise<void> {
    const parsed = simulateScheduleSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid scheduling simulation parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const data = await SchedulingService.simulate(parsed.data);
      res.json({ status: 'ok', data });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error?.message || 'Simulation failed' });
    }
  }

  static async compare(req: Request, res: Response): Promise<void> {
    const parsed = compareScheduleSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid scheduling comparison parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const data = await SchedulingService.compare(parsed.data);
      res.json({ status: 'ok', data });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error?.message || 'Comparison failed' });
    }
  }

  static async dispatch(req: Request, res: Response): Promise<void> {
    const parsed = dispatchScheduleSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid scheduling dispatch parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const data = await SchedulingService.dispatch(parsed.data);
      res.json({ status: 'ok', data });
    } catch (error: any) {
      const statusCode = error?.message?.includes('safety ceiling') ? 400 : 500;
      res.status(statusCode).json({
        status: 'error',
        message: error?.message || 'Workload dispatch failed',
      });
    }
  }
}

