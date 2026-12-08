import {
  ContiguousAllocateInput,
  ContiguousCompactInput,
  ContiguousCompareInput,
  PageReplacementCompareInput,
  PageReplacementInput,
  PagingTranslateInput,
} from '../validators/memory.validator.js';

export interface MemoryBlock {
  id: string;
  start: number;
  size: number;
  status: 'FREE' | 'ALLOCATED';
  processName?: string;
  requestedSize?: number;
  internalFragmentation?: number;
}

export interface ContiguousAllocationStep {
  processName: string;
  requestedSize: number;
  allocated: boolean;
  blockId: string | null;
  startAddress: number | null;
  partitionSize: number | null;
  internalFragmentation: number;
  reason: string;
}

export interface ContiguousSimulationResult {
  isSimulated: true;
  label: 'SIMULATED_ALGORITHM';
  algorithm: 'FIRST_FIT' | 'BEST_FIT' | 'WORST_FIT';
  partitionMode: 'DYNAMIC' | 'FIXED';
  totalMemory: number;
  allocatedMemory: number;
  freeMemory: number;
  largestFreeBlock: number;
  internalFragmentation: number;
  externalFragmentation: number;
  coalescedFreeGap: number;
  utilizationPercent: number;
  allocatedCount: number;
  failedCount: number;
  blocks: MemoryBlock[];
  allocations: ContiguousAllocationStep[];
  unallocatedProcesses: Array<{ processName: string; size: number }>;
  compactedPreview: {
    blocks: MemoryBlock[];
    bytesMoved: number;
    holesCoalesced: number;
    largestFreeAfterCompaction: number;
  };
}

export interface CompactionResult {
  isSimulated: true;
  label: 'SIMULATED_ALGORITHM';
  beforeBlocks: MemoryBlock[];
  afterBlocks: MemoryBlock[];
  bytesMoved: number;
  holesCoalesced: number;
  totalAllocated: number;
  totalFree: number;
}

export interface PagingTranslationResult {
  isSimulated: true;
  label: 'SIMULATED_ALGORITHM';
  logicalAddress: number;
  logicalHex: string;
  pageSize: number;
  offsetBits: number;
  pageNumber: number;
  offset: number;
  twoLevel: {
    outerDirectoryIndex: number;
    innerTableIndex: number;
    innerTableSize: number;
  };
  tlbLookup: {
    hit: boolean;
    matchedFrame: number | null;
  };
  pageTableLookup: {
    accessed: boolean;
    valid: boolean;
    frameNumber: number | null;
    pageFault: boolean;
  };
  physicalAddress: number | null;
  physicalHex: string | null;
  memoryAccessCount: number;
  totalAccessTimeNs: number;
  steps: Array<{ stage: string; detail: string; status: 'HIT' | 'MISS' | 'OK' | 'FAULT' }>;
}

export interface PageReplacementStep {
  stepIndex: number;
  page: number;
  hit: boolean;
  evictedPage: number | null;
  framesAfter: Array<number | null>;
  faultCountSoFar: number;
  hitCountSoFar: number;
  lruOrder?: number[];
  reason: string;
}

export interface PageReplacementResult {
  isSimulated: true;
  label: 'SIMULATED_ALGORITHM';
  algorithm: 'FIFO' | 'LRU' | 'OPTIMAL';
  frameCount: number;
  referenceString: number[];
  totalReferences: number;
  pageFaults: number;
  pageHits: number;
  hitRatio: number;
  faultRatio: number;
  steps: PageReplacementStep[];
  beladyAnalysis?: {
    enabled: boolean;
    baselineFrames: number;
    baselineFaults: number;
    expandedFrames: number;
    expandedFaults: number;
    anomalyDetected: boolean;
    explanation: string;
  };
}

function buildInitialBlocks(partitions: number[]): MemoryBlock[] {
  let cursor = 0;
  return partitions.map((size, idx) => {
    const blk: MemoryBlock = {
      id: `part-${idx}`,
      start: cursor,
      size,
      status: 'FREE',
    };
    cursor += size;
    return blk;
  });
}

function selectCandidateBlockIndex(
  blocks: MemoryBlock[],
  reqSize: number,
  algorithm: 'FIRST_FIT' | 'BEST_FIT' | 'WORST_FIT'
): number {
  let chosen = -1;
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    if (blk.status !== 'FREE' || blk.size < reqSize) continue;
    if (chosen === -1) {
      chosen = i;
      continue;
    }
    if (algorithm === 'FIRST_FIT') {
      break;
    }
    if (algorithm === 'BEST_FIT' && blk.size < blocks[chosen].size) {
      chosen = i;
    } else if (algorithm === 'WORST_FIT' && blk.size > blocks[chosen].size) {
      chosen = i;
    }
  }
  return chosen;
}

function compactMemoryBlocks(blocks: MemoryBlock[]): CompactionResult {
  const beforeBlocks = blocks.map((b) => ({ ...b }));
  const allocated = beforeBlocks.filter((b) => b.status === 'ALLOCATED');
  const freeHoles = beforeBlocks.filter((b) => b.status === 'FREE');

  let cursor = 0;
  let bytesMoved = 0;
  const afterBlocks: MemoryBlock[] = [];

  for (let i = 0; i < allocated.length; i++) {
    const blk = allocated[i];
    if (blk.start !== cursor) {
      bytesMoved += blk.size;
    }
    afterBlocks.push({
      ...blk,
      id: `compact-alloc-${i}`,
      start: cursor,
    });
    cursor += blk.size;
  }

  const totalFree = freeHoles.reduce((acc, h) => acc + h.size, 0);
  if (totalFree > 0) {
    afterBlocks.push({
      id: 'compact-free-0',
      start: cursor,
      size: totalFree,
      status: 'FREE',
    });
  }

  return {
    isSimulated: true,
    label: 'SIMULATED_ALGORITHM',
    beforeBlocks,
    afterBlocks,
    bytesMoved,
    holesCoalesced: freeHoles.length,
    totalAllocated: cursor,
    totalFree,
  };
}

export class MemoryEngine {
  public static simulateContiguous(input: ContiguousAllocateInput): ContiguousSimulationResult {
    const blocks = buildInitialBlocks(input.partitions);
    const totalMemory = input.partitions.reduce((sum, v) => sum + v, 0);
    const allocations: ContiguousAllocationStep[] = [];
    const unallocatedProcesses: Array<{ processName: string; size: number }> = [];

    input.requests.forEach((req, idx) => {
      const processName = req.processName || `P${idx + 1}`;
      const chosenIdx = selectCandidateBlockIndex(blocks, req.size, input.algorithm);

      if (chosenIdx === -1) {
        unallocatedProcesses.push({ processName, size: req.size });
        allocations.push({
          processName,
          requestedSize: req.size,
          allocated: false,
          blockId: null,
          startAddress: null,
          partitionSize: null,
          internalFragmentation: 0,
          reason: `No single free block >= ${req.size} KB available for ${processName}.`,
        });
        return;
      }

      const target = blocks[chosenIdx];
      const remainder = target.size - req.size;

      if (input.partitionMode === 'DYNAMIC') {
        const allocatedBlock: MemoryBlock = {
          id: `alloc-${idx}`,
          start: target.start,
          size: req.size,
          status: 'ALLOCATED',
          processName,
          requestedSize: req.size,
          internalFragmentation: 0,
        };
        const replacement: MemoryBlock[] = [allocatedBlock];
        if (remainder > 0) {
          replacement.push({
            id: `hole-${idx}-${target.start + req.size}`,
            start: target.start + req.size,
            size: remainder,
            status: 'FREE',
          });
        }
        blocks.splice(chosenIdx, 1, ...replacement);

        allocations.push({
          processName,
          requestedSize: req.size,
          allocated: true,
          blockId: allocatedBlock.id,
          startAddress: allocatedBlock.start,
          partitionSize: req.size,
          internalFragmentation: 0,
          reason: `${input.algorithm.replace('_', ' ')} placed ${processName} (${req.size} KB) into ${target.size} KB hole at addr ${target.start}${remainder > 0 ? `, leaving ${remainder} KB free hole` : ' (exact fit)'}.`,
        });
      } else {
        // FIXED partition mode: entire partition occupied; unused portion becomes internal fragmentation
        blocks[chosenIdx] = {
          ...target,
          status: 'ALLOCATED',
          processName,
          requestedSize: req.size,
          internalFragmentation: remainder,
        };

        allocations.push({
          processName,
          requestedSize: req.size,
          allocated: true,
          blockId: target.id,
          startAddress: target.start,
          partitionSize: target.size,
          internalFragmentation: remainder,
          reason: `${input.algorithm.replace('_', ' ')} assigned ${processName} (${req.size} KB) to fixed ${target.size} KB partition (internal frag = ${remainder} KB).`,
        });
      }
    });

    const freeBlocks = blocks.filter((b) => b.status === 'FREE');
    const allocatedBlocks = blocks.filter((b) => b.status === 'ALLOCATED');

    const allocatedMemory = allocatedBlocks.reduce((s, b) => s + (b.requestedSize ?? b.size), 0);
    const internalFragmentation = allocatedBlocks.reduce((s, b) => s + (b.internalFragmentation ?? 0), 0);
    const freeMemory = freeBlocks.reduce((s, b) => s + b.size, 0);
    const largestFreeBlock = freeBlocks.reduce((max, b) => Math.max(max, b.size), 0);
    const coalescedFreeGap = Math.max(0, freeMemory - largestFreeBlock);

    // Classic OS definition: External fragmentation occurs when total free memory suffices for a waiting process,
    // yet no single contiguous free block is large enough.
    const hasWaitingRequestFittingTotalFree = unallocatedProcesses.some((p) => p.size <= freeMemory);
    const externalFragmentation = hasWaitingRequestFittingTotalFree ? freeMemory : coalescedFreeGap;

    const compacted = compactMemoryBlocks(blocks);

    return {
      isSimulated: true,
      label: 'SIMULATED_ALGORITHM',
      algorithm: input.algorithm,
      partitionMode: input.partitionMode,
      totalMemory,
      allocatedMemory,
      freeMemory,
      largestFreeBlock,
      internalFragmentation,
      externalFragmentation,
      coalescedFreeGap,
      utilizationPercent: totalMemory > 0 ? Number(((allocatedMemory / totalMemory) * 100).toFixed(2)) : 0,
      allocatedCount: allocatedBlocks.length,
      failedCount: unallocatedProcesses.length,
      blocks,
      allocations,
      unallocatedProcesses,
      compactedPreview: {
        blocks: compacted.afterBlocks,
        bytesMoved: compacted.bytesMoved,
        holesCoalesced: compacted.holesCoalesced,
        largestFreeAfterCompaction: compacted.totalFree,
      },
    };
  }

  public static compareContiguous(input: ContiguousCompareInput) {
    const algorithms: Array<'FIRST_FIT' | 'BEST_FIT' | 'WORST_FIT'> = ['FIRST_FIT', 'BEST_FIT', 'WORST_FIT'];
    const results = algorithms.map((algorithm) =>
      this.simulateContiguous({
        partitions: input.partitions,
        requests: input.requests,
        algorithm,
        partitionMode: input.partitionMode,
      })
    );

    const best = [...results].sort((a, b) => {
      if (a.failedCount !== b.failedCount) return a.failedCount - b.failedCount;
      return b.utilizationPercent - a.utilizationPercent;
    })[0];

    return {
      isSimulated: true as const,
      label: 'SIMULATED_ALGORITHM' as const,
      recommendedAlgorithm: best.algorithm,
      results,
    };
  }

  public static compactContiguous(input: ContiguousCompactInput): CompactionResult {
    return compactMemoryBlocks(input.blocks);
  }

  public static translateAddress(input: PagingTranslateInput): PagingTranslationResult {
    const offsetBits = Math.log2(input.pageSize);
    const pageNumber = Math.floor(input.logicalAddress / input.pageSize);
    const offset = input.logicalAddress % input.pageSize;

    const outerDirectoryIndex = Math.floor(pageNumber / input.innerTableSize);
    const innerTableIndex = pageNumber % input.innerTableSize;

    const tlbEntry = input.tlb.find((e) => e.pageNumber === pageNumber);
    const steps: PagingTranslationResult['steps'] = [
      {
        stage: 'DECODE',
        detail: `Logical ${input.logicalAddress} (0x${input.logicalAddress.toString(16).toUpperCase()}) / PageSize ${input.pageSize} => Page #${pageNumber}, Offset ${offset} (${offsetBits} offset bits); Two-level indices [p1=${outerDirectoryIndex}, p2=${innerTableIndex}]`,
        status: 'OK',
      },
    ];

    if (tlbEntry) {
      const physicalAddress = tlbEntry.frameNumber * input.pageSize + offset;
      steps.push({
        stage: 'TLB_LOOKUP',
        detail: `TLB HIT for Page #${pageNumber} -> Frame #${tlbEntry.frameNumber} (bypassed 2-level page table walk).`,
        status: 'HIT',
      });
      steps.push({
        stage: 'PHYSICAL_ADDR',
        detail: `Physical = (${tlbEntry.frameNumber} × ${input.pageSize}) + ${offset} = ${physicalAddress} (0x${physicalAddress.toString(16).toUpperCase()}).`,
        status: 'OK',
      });

      return {
        isSimulated: true,
        label: 'SIMULATED_ALGORITHM',
        logicalAddress: input.logicalAddress,
        logicalHex: `0x${input.logicalAddress.toString(16).toUpperCase()}`,
        pageSize: input.pageSize,
        offsetBits,
        pageNumber,
        offset,
        twoLevel: {
          outerDirectoryIndex,
          innerTableIndex,
          innerTableSize: input.innerTableSize,
        },
        tlbLookup: {
          hit: true,
          matchedFrame: tlbEntry.frameNumber,
        },
        pageTableLookup: {
          accessed: false,
          valid: true,
          frameNumber: tlbEntry.frameNumber,
          pageFault: false,
        },
        physicalAddress,
        physicalHex: `0x${physicalAddress.toString(16).toUpperCase()}`,
        memoryAccessCount: 1,
        totalAccessTimeNs: Number((input.tlbAccessNs + input.memAccessNs).toFixed(2)),
        steps,
      };
    }

    steps.push({
      stage: 'TLB_LOOKUP',
      detail: `TLB MISS for Page #${pageNumber}. Walking Two-Level Page Table: Outer Directory[${outerDirectoryIndex}] -> Inner Table[${innerTableIndex}].`,
      status: 'MISS',
    });

    const ptEntry = input.pageTable.find((e) => e.pageNumber === pageNumber);
    if (!ptEntry || !ptEntry.valid) {
      steps.push({
        stage: 'PAGE_TABLE_WALK',
        detail: ptEntry
          ? `Page Table Entry for Page #${pageNumber} has valid=false -> PAGE FAULT trap raised to OS.`
          : `Page #${pageNumber} not mapped in Page Table -> PAGE FAULT trap raised to OS.`,
        status: 'FAULT',
      });

      return {
        isSimulated: true,
        label: 'SIMULATED_ALGORITHM',
        logicalAddress: input.logicalAddress,
        logicalHex: `0x${input.logicalAddress.toString(16).toUpperCase()}`,
        pageSize: input.pageSize,
        offsetBits,
        pageNumber,
        offset,
        twoLevel: {
          outerDirectoryIndex,
          innerTableIndex,
          innerTableSize: input.innerTableSize,
        },
        tlbLookup: {
          hit: false,
          matchedFrame: null,
        },
        pageTableLookup: {
          accessed: true,
          valid: false,
          frameNumber: null,
          pageFault: true,
        },
        physicalAddress: null,
        physicalHex: null,
        memoryAccessCount: 2,
        totalAccessTimeNs: Number((input.tlbAccessNs + 2 * input.memAccessNs).toFixed(2)),
        steps,
      };
    }

    const physicalAddress = ptEntry.frameNumber * input.pageSize + offset;
    steps.push({
      stage: 'PAGE_TABLE_WALK',
      detail: `2-Level Page Table HIT: Outer[${outerDirectoryIndex}] -> Inner[${innerTableIndex}] mapped Page #${pageNumber} to Frame #${ptEntry.frameNumber}.`,
      status: 'OK',
    });
    steps.push({
      stage: 'PHYSICAL_ADDR',
      detail: `Physical = (${ptEntry.frameNumber} × ${input.pageSize}) + ${offset} = ${physicalAddress} (0x${physicalAddress.toString(16).toUpperCase()}).`,
      status: 'OK',
    });

    // 1 TLB probe + 2-level page table reads (outer + inner) + 1 physical data fetch = 3 RAM accesses
    return {
      isSimulated: true,
      label: 'SIMULATED_ALGORITHM',
      logicalAddress: input.logicalAddress,
      logicalHex: `0x${input.logicalAddress.toString(16).toUpperCase()}`,
      pageSize: input.pageSize,
      offsetBits,
      pageNumber,
      offset,
      twoLevel: {
        outerDirectoryIndex,
        innerTableIndex,
        innerTableSize: input.innerTableSize,
      },
      tlbLookup: {
        hit: false,
        matchedFrame: null,
      },
      pageTableLookup: {
        accessed: true,
        valid: true,
        frameNumber: ptEntry.frameNumber,
        pageFault: false,
      },
      physicalAddress,
      physicalHex: `0x${physicalAddress.toString(16).toUpperCase()}`,
      memoryAccessCount: 3,
      totalAccessTimeNs: Number((input.tlbAccessNs + 3 * input.memAccessNs).toFixed(2)),
      steps,
    };
  }

  public static simulatePageReplacement(input: PageReplacementInput): PageReplacementResult {
    const frames: Array<number | null> = new Array(input.frameCount).fill(null);
    const fifoQueue: number[] = [];
    const lruStack: number[] = []; // most recently used at the end
    const steps: PageReplacementStep[] = [];
    let pageFaults = 0;
    let pageHits = 0;

    for (let stepIdx = 0; stepIdx < input.referenceString.length; stepIdx++) {
      const page = input.referenceString[stepIdx];
      const existingSlot = frames.indexOf(page);

      if (existingSlot !== -1) {
        pageHits++;
        if (input.algorithm === 'LRU') {
          const stackPos = lruStack.indexOf(page);
          if (stackPos !== -1) lruStack.splice(stackPos, 1);
          lruStack.push(page);
        }
        steps.push({
          stepIndex: stepIdx,
          page,
          hit: true,
          evictedPage: null,
          framesAfter: [...frames],
          faultCountSoFar: pageFaults,
          hitCountSoFar: pageHits,
          lruOrder: input.algorithm === 'LRU' ? [...lruStack] : undefined,
          reason: `Page ${page} already resident in Frame ${existingSlot} (HIT).`,
        });
        continue;
      }

      pageFaults++;
      const emptySlot = frames.indexOf(null);
      let evictedPage: number | null = null;
      let reason = '';

      if (emptySlot !== -1) {
        frames[emptySlot] = page;
        if (input.algorithm === 'FIFO') fifoQueue.push(page);
        if (input.algorithm === 'LRU') lruStack.push(page);
        reason = `Page Fault: Loaded Page ${page} into free Frame ${emptySlot}.`;
      } else {
        let victimPage = frames[0]!;
        let victimSlot = 0;

        if (input.algorithm === 'FIFO') {
          victimPage = fifoQueue.shift()!;
          victimSlot = frames.indexOf(victimPage);
          fifoQueue.push(page);
          reason = `Page Fault: Evicted oldest FIFO Page ${victimPage} from Frame ${victimSlot}, loaded Page ${page}.`;
        } else if (input.algorithm === 'LRU') {
          victimPage = lruStack.shift()!;
          victimSlot = frames.indexOf(victimPage);
          lruStack.push(page);
          reason = `Page Fault: Evicted LRU Page ${victimPage} from Frame ${victimSlot}, loaded Page ${page}.`;
        } else {
          // OPTIMAL: pick page currently in frames whose next future occurrence is farthest (or never)
          let farthestNextUse = -1;
          for (let f = 0; f < frames.length; f++) {
            const candidate = frames[f]!;
            const nextUse = input.referenceString.indexOf(candidate, stepIdx + 1);
            if (nextUse === -1) {
              victimPage = candidate;
              victimSlot = f;
              farthestNextUse = Number.POSITIVE_INFINITY;
              break;
            }
            if (nextUse > farthestNextUse) {
              farthestNextUse = nextUse;
              victimPage = candidate;
              victimSlot = f;
            }
          }
          const distanceDesc =
            farthestNextUse === Number.POSITIVE_INFINITY
              ? 'never referenced again'
              : `next referenced at step ${farthestNextUse}`;
          reason = `Page Fault: OPT evicted Page ${victimPage} (${distanceDesc}) from Frame ${victimSlot}, loaded Page ${page}.`;
        }

        evictedPage = victimPage;
        frames[victimSlot] = page;
      }

      steps.push({
        stepIndex: stepIdx,
        page,
        hit: false,
        evictedPage,
        framesAfter: [...frames],
        faultCountSoFar: pageFaults,
        hitCountSoFar: pageHits,
        lruOrder: input.algorithm === 'LRU' ? [...lruStack] : undefined,
        reason,
      });
    }

    const totalReferences = input.referenceString.length;
    const hitRatio = Number(((pageHits / totalReferences) * 100).toFixed(2));
    const faultRatio = Number(((pageFaults / totalReferences) * 100).toFixed(2));

    let beladyAnalysis: PageReplacementResult['beladyAnalysis'];
    if (input.checkBelady && input.algorithm === 'FIFO' && input.frameCount < 16) {
      const expanded = this.simulatePageReplacement({
        referenceString: input.referenceString,
        frameCount: input.frameCount + 1,
        algorithm: 'FIFO',
        checkBelady: false,
      });
      const anomalyDetected = expanded.pageFaults > pageFaults;
      beladyAnalysis = {
        enabled: true,
        baselineFrames: input.frameCount,
        baselineFaults: pageFaults,
        expandedFrames: expanded.frameCount,
        expandedFaults: expanded.pageFaults,
        anomalyDetected,
        explanation: anomalyDetected
          ? `Belady's Anomaly DETECTED: Increasing FIFO frames from ${input.frameCount} to ${expanded.frameCount} increased page faults from ${pageFaults} to ${expanded.pageFaults}.`
          : `No Belady's Anomaly observed for ${input.frameCount} -> ${expanded.frameCount} frames (${pageFaults} faults -> ${expanded.pageFaults} faults). Try reference [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5] at 3 frames to observe Belady's Anomaly.`,
      };
    }

    return {
      isSimulated: true,
      label: 'SIMULATED_ALGORITHM',
      algorithm: input.algorithm,
      frameCount: input.frameCount,
      referenceString: [...input.referenceString],
      totalReferences,
      pageFaults,
      pageHits,
      hitRatio,
      faultRatio,
      steps,
      beladyAnalysis,
    };
  }

  public static comparePageReplacement(input: PageReplacementCompareInput) {
    const algorithms: Array<'FIFO' | 'LRU' | 'OPTIMAL'> = ['FIFO', 'LRU', 'OPTIMAL'];
    const results = algorithms.map((algorithm) =>
      this.simulatePageReplacement({
        referenceString: input.referenceString,
        frameCount: input.frameCount,
        algorithm,
        checkBelady: algorithm === 'FIFO',
      })
    );
    const optimal = results.find((r) => r.algorithm === 'OPTIMAL')!;
    return {
      isSimulated: true as const,
      label: 'SIMULATED_ALGORITHM' as const,
      frameCount: input.frameCount,
      totalReferences: input.referenceString.length,
      bestFaultCount: optimal.pageFaults,
      results,
    };
  }
}

