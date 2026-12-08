import { Request, Response } from 'express';
import {
  diningPhilosophersSchema,
  producerConsumerSchema,
  raceConditionSchema,
  readersWritersSchema,
  threadPoolSchema,
} from '../validators/sync.validator.js';
import { SyncService } from '../services/sync.service.js';
import { SyncRepository } from '../repositories/sync.repository.js';

export class SyncController {
  static history(req: Request, res: Response): void {
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 50;
    const safeLimit = Number.isNaN(limit) ? 50 : limit;
    res.json({
      status: 'ok',
      threads: SyncRepository.listThreads(safeLimit),
      events: SyncRepository.listRecentSyncEvents(safeLimit),
    });
  }

  static async threadPool(req: Request, res: Response): Promise<void> {
    const parsed = threadPoolSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ status: 'error', message: 'Invalid thread pool parameters', issues: parsed.error.flatten().fieldErrors });
      return;
    }
    try {
      const data = await SyncService.runThreadPool(parsed.data);
      res.json({ status: 'ok', data });
    } catch (err: any) {
      res.status(500).json({ status: 'error', message: err?.message || 'Thread pool execution failed' });
    }
  }

  static async raceCondition(req: Request, res: Response): Promise<void> {
    const parsed = raceConditionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ status: 'error', message: 'Invalid race condition parameters', issues: parsed.error.flatten().fieldErrors });
      return;
    }
    try {
      const data = await SyncService.runRaceCondition(parsed.data);
      res.json({ status: 'ok', data });
    } catch (err: any) {
      res.status(500).json({ status: 'error', message: err?.message || 'Race condition test failed' });
    }
  }

  static async producerConsumer(req: Request, res: Response): Promise<void> {
    const parsed = producerConsumerSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ status: 'error', message: 'Invalid producer-consumer parameters', issues: parsed.error.flatten().fieldErrors });
      return;
    }
    try {
      const data = await SyncService.runProducerConsumer(parsed.data);
      res.json({ status: 'ok', data });
    } catch (err: any) {
      res.status(500).json({ status: 'error', message: err?.message || 'Producer-Consumer demo failed' });
    }
  }

  static async readersWriters(req: Request, res: Response): Promise<void> {
    const parsed = readersWritersSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ status: 'error', message: 'Invalid readers-writers parameters', issues: parsed.error.flatten().fieldErrors });
      return;
    }
    try {
      const data = await SyncService.runReadersWriters(parsed.data);
      res.json({ status: 'ok', data });
    } catch (err: any) {
      res.status(500).json({ status: 'error', message: err?.message || 'Readers-Writers demo failed' });
    }
  }

  static async diningPhilosophers(req: Request, res: Response): Promise<void> {
    const parsed = diningPhilosophersSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ status: 'error', message: 'Invalid dining philosophers parameters', issues: parsed.error.flatten().fieldErrors });
      return;
    }
    try {
      const data = await SyncService.runDiningPhilosophers(parsed.data);
      res.json({ status: 'ok', data });
    } catch (err: any) {
      res.status(500).json({ status: 'error', message: err?.message || 'Dining Philosophers demo failed' });
    }
  }
}

