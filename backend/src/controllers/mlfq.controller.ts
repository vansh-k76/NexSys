import { Request, Response } from 'express';
import crypto from 'crypto';
import {
  dispatchMlfqSchema,
  pipSimulationSchema,
  simulateMlfqSchema,
} from '../validators/mlfq.validator.js';
import { MlfqEngine } from '../services/mlfq.engine.js';
import { PipEngine } from '../services/pip.engine.js';
import { SchedulerEngine } from '../services/scheduler.engine.js';
import { emitSocketEvent, emitSystemNotification } from '../services/socket_hub.js';

export class MlfqController {
  public static async simulate(req: Request, res: Response): Promise<void> {
    const parsed = simulateMlfqSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid MLFQ simulation parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const data = MlfqEngine.simulate(parsed.data);
      res.json({ status: 'ok', data });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error?.message || 'MLFQ Simulation failed' });
    }
  }

  public static async compare(req: Request, res: Response): Promise<void> {
    const parsed = simulateMlfqSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid MLFQ comparison parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const mlfqResult = MlfqEngine.simulate(parsed.data);
      // Map processes for classic SchedulerEngine comparison
      const standardProcs = parsed.data.processes.map((p) => ({
        id: p.id,
        name: p.name,
        arrivalTime: p.arrivalTime,
        burstTime: p.burstTime,
        priority: p.priority,
      }));

      const rrResult = SchedulerEngine.simulate('RR', standardProcs, parsed.data.queueQuanta[0] || 2);
      const srtfResult = SchedulerEngine.simulate('SRTF', standardProcs);
      const fcfsResult = SchedulerEngine.simulate('FCFS', standardProcs);

      res.json({
        status: 'ok',
        data: {
          mlfq: mlfqResult,
          comparisons: [
            {
              algorithm: 'MLFQ (4-Level Exponential)',
              avgWaitingTime: mlfqResult.metrics.avgWaitingTime,
              avgTurnaroundTime: mlfqResult.metrics.avgTurnaroundTime,
              avgResponseTime: mlfqResult.metrics.avgResponseTime,
              contextSwitches: mlfqResult.metrics.contextSwitches,
              cpuUtilizationPercent: mlfqResult.metrics.cpuUtilizationPercent,
              throughput: mlfqResult.metrics.throughput,
            },
            {
              algorithm: 'Round Robin (Q=' + (parsed.data.queueQuanta[0] || 2) + ')',
              avgWaitingTime: rrResult.metrics.avgWaitingTime,
              avgTurnaroundTime: rrResult.metrics.avgTurnaroundTime,
              avgResponseTime: rrResult.metrics.avgResponseTime,
              contextSwitches: rrResult.metrics.contextSwitches,
              cpuUtilizationPercent: rrResult.metrics.cpuUtilizationPercent,
              throughput: rrResult.metrics.throughput,
            },
            {
              algorithm: 'SRTF (Preemptive SJF)',
              avgWaitingTime: srtfResult.metrics.avgWaitingTime,
              avgTurnaroundTime: srtfResult.metrics.avgTurnaroundTime,
              avgResponseTime: srtfResult.metrics.avgResponseTime,
              contextSwitches: srtfResult.metrics.contextSwitches,
              cpuUtilizationPercent: srtfResult.metrics.cpuUtilizationPercent,
              throughput: srtfResult.metrics.throughput,
            },
            {
              algorithm: 'FCFS (First-Come First-Served)',
              avgWaitingTime: fcfsResult.metrics.avgWaitingTime,
              avgTurnaroundTime: fcfsResult.metrics.avgTurnaroundTime,
              avgResponseTime: fcfsResult.metrics.avgResponseTime,
              contextSwitches: fcfsResult.metrics.contextSwitches,
              cpuUtilizationPercent: fcfsResult.metrics.cpuUtilizationPercent,
              throughput: fcfsResult.metrics.throughput,
            },
          ],
        },
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error?.message || 'Comparison failed' });
    }
  }

  public static async priorityInheritance(req: Request, res: Response): Promise<void> {
    const parsed = pipSimulationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid Priority Inheritance simulation parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const data = PipEngine.compareBoth(parsed.data);
      res.json({ status: 'ok', data });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error?.message || 'PIP Simulation failed' });
    }
  }

  public static async dispatch(req: Request, res: Response): Promise<void> {
    const parsed = dispatchMlfqSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid MLFQ dispatch parameters',
        issues: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const workloadId = `mlfq-${crypto.randomUUID().slice(0, 8)}`;
      const sim = MlfqEngine.simulate(parsed.data);

      emitSystemNotification({
        category: 'WORKLOAD_STARTED',
        severity: 'info',
        title: 'MLFQ Dispatch Started',
        message: `Executing real-time MLFQ workload (${sim.processes.length} threads across 4 priority queues)`,
        workloadId,
      });

      emitSocketEvent('mlfq:dispatch_started', {
        workloadId,
        algorithm: 'MLFQ',
        queueQuanta: parsed.data.queueQuanta,
        agingThreshold: parsed.data.agingThreshold,
        totalGanttSegments: sim.gantt.length,
      });

      // Stream events asynchronously to simulate live real-time scheduler execution
      (async () => {
        const scaleMs = Math.max(10, parsed.data.burstScaleMs || 30);
        for (let i = 0; i < sim.timeline.length; i++) {
          const snapshot = sim.timeline[i];
          emitSocketEvent('mlfq:step', {
            workloadId,
            stepIndex: i,
            totalSteps: sim.timeline.length,
            snapshot,
          });
          await new Promise((r) => setTimeout(r, scaleMs));
        }

        emitSystemNotification({
          category: 'WORKLOAD_COMPLETED',
          severity: 'success',
          title: 'MLFQ Dispatch Completed',
          message: `Finished MLFQ execution. Avg Waiting Time: ${sim.metrics.avgWaitingTime}ms, Demotions: ${sim.metrics.totalDemotions}`,
          workloadId,
        });

        emitSocketEvent('mlfq:dispatch_completed', {
          workloadId,
          metrics: sim.metrics,
        });
      })().catch((err) => console.error('[MLFQ Dispatch Background Error]', err));

      res.json({
        status: 'ok',
        workloadId,
        message: 'MLFQ workload dispatched in real-time execution mode',
        plan: sim,
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error?.message || 'Dispatch failed' });
    }
  }
}
