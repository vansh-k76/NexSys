import { spawn, ChildProcess } from 'child_process';
import fs from 'fs';
import { CONFIG } from '../config/index.js';

export interface EngineCommand {
  req_id: string;
  action: string;
  workload_id: string;
  params?: Record<string, unknown>;
}

export interface EngineMessage {
  msg_type: 'RES' | 'EVT' | 'ERR';
  req_id?: string;
  status?: string;
  data?: Record<string, unknown>;
  error?: string;
}

export type EngineMode = 'REAL_LINUX_ENGINE' | 'HOST_SUPERVISOR';

interface ActiveJobHandle {
  workloadId: string;
  cancelFn: () => Promise<void>;
}

export class EngineBridge {
  private static instance: EngineBridge;
  private activeJobs = new Map<string, ActiveJobHandle>();

  private constructor() {}

  public static getInstance(): EngineBridge {
    if (!EngineBridge.instance) {
      EngineBridge.instance = new EngineBridge();
    }
    return EngineBridge.instance;
  }

  public isEngineBinaryAvailable(): boolean {
    if (process.platform === 'win32') {
      return false;
    }
    return fs.existsSync(CONFIG.ENGINE_PATH);
  }

  public getExecutionMode(): EngineMode {
    return this.isEngineBinaryAvailable() ? 'REAL_LINUX_ENGINE' : 'HOST_SUPERVISOR';
  }

  public registerActiveJob(workloadId: string, cancelFn: () => Promise<void>): void {
    this.activeJobs.set(workloadId, { workloadId, cancelFn });
  }

  public unregisterActiveJob(workloadId: string): void {
    this.activeJobs.delete(workloadId);
  }

  public isWorkloadActive(workloadId: string): boolean {
    return this.activeJobs.has(workloadId);
  }

  public getActiveWorkloadIds(): string[] {
    return Array.from(this.activeJobs.keys());
  }

  /**
   * Gracefully cancels an active workload using SIGTERM followed by SIGKILL fallback.
   */
  public async cancelWorkload(workloadId: string): Promise<boolean> {
    const job = this.activeJobs.get(workloadId);
    if (!job) {
      return false;
    }
    await job.cancelFn();
    this.activeJobs.delete(workloadId);
    return true;
  }

  /**
   * Executes a command against the native C++17 POSIX execution engine via JSON stdio IPC.
   * Spawns under a dedicated process group (detached: true) for clean SIGTERM -> SIGKILL cancellation.
   */
  public executeNativeCommand(
    command: EngineCommand,
    onEvent: (eventName: string, payload: Record<string, unknown>) => void,
    timeoutMs: number = CONFIG.EXECUTION_TIMEOUT_MS
  ): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      if (!this.isEngineBinaryAvailable()) {
        reject(new Error('Native POSIX engine binary not available on this host'));
        return;
      }

      const isPosix = process.platform !== 'win32';
      const child: ChildProcess = spawn(CONFIG.ENGINE_PATH, [], {
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: isPosix,
      });

      let settled = false;
      let stdoutBuffer = '';
      let stderrBuffer = '';
      let killTimer: NodeJS.Timeout | null = null;

      const terminateProcessGroup = (signal: 'SIGTERM' | 'SIGKILL') => {
        if (!child.pid) return;
        try {
          if (isPosix) {
            process.kill(-child.pid, signal);
          } else {
            child.kill(signal);
          }
        } catch {
          // Process already exited
        }
      };

      const cancelExecution = async () => {
        if (settled) return;
        terminateProcessGroup('SIGTERM');
        await new Promise<void>((res) => {
          const fallback = setTimeout(() => {
            terminateProcessGroup('SIGKILL');
            res();
          }, 1500);
          child.once('exit', () => {
            clearTimeout(fallback);
            res();
          });
        });
        if (!settled) {
          settled = true;
          reject(new Error('WORKLOAD_CANCELLED'));
        }
      };

      this.registerActiveJob(command.workload_id, cancelExecution);

      const watchdog = setTimeout(() => {
        if (settled) return;
        terminateProcessGroup('SIGTERM');
        killTimer = setTimeout(() => terminateProcessGroup('SIGKILL'), 1500);
        settled = true;
        this.unregisterActiveJob(command.workload_id);
        reject(new Error(`Engine execution exceeded ${timeoutMs}ms timeout ceiling`));
      }, timeoutMs);

      const cleanup = () => {
        clearTimeout(watchdog);
        if (killTimer) clearTimeout(killTimer);
        this.unregisterActiveJob(command.workload_id);
      };

      child.stdout?.on('data', (chunk: Buffer) => {
        stdoutBuffer += chunk.toString('utf8');
        const lines = stdoutBuffer.split('\n');
        stdoutBuffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const msg = JSON.parse(line) as EngineMessage;
            if (msg.msg_type === 'EVT' && msg.data) {
              const eventName = String(msg.data.event || 'ENGINE_EVENT');
              onEvent(eventName, msg.data);
            } else if (msg.msg_type === 'RES' && msg.req_id === command.req_id) {
              if (!settled) {
                settled = true;
                cleanup();
                resolve((msg.data as Record<string, unknown>) || {});
              }
            } else if (msg.msg_type === 'ERR' && msg.req_id === command.req_id) {
              if (!settled) {
                settled = true;
                cleanup();
                reject(new Error(msg.error || 'Unknown native engine error'));
              }
            }
          } catch {
            // Ignore non-JSON diagnostic lines
          }
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        stderrBuffer += chunk.toString('utf8');
      });

      child.on('error', (err) => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err);
        }
      });

      child.on('exit', (code, signal) => {
        if (!settled) {
          settled = true;
          cleanup();
          if (signal === 'SIGTERM' || signal === 'SIGKILL') {
            reject(new Error('WORKLOAD_CANCELLED'));
          } else {
            reject(
              new Error(
                `Engine exited unexpectedly (code=${code}, signal=${signal}): ${stderrBuffer.trim()}`
              )
            );
          }
        }
      });

      // Write command + EXIT to stdin so engine shuts down cleanly after command
      const payload =
        JSON.stringify(command) +
        '\n' +
        JSON.stringify({ req_id: `${command.req_id}-exit`, action: 'EXIT', workload_id: command.workload_id }) +
        '\n';
      child.stdin?.write(payload);
      child.stdin?.end();
    });
  }

  public async pingEngine(): Promise<{
    status: string;
    engineReady: boolean;
    mode: EngineMode;
    platform: string;
    details: string;
  }> {
    const available = this.isEngineBinaryAvailable();
    return {
      status: 'ok',
      engineReady: available,
      mode: this.getExecutionMode(),
      platform: process.platform,
      details: available
        ? `Native POSIX C++17 engine ready at ${CONFIG.ENGINE_PATH}`
        : `Running in Host Supervisor mode on ${process.platform} (compile execution-engine under Linux/WSL2 for native fork/execve/procfs syscalls).`,
    };
  }
}
