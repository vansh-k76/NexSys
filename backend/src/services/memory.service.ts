import crypto from 'crypto';
import { ProcessRepository } from '../repositories/process.repository.js';
import { MemoryEngine } from './memory.engine.js';
import {
  ContiguousAllocateInput,
  ContiguousCompactInput,
  ContiguousCompareInput,
  PageReplacementCompareInput,
  PageReplacementInput,
  PagingTranslateInput,
} from '../validators/memory.validator.js';

function recordMemoryRun<T>(
  prefix: string,
  name: string,
  type: string,
  config: Record<string, unknown>,
  logSummary: string,
  resultSummary: string,
  compute: () => T
): T & { workloadId: string; runId: string } {
  const workloadId = `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
  const t0 = Date.now();

  const result = compute();

  ProcessRepository.createWorkload({
    id: workloadId,
    name,
    type,
    status: 'COMPLETED',
    config,
  });
  ProcessRepository.createExecutionRun(runId, workloadId);
  ProcessRepository.appendLog(workloadId, 'INFO', 'BACKEND', logSummary);
  ProcessRepository.completeExecutionRun(runId, 'COMPLETED', Date.now() - t0, resultSummary);
  ProcessRepository.updateWorkloadStatus(workloadId, 'COMPLETED');

  return { workloadId, runId, ...result };
}

export class MemoryService {
  public static runContiguousSimulation(input: ContiguousAllocateInput) {
    return recordMemoryRun(
      'w-memc',
      `Contiguous ${input.algorithm} (${input.partitionMode})`,
      'MEMORY_CONTIGUOUS',
      input,
      `Simulated ${input.algorithm} (${input.partitionMode}) over ${input.partitions.length} partitions.`,
      `${input.algorithm}`,
      () => MemoryEngine.simulateContiguous(input)
    );
  }

  public static runContiguousComparison(input: ContiguousCompareInput) {
    return recordMemoryRun(
      'w-memcmp',
      `Contiguous Compare (${input.partitionMode})`,
      'MEMORY_CONTIGUOUS_COMPARE',
      input,
      `Compared First Fit, Best Fit, Worst Fit over ${input.partitions.length} partitions.`,
      'COMPARED_3',
      () => MemoryEngine.compareContiguous(input)
    );
  }

  public static runContiguousCompaction(input: ContiguousCompactInput) {
    return recordMemoryRun(
      'w-memcmpct',
      'Contiguous Memory Compaction',
      'MEMORY_COMPACTION',
      input,
      `Compacted ${input.blocks.length} memory blocks.`,
      'COMPACTED',
      () => MemoryEngine.compactContiguous(input)
    );
  }

  public static runPagingTranslation(input: PagingTranslateInput) {
    return recordMemoryRun(
      'w-mempg',
      `Address Translation (Addr ${input.logicalAddress})`,
      'MEMORY_PAGING_TRANSLATE',
      input,
      `Translated logical address ${input.logicalAddress} (pageSize=${input.pageSize}).`,
      'TRANSLATED',
      () => MemoryEngine.translateAddress(input)
    );
  }

  public static runPageReplacement(input: PageReplacementInput) {
    return recordMemoryRun(
      'w-mempr',
      `Page Replacement ${input.algorithm} (${input.frameCount}F)`,
      'MEMORY_PAGE_REPLACEMENT',
      input,
      `Simulated ${input.algorithm} with ${input.frameCount} frames across ${input.referenceString.length} page references.`,
      `${input.algorithm}`,
      () => MemoryEngine.simulatePageReplacement(input)
    );
  }

  public static runPageReplacementCompare(input: PageReplacementCompareInput) {
    return recordMemoryRun(
      'w-memprcmp',
      `Page Replacement Compare (${input.frameCount}F)`,
      'MEMORY_PAGE_REPLACEMENT_COMPARE',
      input,
      `Compared FIFO, LRU, OPTIMAL with ${input.frameCount} frames across ${input.referenceString.length} references.`,
      'COMPARED_3',
      () => MemoryEngine.comparePageReplacement(input)
    );
  }
}
