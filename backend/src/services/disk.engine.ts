import { DiskCompareInput, DiskSimulateInput } from '../validators/storage.validator.js';

export type DiskAlgorithm = DiskSimulateInput['algorithm'];

export interface DiskSeekStep {
  stepIndex: number;
  fromCylinder: number;
  toCylinder: number;
  distance: number;
  cumulativeMovement: number;
  isBoundaryOrWrapJump: boolean;
}

export interface DiskSimulationResult {
  isSimulated: true;
  label: 'SIMULATED_ALGORITHM';
  algorithm: DiskAlgorithm;
  headStart: number;
  diskSize: number;
  direction: 'UP' | 'DOWN';
  requests: number[];
  seekSequence: number[];
  steps: DiskSeekStep[];
  totalHeadMovement: number;
  averageSeekLength: number;
}

function buildStepsAndMetrics(headStart: number, sequenceWithoutStart: number[], boundarySet: Set<number>): {
  seekSequence: number[];
  steps: DiskSeekStep[];
  totalHeadMovement: number;
  averageSeekLength: number;
} {
  const seekSequence = [headStart, ...sequenceWithoutStart];
  const steps: DiskSeekStep[] = [];
  let totalHeadMovement = 0;

  for (let i = 0; i < sequenceWithoutStart.length; i++) {
    const fromCylinder = seekSequence[i];
    const toCylinder = seekSequence[i + 1];
    const distance = Math.abs(toCylinder - fromCylinder);
    totalHeadMovement += distance;

    steps.push({
      stepIndex: i + 1,
      fromCylinder,
      toCylinder,
      distance,
      cumulativeMovement: totalHeadMovement,
      isBoundaryOrWrapJump: boundarySet.has(i),
    });
  }

  const reqCount = Math.max(1, sequenceWithoutStart.length - boundarySet.size);
  return {
    seekSequence,
    steps,
    totalHeadMovement,
    averageSeekLength: Number((totalHeadMovement / reqCount).toFixed(2)),
  };
}

export class DiskEngine {
  public static simulate(input: DiskSimulateInput): DiskSimulationResult {
    const { requests, headStart, diskSize, direction, algorithm } = input;
    const maxCyl = diskSize - 1;
    const order: number[] = [];
    const boundaryStepIndices = new Set<number>();

    if (algorithm === 'FCFS') {
      order.push(...requests);
    } else if (algorithm === 'SSTF') {
      const remaining = [...requests];
      let cur = headStart;
      while (remaining.length > 0) {
        let bestIdx = 0;
        let bestDist = Math.abs(remaining[0] - cur);
        for (let i = 1; i < remaining.length; i++) {
          const d = Math.abs(remaining[i] - cur);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        const chosen = remaining.splice(bestIdx, 1)[0];
        order.push(chosen);
        cur = chosen;
      }
    } else {
      const lower = requests.filter((r) => r < headStart).sort((a, b) => a - b);
      const upper = requests.filter((r) => r >= headStart).sort((a, b) => a - b);

      if (algorithm === 'SCAN') {
        if (direction === 'UP') {
          order.push(...upper);
          if (lower.length > 0) {
            if (order[order.length - 1] !== maxCyl) {
              boundaryStepIndices.add(order.length);
              order.push(maxCyl);
            }
            order.push(...[...lower].reverse());
          }
        } else {
          order.push(...[...lower].reverse());
          if (upper.length > 0) {
            if (order[order.length - 1] !== 0) {
              boundaryStepIndices.add(order.length);
              order.push(0);
            }
            order.push(...upper);
          }
        }
      } else if (algorithm === 'C_SCAN') {
        if (direction === 'UP') {
          order.push(...upper);
          if (lower.length > 0) {
            if (order[order.length - 1] !== maxCyl) {
              boundaryStepIndices.add(order.length);
              order.push(maxCyl);
            }
            boundaryStepIndices.add(order.length);
            order.push(0);
            order.push(...lower);
          }
        } else {
          order.push(...[...lower].reverse());
          if (upper.length > 0) {
            if (order[order.length - 1] !== 0) {
              boundaryStepIndices.add(order.length);
              order.push(0);
            }
            boundaryStepIndices.add(order.length);
            order.push(maxCyl);
            order.push(...[...upper].reverse());
          }
        }
      } else if (algorithm === 'LOOK') {
        if (direction === 'UP') {
          order.push(...upper);
          order.push(...[...lower].reverse());
        } else {
          order.push(...[...lower].reverse());
          order.push(...upper);
        }
      } else if (algorithm === 'C_LOOK') {
        if (direction === 'UP') {
          order.push(...upper);
          order.push(...lower);
        } else {
          order.push(...[...lower].reverse());
          order.push(...[...upper].reverse());
        }
      }
    }

    const metrics = buildStepsAndMetrics(headStart, order, boundaryStepIndices);

    return {
      isSimulated: true,
      label: 'SIMULATED_ALGORITHM',
      algorithm,
      headStart,
      diskSize,
      direction,
      requests: [...requests],
      ...metrics,
    };
  }

  public static compareAll(input: DiskCompareInput) {
    const algorithms: DiskAlgorithm[] = ['FCFS', 'SSTF', 'SCAN', 'C_SCAN', 'LOOK', 'C_LOOK'];
    const results = algorithms.map((algorithm) =>
      this.simulate({
        ...input,
        algorithm,
      })
    );
    const best = [...results].sort((a, b) => a.totalHeadMovement - b.totalHeadMovement)[0];
    return {
      isSimulated: true as const,
      label: 'SIMULATED_ALGORITHM' as const,
      bestAlgorithm: best.algorithm,
      lowestMovement: best.totalHeadMovement,
      results,
    };
  }
}

