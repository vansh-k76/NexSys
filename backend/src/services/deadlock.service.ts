import crypto from 'crypto';
import { ProcessRepository } from '../repositories/process.repository.js';
import { DeadlockEngine } from './deadlock.engine.js';
import {
  BankersRequestInput,
  BankersSafetyInput,
  DeadlockDetectInput,
} from '../validators/deadlock.validator.js';

export class DeadlockService {
  public static runBankersSafety(input: BankersSafetyInput) {
    const workloadId = `w-dlk-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const t0 = Date.now();

    const result = DeadlockEngine.checkSafety(input);

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Banker's Safety (${result.isSafe ? 'SAFE' : 'UNSAFE'})`,
      type: 'DEADLOCK_BANKERS_SAFETY',
      status: 'COMPLETED',
      config: input,
    });
    ProcessRepository.createExecutionRun(runId, workloadId);
    ProcessRepository.appendLog(workloadId, result.isSafe ? 'INFO' : 'WARN', 'BACKEND', result.explanation);
    ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - t0, result.isSafe ? 'SAFE' : 'UNSAFE');
    ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

    return { workloadId, runId, ...result };
  }

  public static runBankersRequest(input: BankersRequestInput) {
    const workloadId = `w-dlkr-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const t0 = Date.now();

    const result = DeadlockEngine.evaluateRequest(input);

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Banker's Request (${result.processName}: ${result.decision})`,
      type: 'DEADLOCK_BANKERS_REQUEST',
      status: 'COMPLETED',
      config: input,
    });
    ProcessRepository.createExecutionRun(runId, workloadId);
    ProcessRepository.appendLog(workloadId, result.granted ? 'INFO' : 'WARN', 'BACKEND', result.reason);
    ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - t0, result.decision);
    ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

    return { workloadId, runId, ...result };
  }

  public static runDeadlockDetection(input: DeadlockDetectInput) {
    const workloadId = `w-det-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const t0 = Date.now();

    const result = DeadlockEngine.detectDeadlock(input);

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Deadlock Detect (${result.deadlockDetected ? 'DEADLOCK' : 'CLEAR'})`,
      type: 'DEADLOCK_DETECTION',
      status: 'COMPLETED',
      config: input,
    });
    ProcessRepository.createExecutionRun(runId, workloadId);
    ProcessRepository.appendLog(workloadId, result.deadlockDetected ? 'WARN' : 'INFO', 'BACKEND', result.explanation);
    ProcessRepository.completeExecutionRun(
      runId,
      'COMPLETED',
      Date.now() - t0,
      result.deadlockDetected ? 'DEADLOCK_DETECTED' : 'NO_DEADLOCK'
    );
    ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

    return { workloadId, runId, ...result };
  }
}

