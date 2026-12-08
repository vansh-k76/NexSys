import { Request, Response } from 'express';
import { diskCompareSchema, diskSimulateSchema } from '../validators/storage.validator.js';
import { DiskService } from '../services/disk.service.js';

export class DiskController {
  static simulate(req: Request, res: Response): void {
    const parsed = diskSimulateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid disk scheduling parameters',
        issues: parsed.error.flatten().fieldErrors,
        formErrors: parsed.error.flatten().formErrors,
      });
      return;
    }

    const data = DiskService.runSimulation(parsed.data);
    res.json({ status: 'ok', data });
  }

  static compare(req: Request, res: Response): void {
    const parsed = diskCompareSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid disk comparison parameters',
        issues: parsed.error.flatten().fieldErrors,
        formErrors: parsed.error.flatten().formErrors,
      });
      return;
    }

    const data = DiskService.runComparison(parsed.data);
    res.json({ status: 'ok', data });
  }
}

