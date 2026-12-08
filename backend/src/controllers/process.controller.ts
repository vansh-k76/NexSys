import { Request, Response } from 'express';
import {
  forkExecSchema,
  ipcPipeSchema,
  zombieOrphanSchema,
} from '../validators/process.validator.js';
import { ProcessService } from '../services/process.service.js';
import { ProcessRepository } from '../repositories/process.repository.js';
import { EngineBridge } from '../services/engine_bridge.js';

export class ProcessController {
  static listProcesses(req: Request, res: Response): void {
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 60;
    const workloadId = req.query.workloadId ? String(req.query.workloadId) : undefined;
    const activeOnly = req.query.activeOnly === 'true';

    const processes = ProcessRepository.listProcesses({
      limit: Number.isNaN(limit) ? 60 : limit,
      workloadId,
      activeOnly,
    });
    const recentWorkloads = ProcessRepository.listRecentWorkloads(15);
    const bridge = EngineBridge.getInstance();

    res.json({
      status: 'ok',
      executionMode: bridge.getExecutionMode(),
      activeWorkloads: bridge.getActiveWorkloadIds(),
      processes,
      recentWorkloads,
    });
  }

  static async listHostProcesses(req: Request, res: Response): Promise<void> {
    try {
      const result = await ProcessService.getHostProcesses();
      res.json({ status: 'ok', ...result });
    } catch (err: any) {
      res.status(500).json({ status: 'error', message: err.message });
    }
  }

  static async killHostProcess(req: Request, res: Response): Promise<void> {
    const pid = parseInt(String(req.body?.pid), 10);
    if (!pid || Number.isNaN(pid)) {
      res.status(400).json({ status: 'error', message: 'Valid PID required' });
      return;
    }
    const result = await ProcessService.killHostProcess(pid);
    if (result.success) {
      res.json({ status: 'ok', ...result });
    } else {
      res.status(400).json({ status: 'error', ...result });
    }
  }

  static getWorkloadDetail(req: Request, res: Response): void {
    const workloadId = String(req.params.id);
    const detail = ProcessRepository.getWorkloadDetail(workloadId);
    if (!detail) {
      res.status(404).json({ status: 'error', message: `Workload ${workloadId} not found` });
      return;
    }
    res.json({ status: 'ok', ...detail });
  }

  static async launchForkExec(req: Request, res: Response): Promise<void> {
    const parsed = forkExecSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid Fork-Exec workload parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const result = await ProcessService.launchForkExec(parsed.data);
      res.json({ status: 'ok', data: result });
    } catch (error: any) {
      const statusCode = error?.message === 'WORKLOAD_CANCELLED' ? 409 : 500;
      res.status(statusCode).json({
        status: 'error',
        message: error?.message || 'Fork-Exec execution failed',
      });
    }
  }

  static async runIpcPipe(req: Request, res: Response): Promise<void> {
    const parsed = ipcPipeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid POSIX Pipe IPC parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const result = await ProcessService.runIpcPipeDemo(parsed.data);
      res.json({ status: 'ok', data: result });
    } catch (error: any) {
      res.status(500).json({
        status: 'error',
        message: error?.message || 'IPC pipe execution failed',
      });
    }
  }

  static async runZombieOrphan(req: Request, res: Response): Promise<void> {
    const parsed = zombieOrphanSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid Zombie/Orphan lifecycle parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const result = await ProcessService.runZombieOrphanDemo(parsed.data);
      res.json({ status: 'ok', data: result });
    } catch (error: any) {
      res.status(500).json({
        status: 'error',
        message: error?.message || 'Zombie/Orphan lifecycle demo failed',
      });
    }
  }

  static async cancelWorkload(req: Request, res: Response): Promise<void> {
    const workloadId = String(req.params.id);
    const result = await ProcessService.cancelWorkload(workloadId);
    if (!result.cancelled) {
      res.status(404).json({
        status: 'error',
        message: `Workload ${workloadId} is not currently active`,
      });
      return;
    }
    res.json({ status: 'ok', data: result });
  }
}

