import { Request, Response } from 'express';
import {
  bankersRequestSchema,
  bankersSafetySchema,
  deadlockDetectSchema,
} from '../validators/deadlock.validator.js';
import { DeadlockService } from '../services/deadlock.service.js';

export class DeadlockController {
  static bankersSafety(req: Request, res: Response): void {
    const parsed = bankersSafetySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid Banker safety parameters',
        issues: parsed.error.flatten().fieldErrors,
        formErrors: parsed.error.flatten().formErrors,
      });
      return;
    }

    const data = DeadlockService.runBankersSafety(parsed.data);
    res.json({ status: 'ok', data });
  }

  static bankersRequest(req: Request, res: Response): void {
    const parsed = bankersRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid Banker resource request parameters',
        issues: parsed.error.flatten().fieldErrors,
        formErrors: parsed.error.flatten().formErrors,
      });
      return;
    }

    const data = DeadlockService.runBankersRequest(parsed.data);
    res.json({ status: 'ok', data });
  }

  static detect(req: Request, res: Response): void {
    const parsed = deadlockDetectSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid deadlock detection parameters',
        issues: parsed.error.flatten().fieldErrors,
        formErrors: parsed.error.flatten().formErrors,
      });
      return;
    }

    const data = DeadlockService.runDeadlockDetection(parsed.data);
    res.json({ status: 'ok', data });
  }
}

