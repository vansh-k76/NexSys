import crypto from 'crypto';
import { spawn, ChildProcess, execFile } from 'child_process';
import { EngineBridge } from './engine_bridge.js';
import { ProcessRepository } from '../repositories/process.repository.js';
import { emitSocketEvent, emitSystemNotification } from './socket_hub.js';
import { ForkExecInput, IpcPipeInput, ZombieOrphanInput } from '../validators/process.validator.js';

export interface HostProcessInfo {
  pid: number;
  ppid?: number;
  name: string;
  memory: string;
  memoryKb?: number;
  cpuPercent?: number;
  session?: string;
  state: string;
  isSystem: boolean;
}

function computeLocalTransform(payload: string, transform: string): string {
  if (transform === 'UPPERCASE_CHECKSUM') {
    let checksum = 0;
    for (let i = 0; i < payload.length; i++) {
      checksum = (checksum * 31 + payload.charCodeAt(i)) % 1000000007;
    }
    return `${payload.toUpperCase()} [CRC31=${checksum}]`;
  }
  if (transform === 'REVERSE_HASH') {
    const rev = payload.split('').reverse().join('');
    let fnv = 2166136261;
    for (let i = 0; i < payload.length; i++) {
      fnv ^= payload.charCodeAt(i);
      fnv = Math.imul(fnv, 16777619) >>> 0;
    }
    return `${rev} [FNV1a=${fnv}]`;
  }
  if (transform === 'SUM_SQUARES') {
    let sum = 0;
    let digits = 0;
    for (let i = 0; i < payload.length; i++) {
      const code = payload.charCodeAt(i);
      sum += code * code;
      if (code >= 48 && code <= 57) digits++;
    }
    return `BYTE_SQUARES_SUM=${sum} LEN=${payload.length} DIGITS=${digits}`;
  }
  return payload;
}

function buildSafeWorkerScript(program: string, durationMs: number, index: number): string {
  switch (program) {
    case 'SLEEP_WORKER':
      return `setTimeout(() => { console.log("Worker #${index + 1} slept ${durationMs}ms"); process.exit(0); }, ${durationMs});`;
    case 'COMPUTE_PRIME':
      return `
        const limit = 120000;
        let count = 0;
        for (let n = 2; n <= limit; n++) {
          let prime = true;
          for (let d = 2; d * d <= n; d++) {
            if (n % d === 0) { prime = false; break; }
          }
          if (prime) count++;
        }
        console.log("Computed " + count + " primes up to " + limit);
      `;
    case 'ECHO_ENV':
      return `console.log("NexSys worker #${index + 1} PID=" + process.pid + " PPID=" + process.ppid);`;
    case 'UNAME_INFO':
      return `const os = require("os"); console.log(os.type() + " " + os.release() + " " + os.arch());`;
    case 'DATE_STAMP':
      return `console.log(new Date().toUTCString());`;
    default:
      return `process.exit(0);`;
  }
}

export class ProcessService {
  private static handleNativeEvent(
    workloadId: string,
    eventName: string,
    data: Record<string, unknown>,
    executionMode: string
  ): void {
    const pid = typeof data.pid === 'number' ? data.pid : -1;
    const ppid = typeof data.ppid === 'number' ? data.ppid : process.pid;

    if (eventName === 'PROCESS_SPAWNED' && pid > 0) {
      const procId = `proc-${workloadId}-${pid}`;
      ProcessRepository.upsertProcess({
        id: procId,
        workloadId,
        pid,
        ppid,
        state: String(data.state || 'RUNNING'),
        command: String(data.command || 'worker'),
        executionMode,
        details: { procStatChar: data.proc_stat_char || null },
      });
      emitSocketEvent('process:spawned', { workloadId, pid, ppid, ...data });
    } else if (eventName === 'PROCESS_STATE' && pid > 0) {
      ProcessRepository.updateProcessState(workloadId, pid, String(data.state || 'RUNNING'), {
        cpuTimeMs: typeof data.cpu_time_ms === 'number' ? data.cpu_time_ms : undefined,
        memoryRssKb: typeof data.memory_rss_kb === 'number' ? data.memory_rss_kb : undefined,
        details: { procStatChar: data.proc_stat_char },
      });
      emitSocketEvent('process:state', { workloadId, pid, ...data });
    } else if (eventName === 'PROCESS_ZOMBIE_DETECTED' && pid > 0) {
      ProcessRepository.updateProcessState(workloadId, pid, 'ZOMBIE', {
        details: { procStatChar: data.proc_stat_char || 'Z', holdMs: data.hold_ms },
      });
      emitSocketEvent('process:state', { workloadId, pid, state: 'ZOMBIE', ...data });
    } else if (eventName === 'PROCESS_ORPHAN_ADOPTED' && pid > 0) {
      const adoptedPpid = typeof data.adopted_ppid === 'number' ? data.adopted_ppid : 1;
      ProcessRepository.updateProcessState(workloadId, pid, 'ORPHANED', {
        ppid: adoptedPpid,
        details: {
          originalPpid: data.original_ppid,
          adoptedPpid,
          procStatChar: data.proc_stat_char,
        },
      });
      emitSocketEvent('process:state', { workloadId, pid, state: 'ORPHANED', ...data });
    } else if (eventName === 'PROCESS_TERMINATED' && pid > 0) {
      ProcessRepository.updateProcessState(workloadId, pid, 'TERMINATED', {
        ppid,
        exitCode: typeof data.exit_code === 'number' ? data.exit_code : 0,
        cpuTimeMs: typeof data.cpu_time_ms === 'number' ? data.cpu_time_ms : undefined,
        memoryRssKb: typeof data.memory_rss_kb === 'number' ? data.memory_rss_kb : undefined,
        durationMs: typeof data.duration_ms === 'number' ? data.duration_ms : 0,
        terminated: true,
        details: data.output ? { output: data.output } : undefined,
      });
      emitSocketEvent('process:terminated', { workloadId, pid, ...data });
    } else if (eventName === 'IPC_PIPE_WRITTEN' || eventName === 'IPC_PIPE_READ') {
      emitSocketEvent('process:ipc', { workloadId, event: eventName, ...data });
    }

    const logMsg = `[${eventName}] pid=${pid} ${JSON.stringify(data)}`;
    ProcessRepository.appendLog(workloadId, 'INFO', 'ENGINE', logMsg);
    emitSocketEvent('process:log', {
      workloadId,
      event: eventName,
      timestamp: new Date().toISOString(),
      data,
    });
  }

  public static async launchForkExec(input: ForkExecInput): Promise<Record<string, unknown>> {
    const bridge = EngineBridge.getInstance();
    const workloadId = `w-proc-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = Date.now();
    const useNative = bridge.isEngineBinaryAvailable();
    const executionMode = useNative ? 'REAL_LINUX_ENGINE' : 'HOST_OS_PROCESS';

    ProcessRepository.createWorkload({
      id: workloadId,
      name: input.label || `Fork-Exec (${input.program} x${input.count})`,
      type: 'FORK_EXEC',
      status: 'RUNNING',
      config: { ...input, executionMode },
    });
    ProcessRepository.createExecutionRun(runId, workloadId);
    emitSocketEvent('workload:status', {
      workloadId,
      type: 'FORK_EXEC',
      status: 'RUNNING',
      executionMode,
      timestamp: new Date().toISOString(),
    });

    try {
      if (useNative) {
        const result = await bridge.executeNativeCommand(
          {
            req_id: `req-${workloadId}`,
            action: 'FORK_EXEC',
            workload_id: workloadId,
            params: {
              program: input.program,
              count: input.count,
              duration_ms: input.durationMs,
            },
          },
          (eventName, payload) => this.handleNativeEvent(workloadId, eventName, payload, executionMode)
        );
        const totalMs = Date.now() - startedAt;
        ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');
        ProcessRepository.completeExecutionRun(runId, 'COMPLETED', totalMs, 'ALL_CHILDREN_REAPED');
        emitSocketEvent('workload:status', {
          workloadId,
          type: 'FORK_EXEC',
          status: 'COMPLETED',
          executionMode,
          timestamp: new Date().toISOString(),
        });
        return { ...result, workloadId, runId, executionMode };
      }

      // Cross-platform real OS child process spawning via Node child_process (zero shell)
      const spawnedChildren: ChildProcess[] = [];
      let cancelled = false;

      bridge.registerActiveJob(workloadId, async () => {
        cancelled = true;
        for (const child of spawnedChildren) {
          if (!child.killed && child.exitCode === null) {
            try {
              child.kill('SIGTERM');
            } catch {
              // ignore
            }
          }
        }
        await new Promise((r) => setTimeout(r, 350));
        for (const child of spawnedChildren) {
          if (child.exitCode === null) {
            try {
              child.kill('SIGKILL');
            } catch {
              // ignore
            }
          }
        }
      });

      const promises = Array.from({ length: input.count }, (_, idx) => {
        return new Promise<Record<string, unknown>>((resolve) => {
          const script = buildSafeWorkerScript(input.program, input.durationMs, idx);
          const childStartNs = process.hrtime.bigint();
          const child = spawn(process.execPath, ['-e', script], {
            stdio: ['ignore', 'pipe', 'pipe'],
            shell: false,
          });
          spawnedChildren.push(child);

          const pid = child.pid ?? -1;
          const ppid = process.pid;
          const commandLabel = `${input.program} [os-worker-${idx + 1}]`;
          const procId = `proc-${workloadId}-${pid}-${idx}`;

          let stdout = '';
          child.stdout?.on('data', (d: Buffer) => {
            stdout += d.toString('utf8');
          });

          if (pid > 0) {
            ProcessRepository.upsertProcess({
              id: procId,
              workloadId,
              pid,
              ppid,
              state: 'RUNNING',
              command: commandLabel,
              executionMode,
              details: { hostPlatform: process.platform },
            });
            const evt = {
              workloadId,
              pid,
              ppid,
              command: commandLabel,
              state: 'RUNNING',
              executionMode,
              timestamp: new Date().toISOString(),
            };
            emitSocketEvent('process:spawned', evt);
            emitSocketEvent('process:log', { event: 'PROCESS_SPAWNED', ...evt });
            ProcessRepository.appendLog(workloadId, 'INFO', 'SUPERVISOR', `Spawned OS process PID=${pid} PPID=${ppid} (${commandLabel})`);
          }

          child.on('exit', (code, signal) => {
            const elapsedMs = Number((process.hrtime.bigint() - childStartNs) / 1000000n);
            const finalState = cancelled || signal === 'SIGTERM' || signal === 'SIGKILL' ? 'CANCELLED' : 'TERMINATED';
            const exitCode = code ?? (signal ? 143 : 0);

            if (pid > 0) {
              ProcessRepository.updateProcessState(workloadId, pid, finalState, {
                exitCode,
                durationMs: elapsedMs,
                terminated: true,
                details: { output: stdout.trim(), signal: signal || null },
              });
            }

            const termEvt = {
              workloadId,
              pid,
              ppid,
              state: finalState,
              exitCode,
              durationMs: elapsedMs,
              output: stdout.trim(),
              executionMode,
              timestamp: new Date().toISOString(),
            };
            emitSocketEvent('process:terminated', termEvt);
            emitSocketEvent('process:log', { event: 'PROCESS_TERMINATED', ...termEvt });
            ProcessRepository.appendLog(
              workloadId,
              finalState === 'CANCELLED' ? 'WARN' : 'INFO',
              'SUPERVISOR',
              `Process PID=${pid} ${finalState} (exit=${exitCode}, ${elapsedMs}ms)`
            );

            resolve({
              pid,
              ppid,
              command: commandLabel,
              state: finalState,
              exit_code: exitCode,
              duration_ms: elapsedMs,
              output: stdout.trim(),
            });
          });
        });
      });

      const processes = await Promise.all(promises);
      bridge.unregisterActiveJob(workloadId);

      const totalDurationMs = Date.now() - startedAt;
      const finalWorkloadStatus = cancelled ? 'CANCELLED' : 'COMPLETED';
      ProcessRepository.updateWorkloadStatus(workloadId, finalWorkloadStatus);
      ProcessRepository.completeExecutionRun(
        runId,
        finalWorkloadStatus,
        totalDurationMs,
        cancelled ? 'CANCELLED_BY_USER' : 'ALL_CHILDREN_EXITED'
      );
      emitSocketEvent('workload:status', {
        workloadId,
        type: 'FORK_EXEC',
        status: finalWorkloadStatus,
        executionMode,
        timestamp: new Date().toISOString(),
      });
      emitSystemNotification({
        category: finalWorkloadStatus === 'COMPLETED' ? 'WORKLOAD_COMPLETED' : 'WORKLOAD_FAILED',
        severity: finalWorkloadStatus === 'COMPLETED' ? 'success' : 'warning',
        title: `Process Workload ${finalWorkloadStatus}`,
        message: `${input.program} (${processes.length} child process(es)) finished in ${totalDurationMs}ms.`,
        workloadId,
      });

      return {
        workloadId,
        runId,
        executionMode,
        program: input.program,
        parentPid: process.pid,
        totalDurationMs,
        cancelled,
        processes,
      };
    } catch (error: any) {
      bridge.unregisterActiveJob(workloadId);
      const isCancel = error?.message === 'WORKLOAD_CANCELLED';
      const status = isCancel ? 'CANCELLED' : 'FAILED';
      ProcessRepository.updateWorkloadStatus(workloadId, status, isCancel ? 'Cancelled by operator' : error?.message);
      ProcessRepository.completeExecutionRun(runId, status, Date.now() - startedAt, error?.message);
      emitSocketEvent('workload:status', {
        workloadId,
        type: 'FORK_EXEC',
        status,
        executionMode,
        timestamp: new Date().toISOString(),
      });
      throw error;
    }
  }

  public static async runIpcPipeDemo(input: IpcPipeInput): Promise<Record<string, unknown>> {
    const bridge = EngineBridge.getInstance();
    const workloadId = `w-ipc-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = Date.now();
    const useNative = bridge.isEngineBinaryAvailable();
    const executionMode = useNative ? 'REAL_LINUX_ENGINE' : 'HOST_OS_PIPE';

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `IPC Pipe (${input.transform})`,
      type: 'IPC_PIPE',
      status: 'RUNNING',
      config: { ...input, executionMode },
    });
    ProcessRepository.createExecutionRun(runId, workloadId);

    try {
      if (useNative) {
        const result = await bridge.executeNativeCommand(
          {
            req_id: `req-${workloadId}`,
            action: 'IPC_PIPE',
            workload_id: workloadId,
            params: { payload: input.payload, transform: input.transform },
          },
          (eventName, payload) => this.handleNativeEvent(workloadId, eventName, payload, executionMode)
        );
        const totalMs = Date.now() - startedAt;
        ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');
        ProcessRepository.completeExecutionRun(runId, 'COMPLETED', totalMs, 'PIPE_IPC_VERIFIED');
        return { ...result, workloadId, runId, executionMode };
      }

      // Host OS anonymous pipe IPC using Node child_process stdio pipes (zero shell)
      const workerCode = `
        const chunks = [];
        process.stdin.on('data', (c) => chunks.push(c));
        process.stdin.on('end', () => {
          const payload = Buffer.concat(chunks).toString('utf8');
          const t = process.argv[1];
          let out = payload;
          if (t === 'UPPERCASE_CHECKSUM') {
            let cs = 0;
            for (let i = 0; i < payload.length; i++) cs = (cs * 31 + payload.charCodeAt(i)) % 1000000007;
            out = payload.toUpperCase() + ' [CRC31=' + cs + ']';
          } else if (t === 'REVERSE_HASH') {
            let fnv = 2166136261;
            for (let i = 0; i < payload.length; i++) {
              fnv ^= payload.charCodeAt(i);
              fnv = Math.imul(fnv, 16777619) >>> 0;
            }
            out = payload.split('').reverse().join('') + ' [FNV1a=' + fnv + ']';
          } else if (t === 'SUM_SQUARES') {
            let sum = 0, digits = 0;
            for (let i = 0; i < payload.length; i++) {
              const code = payload.charCodeAt(i);
              sum += code * code;
              if (code >= 48 && code <= 57) digits++;
            }
            out = 'BYTE_SQUARES_SUM=' + sum + ' LEN=' + payload.length + ' DIGITS=' + digits;
          }
          process.stdout.write(out);
        });
      `;

      const startNs = process.hrtime.bigint();
      const child = spawn(process.execPath, ['-e', workerCode, input.transform], {
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: false,
      });
      const childPid = child.pid ?? -1;
      const parentPid = process.pid;

      if (childPid > 0) {
        ProcessRepository.upsertProcess({
          id: `proc-${workloadId}-${childPid}`,
          workloadId,
          pid: childPid,
          ppid: parentPid,
          state: 'RUNNING',
          command: `IPC_PIPE_WORKER (${input.transform})`,
          executionMode,
        });
        emitSocketEvent('process:spawned', {
          workloadId,
          pid: childPid,
          ppid: parentPid,
          command: `IPC_PIPE_WORKER (${input.transform})`,
          state: 'RUNNING',
          executionMode,
          timestamp: new Date().toISOString(),
        });
      }

      const bytesWritten = Buffer.byteLength(input.payload, 'utf8');
      child.stdin.write(input.payload);
      child.stdin.end();
      emitSocketEvent('process:ipc', {
        workloadId,
        event: 'IPC_PIPE_WRITTEN',
        fromPid: parentPid,
        toPid: childPid,
        bytesWritten,
        timestamp: new Date().toISOString(),
      });

      const outputPayload = await new Promise<string>((resolve, reject) => {
        const outChunks: Buffer[] = [];
        let errText = '';
        child.stdout.on('data', (c: Buffer) => outChunks.push(c));
        child.stderr.on('data', (c: Buffer) => {
          errText += c.toString('utf8');
        });
        child.on('error', reject);
        child.on('exit', (code) => {
          if (code !== 0) {
            reject(new Error(`Pipe worker exited with code ${code}: ${errText}`));
            return;
          }
          resolve(Buffer.concat(outChunks).toString('utf8'));
        });
      });

      const elapsedUs = Number((process.hrtime.bigint() - startNs) / 1000n);
      const elapsedMs = Math.max(1, Math.round(elapsedUs / 1000));
      const expected = computeLocalTransform(input.payload, input.transform);
      const integrityVerified = outputPayload === expected;
      const bytesRead = Buffer.byteLength(outputPayload, 'utf8');

      if (childPid > 0) {
        ProcessRepository.updateProcessState(workloadId, childPid, 'TERMINATED', {
          exitCode: 0,
          durationMs: elapsedMs,
          terminated: true,
          details: { bytesWritten, bytesRead, integrityVerified },
        });
      }

      emitSocketEvent('process:ipc', {
        workloadId,
        event: 'IPC_PIPE_READ',
        fromPid: childPid,
        toPid: parentPid,
        bytesRead,
        integrityVerified,
        timestamp: new Date().toISOString(),
      });
      emitSocketEvent('process:terminated', {
        workloadId,
        pid: childPid,
        ppid: parentPid,
        state: 'TERMINATED',
        exitCode: 0,
        durationMs: elapsedMs,
        executionMode,
        timestamp: new Date().toISOString(),
      });
      ProcessRepository.appendLog(
        workloadId,
        'INFO',
        'SUPERVISOR',
        `Pipe IPC completed: ${bytesWritten}B -> PID ${childPid} -> ${bytesRead}B (verified=${integrityVerified})`
      );

      ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');
      ProcessRepository.completeExecutionRun(runId, 'COMPLETED', elapsedMs, 'PIPE_IPC_VERIFIED');

      return {
        workloadId,
        runId,
        executionMode,
        parentPid,
        childPid,
        transform: input.transform,
        inputPayload: input.payload,
        outputPayload,
        bytesWritten,
        bytesRead,
        integrityVerified,
        durationUs: elapsedUs,
        durationMs: elapsedMs,
        exitCode: 0,
      };
    } catch (error: any) {
      ProcessRepository.updateWorkloadStatus(workloadId, 'FAILED', error?.message);
      ProcessRepository.completeExecutionRun(runId, 'FAILED', Date.now() - startedAt, error?.message);
      throw error;
    }
  }

  public static async runZombieOrphanDemo(input: ZombieOrphanInput): Promise<Record<string, unknown>> {
    const bridge = EngineBridge.getInstance();
    const workloadId = `w-life-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = Date.now();
    const useNative = bridge.isEngineBinaryAvailable();
    const executionMode = useNative ? 'REAL_LINUX_ENGINE' : 'SUPERVISOR_SIMULATION';

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Lifecycle Demo (${input.mode})`,
      type: 'ZOMBIE_ORPHAN',
      status: 'RUNNING',
      config: { ...input, executionMode },
    });
    ProcessRepository.createExecutionRun(runId, workloadId);

    try {
      if (useNative) {
        const result = await bridge.executeNativeCommand(
          {
            req_id: `req-${workloadId}`,
            action: 'ZOMBIE_ORPHAN',
            workload_id: workloadId,
            params: { mode: input.mode, hold_ms: input.holdMs },
          },
          (eventName, payload) => this.handleNativeEvent(workloadId, eventName, payload, executionMode)
        );
        const totalMs = Date.now() - startedAt;
        ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');
        ProcessRepository.completeExecutionRun(runId, 'COMPLETED', totalMs, 'LIFECYCLE_REAPED_CLEANLY');
        return { ...result, workloadId, runId, executionMode, isSimulated: false };
      }

      // Supervisor lifecycle model on non-Linux hosts (explicitly labeled SUPERVISOR_SIMULATION)
      let cancelled = false;
      const timers: NodeJS.Timeout[] = [];
      bridge.registerActiveJob(workloadId, async () => {
        cancelled = true;
        for (const t of timers) clearTimeout(t);
      });

      const waitInterruptible = (ms: number) =>
        new Promise<void>((resolve) => {
          const t = setTimeout(resolve, ms);
          timers.push(t);
        });

      const result: Record<string, unknown> = {
        workloadId,
        runId,
        executionMode,
        isSimulated: true,
        simulationReason:
          'POSIX Zombie (Z) state, /proc/[pid]/stat, and init/subreaper adoption require a Linux kernel (WSL2). Demonstrating deterministic lifecycle transitions in Supervisor Simulation mode.',
        mode: input.mode,
        parentPid: process.pid,
      };

      if ((input.mode === 'ZOMBIE' || input.mode === 'BOTH') && !cancelled) {
        const simZombiePid = 70000 + Math.floor(Math.random() * 9000);
        ProcessRepository.upsertProcess({
          id: `proc-${workloadId}-z-${simZombiePid}`,
          workloadId,
          pid: simZombiePid,
          ppid: process.pid,
          state: 'ZOMBIE',
          command: 'ZOMBIE_DEMO_CHILD [simulated]',
          executionMode,
          details: { simulated: true, procStatChar: 'Z' },
        });

        emitSocketEvent('process:spawned', {
          workloadId,
          pid: simZombiePid,
          ppid: process.pid,
          command: 'ZOMBIE_DEMO_CHILD [simulated]',
          state: 'ZOMBIE',
          executionMode,
          timestamp: new Date().toISOString(),
        });
        emitSocketEvent('process:log', {
          workloadId,
          event: 'PROCESS_ZOMBIE_DETECTED',
          pid: simZombiePid,
          message: `Child ${simZombiePid} exited (42) while parent held waitpid() for ${input.holdMs}ms -> state Z (ZOMBIE)`,
          timestamp: new Date().toISOString(),
        });
        ProcessRepository.appendLog(
          workloadId,
          'INFO',
          'SUPERVISOR',
          `[SIMULATED] Child ${simZombiePid} entered Z (ZOMBIE) state for ${input.holdMs}ms`
        );

        await waitInterruptible(input.holdMs);

        if (!cancelled) {
          ProcessRepository.updateProcessState(workloadId, simZombiePid, 'TERMINATED', {
            exitCode: 42,
            durationMs: input.holdMs,
            terminated: true,
            details: { reapedCleanly: true },
          });
          emitSocketEvent('process:terminated', {
            workloadId,
            pid: simZombiePid,
            ppid: process.pid,
            state: 'TERMINATED',
            reaped: true,
            exitCode: 42,
            durationMs: input.holdMs,
            executionMode,
            timestamp: new Date().toISOString(),
          });
          ProcessRepository.appendLog(
            workloadId,
            'INFO',
            'SUPERVISOR',
            `[SIMULATED] Parent invoked waitpid(${simZombiePid}) -> zombie reaped cleanly`
          );

          result.zombie = {
            pid: simZombiePid,
            ppid: process.pid,
            observedProcState: 'Z',
            observedStateName: 'ZOMBIE',
            reapedCleanly: true,
            exitCode: 42,
            holdMs: input.holdMs,
          };
        }
      }

      if ((input.mode === 'ORPHAN' || input.mode === 'BOTH') && !cancelled) {
        const simMidPid = 80000 + Math.floor(Math.random() * 4000);
        const simOrphanPid = simMidPid + 1;

        ProcessRepository.upsertProcess({
          id: `proc-${workloadId}-o-${simOrphanPid}`,
          workloadId,
          pid: simOrphanPid,
          ppid: simMidPid,
          state: 'ORPHANED',
          command: 'ORPHAN_DEMO_GRANDCHILD [simulated]',
          executionMode,
          details: { simulated: true, originalPpid: simMidPid, adoptedPpid: 1 },
        });

        emitSocketEvent('process:spawned', {
          workloadId,
          pid: simOrphanPid,
          ppid: simMidPid,
          command: 'ORPHAN_DEMO_GRANDCHILD [simulated]',
          state: 'ORPHANED',
          executionMode,
          timestamp: new Date().toISOString(),
        });

        await waitInterruptible(250);

        if (!cancelled) {
          ProcessRepository.updateProcessState(workloadId, simOrphanPid, 'ORPHANED', {
            ppid: 1,
            details: { originalPpid: simMidPid, adoptedPpid: 1 },
          });
          emitSocketEvent('process:state', {
            workloadId,
            pid: simOrphanPid,
            ppid: 1,
            originalPpid: simMidPid,
            adoptedPpid: 1,
            state: 'ORPHANED',
            executionMode,
            timestamp: new Date().toISOString(),
          });
          emitSocketEvent('process:log', {
            workloadId,
            event: 'PROCESS_ORPHAN_ADOPTED',
            pid: simOrphanPid,
            message: `Intermediate parent ${simMidPid} exited -> grandchild ${simOrphanPid} adopted by PID 1 (init)`,
            timestamp: new Date().toISOString(),
          });
        }

        await waitInterruptible(input.holdMs);

        if (!cancelled) {
          ProcessRepository.updateProcessState(workloadId, simOrphanPid, 'TERMINATED', {
            ppid: 1,
            exitCode: 0,
            durationMs: input.holdMs + 250,
            terminated: true,
          });
          emitSocketEvent('process:terminated', {
            workloadId,
            pid: simOrphanPid,
            ppid: 1,
            state: 'TERMINATED',
            exitCode: 0,
            durationMs: input.holdMs + 250,
            executionMode,
            timestamp: new Date().toISOString(),
          });
          ProcessRepository.appendLog(
            workloadId,
            'INFO',
            'SUPERVISOR',
            `[SIMULATED] Adopted orphan ${simOrphanPid} completed bounded execution and exited cleanly`
          );

          result.orphan = {
            pid: simOrphanPid,
            originalPpid: simMidPid,
            adoptedPpid: 1,
            observedProcState: 'S',
            selfTerminated: true,
            holdMs: input.holdMs,
          };
        }
      }

      bridge.unregisterActiveJob(workloadId);
      const totalMs = Date.now() - startedAt;
      const finalStatus = cancelled ? 'CANCELLED' : 'COMPLETED';
      ProcessRepository.updateWorkloadStatus(workloadId, finalStatus);
      ProcessRepository.completeExecutionRun(runId, finalStatus, totalMs, finalStatus);
      emitSocketEvent('workload:status', {
        workloadId,
        type: 'ZOMBIE_ORPHAN',
        status: finalStatus,
        executionMode,
        timestamp: new Date().toISOString(),
      });

      return result;
    } catch (error: any) {
      bridge.unregisterActiveJob(workloadId);
      ProcessRepository.updateWorkloadStatus(workloadId, 'FAILED', error?.message);
      ProcessRepository.completeExecutionRun(runId, 'FAILED', Date.now() - startedAt, error?.message);
      throw error;
    }
  }

  public static async getHostProcesses(): Promise<{ platform: string; count: number; processes: HostProcessInfo[] }> {
    return new Promise((resolve) => {
      const isWin = process.platform === 'win32';
      if (isWin) {
        execFile('tasklist.exe', ['/fo', 'csv', '/nh'], { windowsHide: true }, (err, stdout) => {
          if (err || !stdout) {
            return resolve({ platform: process.platform, count: 0, processes: [] });
          }
          const lines = stdout.trim().split(/\r?\n/);
          const list: HostProcessInfo[] = [];
          for (const line of lines) {
            if (!line.trim()) continue;
            const parts = line.split('","').map((s) => s.replace(/^"|"$/g, '').trim());
            if (parts.length >= 5) {
              const name = parts[0];
              const pid = parseInt(parts[1], 10);
              const session = parts[2];
              const memStr = parts[4];
              const memKb = parseInt(memStr.replace(/[^0-9]/g, ''), 10) || 0;
              const formattedMem = memKb > 1024 ? `${(memKb / 1024).toFixed(1)} MB` : `${memKb} KB`;
              const isSystem = session.toLowerCase().includes('services') || pid <= 4;
              list.push({
                pid,
                name,
                session,
                memory: formattedMem,
                memoryKb: memKb,
                state: 'RUNNING',
                isSystem,
              });
            }
          }
          list.sort((a, b) => (b.memoryKb || 0) - (a.memoryKb || 0));
          return resolve({ platform: process.platform, count: list.length, processes: list });
        });
      } else {
        execFile('ps', ['-eo', 'pid,ppid,%cpu,%mem,stat,comm'], (err, stdout) => {
          if (err || !stdout) {
            return resolve({ platform: process.platform, count: 0, processes: [] });
          }
          const lines = stdout.trim().split(/\r?\n/).slice(1);
          const list: HostProcessInfo[] = [];
          for (const line of lines) {
            const parts = line.trim().split(/\s+/);
            if (parts.length >= 6) {
              const pid = parseInt(parts[0], 10);
              const ppid = parseInt(parts[1], 10);
              const cpuPercent = parseFloat(parts[2]) || 0;
              const memPercent = parseFloat(parts[3]) || 0;
              const state = parts[4];
              const name = parts.slice(5).join(' ');
              list.push({
                pid,
                ppid,
                name,
                memory: `${memPercent}%`,
                cpuPercent,
                state,
                isSystem: pid <= 2 || ppid <= 1,
              });
            }
          }
          list.sort((a, b) => (b.cpuPercent || 0) - (a.cpuPercent || 0));
          return resolve({ platform: process.platform, count: list.length, processes: list });
        });
      }
    });
  }

  public static async killHostProcess(pid: number): Promise<{ success: boolean; message: string }> {
    if (!Number.isInteger(pid) || pid <= 4) {
      return { success: false, message: 'Cannot terminate critical system process' };
    }
    return new Promise((resolve) => {
      if (process.platform === 'win32') {
        execFile('taskkill.exe', ['/PID', String(pid), '/F'], { windowsHide: true }, (err) => {
          if (err) {
            resolve({ success: false, message: err.message });
          } else {
            resolve({ success: true, message: `Terminated process PID=${pid}` });
          }
        });
      } else {
        try {
          process.kill(pid, 'SIGKILL');
          resolve({ success: true, message: `Terminated process PID=${pid}` });
        } catch (e: any) {
          resolve({ success: false, message: e.message });
        }
      }
    });
  }

  public static async cancelWorkload(workloadId: string): Promise<{ cancelled: boolean; workloadId: string }> {
    const bridge = EngineBridge.getInstance();
    const cancelled = await bridge.cancelWorkload(workloadId);
    if (cancelled) {
      ProcessRepository.updateWorkloadStatus(workloadId, 'CANCELLED', 'Terminated via SIGTERM/SIGKILL');
      ProcessRepository.appendLog(workloadId, 'WARN', 'SUPERVISOR', `Workload ${workloadId} cancelled via SIGTERM/SIGKILL`);
      emitSocketEvent('workload:status', {
        workloadId,
        status: 'CANCELLED',
        timestamp: new Date().toISOString(),
      });
    }
    return { cancelled, workloadId };
  }
}
