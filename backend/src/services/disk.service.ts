import crypto from 'crypto';
import { ProcessRepository } from '../repositories/process.repository.js';
import { DiskEngine } from './disk.engine.js';
import { DiskCompareInput, DiskSimulateInput } from '../validators/storage.validator.js';

export class DiskService {
  public static runSimulation(input: DiskSimulateInput) {
    const workloadId = `w-dsk-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const t0 = Date.now();

    const result = DiskEngine.simulate(input);

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Disk ${input.algorithm} (Head=${input.headStart}, Move=${result.totalHeadMovement})`,
      type: 'DISK_SCHEDULING',
      status: 'COMPLETED',
      config: input,
    });
    ProcessRepository.createExecutionRun(runId, workloadId);
    ProcessRepository.appendLog(
      workloadId,
      'INFO',
      'BACKEND',
      `Simulated ${input.algorithm}: total head movement = ${result.totalHeadMovement} cylinders.`
    );
    ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - t0, `${result.totalHeadMovement} cyls`);
    ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

    return { workloadId, runId, ...result };
  }

  public static runComparison(input: DiskCompareInput) {
    const workloadId = `w-dskcmp-${crypto.randomUUID().slice(0, 8)}`;
    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const t0 = Date.now();

    const result = DiskEngine.compareAll(input);

    ProcessRepository.createWorkload({
      id: workloadId,
      name: `Disk Compare (Best=${result.bestAlgorithm})`,
      type: 'DISK_SCHEDULING_COMPARE',
      status: 'COMPLETED',
      config: input,
    });
    ProcessRepository.createExecutionRun(runId, workloadId);
    ProcessRepository.appendLog(
      workloadId,
      'INFO',
      'BACKEND',
      `Compared all 6 disk algorithms; optimal = ${result.bestAlgorithm} (${result.lowestMovement} cylinders).`
    );
    ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - t0, result.bestAlgorithm);
    ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

    return { workloadId, runId, ...result };
  }
}

