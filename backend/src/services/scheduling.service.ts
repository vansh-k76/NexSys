import crypto from 'crypto';
import { spawn } from 'child_process';
import { EngineBridge } from './engine_bridge.js';
import { ProcessRepository } from '../repositories/process.repository.js';
import { SchedulingRepository } from '../repositories/scheduling.repository.js';
import { SchedulerEngine, ScheduleSimulationResult } from './scheduler.engine.js';
import { emitSocketEvent, emitSystemNotification } from './socket_hub.js';
import {
  CompareScheduleInput,
  DispatchScheduleInput,
  SimulateScheduleInput,
} from '../validators/scheduling.validator.js';

export interface DispatchedSliceReport {
  sliceIndex: number;
  processId: string;
  processName: string;
  isIdle: boolean;
  osPid: number | null;
  logicalStart: number;
  logicalEnd: number;
  theoreticalDurationMs: number;
  actualWallTimeMs: number;
  varianceMs: number;
}

function runCpuSliceWorker(targetMs: number): Promise<{ pid: number; actualMs: number; checksum: number }> {
  return new Promise((resolve, reject) => {
    // Pure CPU-bound arithmetic loop running inside an isolated Node worker (zero shell)
    const workerScript = `
      const targetMs = Number(process.argv[1]) || 50;
      const start = process.hrtime.bigint();
      let acc = 0;
      let n = 2;
      while (Number((process.hrtime.bigint() - start) / 1000000n) < targetMs) {
        let prime = true;
        for (let d = 2; d * d <= n; d++) {
          if (n % d === 0) { prime = false; break; }
        }
        if (prime) acc = (acc + n) % 1000000007;
        n++;
        if (n > 50000) n = 2;
      }
      const elapsed = Number((process.hrtime.bigint() - start) / 1000000n);
      process.stdout.write(JSON.stringify({ actualMs: elapsed, checksum: acc }));
    `;

    const startNs = process.hrtime.bigint();
    const child = spawn(process.execPath, ['-e', workerScript, String(targetMs)], {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });

    const pid = child.pid ?? -1;
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => {
      out += d.toString('utf8');
    });
    child.stderr.on('data', (d: Buffer) => {
      err += d.toString('utf8');
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      const wallMs = Number((process.hrtime.bigint() - startNs) / 1000000n);
      if (code !== 0) {
        reject(new Error(`CPU slice worker failed (code=${code}): ${err}`));
        return;
      }
      try {
        const parsed = JSON.parse(out);
        resolve({
          pid,
          actualMs: wallMs,
          checksum: Number(parsed.checksum || 0),
        });
      } catch {
        resolve({ pid, actualMs: wallMs, checksum: 0 });
      }
    });
  });
}

export class SchedulingService {
  public static async simulate(input: SimulateScheduleInput): Promise<Record<string, unknown>> {
    const bridge = EngineBridge.getInstance();
    const workloadId = `w-sched-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const schedId = `sched-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = Date.now();

    let result: ScheduleSimulationResult;
    let engineSource = 'TS_SCHEDULER_CORE';

    if (bridge.isEngineBinaryAvailable()) {
      const nativeRes = await bridge.executeNativeCommand(
        {
          req_id: `req-${workloadId}`,
          action: 'SCHEDULE_SIMULATE',
          workload_id: workloadId,
          params: {
            algorithm: input.algorithm,
            timeQuantum: input.timeQuantum,
            processes: input.processes,
          },
        },
        () => {}
      );
      result = nativeRes as unknown as ScheduleSimulationResult;
      engineSource = 'CPP_NATIVE_SCHEDULER';
    } else {
      result = SchedulerEngine.simulate(input.algorithm, input.processes, input.timeQuantum);
    }

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Schedule Sim (${input.algorithm})`,
      type: 'CPU_SCHEDULING_SIM',
      status: 'COMPLETED',
      config: { ...input, engineSource },
    });
    ProcessRepository.createExecutionRun(runId, workloadId);
    SchedulingRepository.insertSchedulingResult({
      id: schedId,
      runId,
      algorithm: result.algorithm,
      timeQuantum: result.timeQuantum,
      metrics: result.metrics as unknown as Record<string, unknown>,
      gantt: result.gantt,
    });
    ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - startedAt, 'SIMULATED_ALGORITHM');
    ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

    return {
      workloadId,
      runId,
      scheduleId: schedId,
      engineSource,
      ...result,
    };
  }

  public static async compare(input: CompareScheduleInput): Promise<Record<string, unknown>> {
    const workloadId = `w-cmp-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = Date.now();

    const comparison = SchedulerEngine.compareAll(input.processes, input.timeQuantum);

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Schedule Compare (q=${input.timeQuantum})`,
      type: 'CPU_SCHEDULING_COMPARE',
      status: 'COMPLETED',
      config: input,
    });
    ProcessRepository.createExecutionRun(runId, workloadId);

    for (const item of comparison.comparisons) {
      SchedulingRepository.insertSchedulingResult({
        id: `sched-${crypto.randomUUID().slice(0, 8)}`,
        runId,
        algorithm: item.algorithm,
        timeQuantum: item.timeQuantum,
        metrics: item.metrics as unknown as Record<string, unknown>,
        gantt: item.gantt,
      });
    }

    ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - startedAt, 'COMPARISON_COMPLETED');
    ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

    return {
      workloadId,
      runId,
      isSimulated: true,
      label: 'SIMULATED_ALGORITHM',
      ...comparison,
    };
  }

  public static async dispatch(input: DispatchScheduleInput): Promise<Record<string, unknown>> {
    const simulation = SchedulerEngine.simulate(input.algorithm, input.processes, input.timeQuantum);
    const totalBurst = input.processes.reduce((acc, p) => acc + p.burstTime, 0);
    const estimatedTotalMs = totalBurst * input.burstScaleMs;

    if (estimatedTotalMs > 18000) {
      throw new Error(
        `Estimated dispatch duration (${estimatedTotalMs}ms) exceeds 18000ms safety ceiling. Reduce burst times or burstScaleMs.`
      );
    }

    const workloadId = `w-disp-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const schedId = `sched-${crypto.randomUUID().slice(0, 8)}`;
    const bridge = EngineBridge.getInstance();
    const executionMode = bridge.isEngineBinaryAvailable() ? 'REAL_LINUX_ENGINE' : 'HOST_OS_PROCESS';

    let cancelled = false;
    bridge.registerActiveJob(workloadId, async () => {
      cancelled = true;
    });

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `CPU Dispatch (${input.algorithm}, scale=${input.burstScaleMs}ms)`,
      type: 'CPU_DISPATCH',
      status: 'RUNNING',
      config: { ...input, executionMode },
    });
    ProcessRepository.createExecutionRun(runId, workloadId);

    emitSocketEvent('scheduling:dispatch_started', {
      workloadId,
      algorithm: input.algorithm,
      burstScaleMs: input.burstScaleMs,
      totalSlices: simulation.gantt.length,
      timestamp: new Date().toISOString(),
    });

    const dispatchStartMs = Date.now();
    const slices: DispatchedSliceReport[] = [];
    const perProcessActualMs = new Map<string, number>();
    const perProcessTheoreticalMs = new Map<string, number>();

    for (const p of input.processes) {
      perProcessTheoreticalMs.set(p.id, p.burstTime * input.burstScaleMs);
      perProcessActualMs.set(p.id, 0);
    }

    try {
      for (let idx = 0; idx < simulation.gantt.length; idx++) {
        if (cancelled) break;
        const seg = simulation.gantt[idx];
        const theoreticalMs = seg.duration * input.burstScaleMs;

        emitSocketEvent('scheduling:slice_started', {
          workloadId,
          sliceIndex: idx,
          processId: seg.processId,
          isIdle: seg.isIdle,
          theoreticalDurationMs: theoreticalMs,
          timestamp: new Date().toISOString(),
        });

        if (seg.isIdle) {
          const idleStart = Date.now();
          await new Promise((r) => setTimeout(r, theoreticalMs));
          const actualIdleMs = Date.now() - idleStart;
          slices.push({
            sliceIndex: idx,
            processId: 'IDLE',
            processName: 'IDLE',
            isIdle: true,
            osPid: null,
            logicalStart: seg.start,
            logicalEnd: seg.end,
            theoreticalDurationMs: theoreticalMs,
            actualWallTimeMs: actualIdleMs,
            varianceMs: actualIdleMs - theoreticalMs,
          });
          emitSocketEvent('scheduling:slice_completed', {
            workloadId,
            sliceIndex: idx,
            processId: 'IDLE',
            actualWallTimeMs: actualIdleMs,
            timestamp: new Date().toISOString(),
          });
          continue;
        }

        const worker = await runCpuSliceWorker(theoreticalMs);
        if (worker.pid > 0) {
          ProcessRepository.upsertProcess({
            id: `proc-${workloadId}-${worker.pid}-${idx}`,
            workloadId,
            pid: worker.pid,
            ppid: process.pid,
            state: 'TERMINATED',
            command: `SCHED_DISPATCH_${input.algorithm} [${seg.processId}]`,
            executionMode,
            durationMs: worker.actualMs,
            details: {
              logicalStart: seg.start,
              logicalEnd: seg.end,
              theoreticalMs,
              checksum: worker.checksum,
            },
          });
        }

        perProcessActualMs.set(
          seg.processId,
          (perProcessActualMs.get(seg.processId) ?? 0) + worker.actualMs
        );

        const sliceReport: DispatchedSliceReport = {
          sliceIndex: idx,
          processId: seg.processId,
          processName: seg.processName,
          isIdle: false,
          osPid: worker.pid > 0 ? worker.pid : null,
          logicalStart: seg.start,
          logicalEnd: seg.end,
          theoreticalDurationMs: theoreticalMs,
          actualWallTimeMs: worker.actualMs,
          varianceMs: worker.actualMs - theoreticalMs,
        };
        slices.push(sliceReport);

        emitSocketEvent('scheduling:slice_completed', {
          workloadId,
          ...sliceReport,
          timestamp: new Date().toISOString(),
        });
      }

      bridge.unregisterActiveJob(workloadId);
      const totalActualMs = Date.now() - dispatchStartMs;
      const totalTheoreticalMs = simulation.metrics.totalTime * input.burstScaleMs;

      const processComparison = simulation.processes.map((p) => {
        const theoreticalMs = perProcessTheoreticalMs.get(p.id) ?? p.burstTime * input.burstScaleMs;
        const actualMs = perProcessActualMs.get(p.id) ?? 0;
        return {
          id: p.id,
          name: p.name,
          burstUnits: p.burstTime,
          theoreticalBurstMs: theoreticalMs,
          actualExecutionMs: actualMs,
          overheadMs: actualMs - theoreticalMs,
        };
      });

      const finalStatus = cancelled ? 'CANCELLED' : 'COMPLETED';
      SchedulingRepository.insertSchedulingResult({
        id: schedId,
        runId,
        algorithm: simulation.algorithm,
        timeQuantum: simulation.timeQuantum,
        metrics: {
          ...simulation.metrics,
          dispatchTotalTheoreticalMs: totalTheoreticalMs,
          dispatchTotalActualMs: totalActualMs,
        },
        gantt: simulation.gantt,
      });
      ProcessRepository.completeExecutionRun(runId, finalStatus, totalActualMs, finalStatus);
      ProcessRepository.updateWorkloadStatus(workloadId, finalStatus);

      emitSocketEvent('scheduling:dispatch_completed', {
        workloadId,
        status: finalStatus,
        totalTheoreticalMs,
        totalActualMs,
        timestamp: new Date().toISOString(),
      });

      emitSystemNotification({
        category: finalStatus === 'COMPLETED' ? 'WORKLOAD_COMPLETED' : 'WORKLOAD_FAILED',
        severity: finalStatus === 'COMPLETED' ? 'success' : 'warning',
        title: `CPU Dispatch ${finalStatus}`,
        message: `${simulation.algorithm} finished ${slices.length} scheduled slice(s) in ${totalActualMs}ms.`,
        workloadId,
      });

      return {
        workloadId,
        runId,
        scheduleId: schedId,
        executionMode,
        label: 'REAL_USER_SPACE_DISPATCH',
        algorithm: simulation.algorithm,
        timeQuantum: simulation.timeQuantum,
        burstScaleMs: input.burstScaleMs,
        totalTheoreticalMs,
        totalActualMs,
        totalOverheadMs: totalActualMs - totalTheoreticalMs,
        simulation,
        slices,
        processComparison,
      };
    } catch (error: any) {
      bridge.unregisterActiveJob(workloadId);
      ProcessRepository.completeExecutionRun(runId, 'FAILED', Date.now() - dispatchStartMs, error?.message);
      ProcessRepository.updateWorkloadStatus(workloadId, 'FAILED', error?.message);
      throw error;
    }
  }
}

