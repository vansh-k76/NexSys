import {
  BankersRequestInput,
  BankersSafetyInput,
  DeadlockDetectInput,
} from '../validators/deadlock.validator.js';

export interface SafetyStep {
  stepNumber: number;
  selectedProcessIndex: number | null;
  selectedProcessName: string | null;
  workBefore: number[];
  workAfter: number[];
  needVector: number[] | null;
  allocationVector: number[] | null;
  checkedCandidates: Array<{
    processName: string;
    eligible: boolean;
    reason: string;
  }>;
  description: string;
}

export interface RagEdge {
  id: string;
  from: string;
  to: string;
  kind: 'ALLOCATION' | 'REQUEST';
  count: number;
  inCycle?: boolean;
}

export interface RagGraphData {
  processes: Array<{ id: string; label: string; deadlocked?: boolean }>;
  resources: Array<{ id: string; label: string; totalInstances: number; availableInstances: number }>;
  edges: RagEdge[];
}

export interface BankersSafetyResult {
  isSimulated: true;
  label: 'SIMULATED_ALGORITHM';
  isSafe: boolean;
  safeSequence: string[];
  unfinishedProcesses: string[];
  processNames: string[];
  resourceNames: string[];
  allocation: number[][];
  max: number[][];
  need: number[][];
  available: number[];
  steps: SafetyStep[];
  explanation: string;
  ragData: RagGraphData;
}

export interface BankersRequestResult {
  isSimulated: true;
  label: 'SIMULATED_ALGORITHM';
  granted: boolean;
  decision: 'GRANTED' | 'DENIED_EXCEEDS_MAX_CLAIM' | 'MUST_WAIT_INSUFFICIENT_RESOURCES' | 'DENIED_UNSAFE_STATE';
  processName: string;
  request: number[];
  reason: string;
  safetyResult: BankersSafetyResult;
}

export interface DeadlockDetectionResult {
  isSimulated: true;
  label: 'SIMULATED_ALGORITHM';
  deadlockDetected: boolean;
  detectionMethod: 'WAIT_FOR_GRAPH_CYCLE' | 'MULTI_INSTANCE_MATRIX_REDUCTION';
  isSingleInstanceSystem: boolean;
  deadlockedProcesses: string[];
  safeReductionOrder: string[];
  processNames: string[];
  resourceNames: string[];
  totalInstances: number[];
  available: number[];
  allocation: number[][];
  request: number[][];
  waitForEdges: Array<{ from: string; to: string; resource: string }>;
  cycles: string[][];
  steps: SafetyStep[];
  explanation: string;
  ragData: RagGraphData;
}

function normalizeNames(names: string[] | undefined, count: number, prefix: string): string[] {
  return Array.from({ length: count }, (_, i) => names?.[i] || `${prefix}${i}`);
}

function leqVector(a: number[], b: number[]): boolean {
  for (let j = 0; j < a.length; j++) {
    if (a[j] > b[j]) return false;
  }
  return true;
}

function addVectors(a: number[], b: number[]): number[] {
  return a.map((v, idx) => v + b[idx]);
}

function subVectors(a: number[], b: number[]): number[] {
  return a.map((v, idx) => v - b[idx]);
}

function buildRagData(
  processNames: string[],
  resourceNames: string[],
  allocation: number[][],
  requestOrNeed: number[][],
  available: number[],
  deadlockedSet: Set<string> = new Set()
): RagGraphData {
  const n = processNames.length;
  const m = resourceNames.length;

  const totalInstances = resourceNames.map((_, j) => {
    let allocSum = 0;
    for (let i = 0; i < n; i++) allocSum += allocation[i][j];
    return available[j] + allocSum;
  });

  const edges: RagEdge[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      if (allocation[i][j] > 0) {
        edges.push({
          id: `alloc-${resourceNames[j]}-${processNames[i]}`,
          from: resourceNames[j],
          to: processNames[i],
          kind: 'ALLOCATION',
          count: allocation[i][j],
          inCycle: deadlockedSet.has(processNames[i]),
        });
      }
      if (requestOrNeed[i][j] > 0) {
        edges.push({
          id: `req-${processNames[i]}-${resourceNames[j]}`,
          from: processNames[i],
          to: resourceNames[j],
          kind: 'REQUEST',
          count: requestOrNeed[i][j],
          inCycle: deadlockedSet.has(processNames[i]),
        });
      }
    }
  }

  return {
    processes: processNames.map((name) => ({
      id: name,
      label: name,
      deadlocked: deadlockedSet.has(name),
    })),
    resources: resourceNames.map((name, j) => ({
      id: name,
      label: name,
      totalInstances: totalInstances[j],
      availableInstances: available[j],
    })),
    edges,
  };
}

export class DeadlockEngine {
  public static checkSafety(input: BankersSafetyInput): BankersSafetyResult {
    const n = input.allocation.length;
    const m = input.available.length;
    const processNames = normalizeNames(input.processNames, n, 'P');
    const resourceNames = normalizeNames(input.resourceNames, m, 'R');

    const need: number[][] = input.allocation.map((row, i) =>
      row.map((allocVal, j) => input.max[i][j] - allocVal)
    );

    let work = [...input.available];
    const finish = new Array<boolean>(n).fill(false);
    const safeSequence: string[] = [];
    const steps: SafetyStep[] = [];

    let stepNum = 1;
    while (safeSequence.length < n) {
      let chosenIdx: number | null = null;
      const checkedCandidates: SafetyStep['checkedCandidates'] = [];

      for (let i = 0; i < n; i++) {
        if (finish[i]) continue;
        const canRun = leqVector(need[i], work);
        checkedCandidates.push({
          processName: processNames[i],
          eligible: canRun,
          reason: canRun
            ? `Need [${need[i].join(', ')}] <= Work [${work.join(', ')}]`
            : `Need [${need[i].join(', ')}] > Work [${work.join(', ')}]`,
        });
        if (canRun && chosenIdx === null) {
          chosenIdx = i;
        }
      }

      if (chosenIdx === null) {
        steps.push({
          stepNumber: stepNum++,
          selectedProcessIndex: null,
          selectedProcessName: null,
          workBefore: [...work],
          workAfter: [...work],
          needVector: null,
          allocationVector: null,
          checkedCandidates,
          description: `No remaining unfinished process satisfies Need <= Work [${work.join(', ')}]. System is in an UNSAFE state.`,
        });
        break;
      }

      const workBefore = [...work];
      const workAfter = addVectors(work, input.allocation[chosenIdx]);
      work = workAfter;
      finish[chosenIdx] = true;
      safeSequence.push(processNames[chosenIdx]);

      steps.push({
        stepNumber: stepNum++,
        selectedProcessIndex: chosenIdx,
        selectedProcessName: processNames[chosenIdx],
        workBefore,
        workAfter,
        needVector: [...need[chosenIdx]],
        allocationVector: [...input.allocation[chosenIdx]],
        checkedCandidates,
        description: `${processNames[chosenIdx]} runs to completion and releases Allocation [${input.allocation[chosenIdx].join(', ')}]. Work updates from [${workBefore.join(', ')}] to [${workAfter.join(', ')}].`,
      });
    }

    const unfinishedProcesses = processNames.filter((_, idx) => !finish[idx]);
    const isSafe = unfinishedProcesses.length === 0;

    const explanation = isSafe
      ? `Safe State verified: Safe sequence <${safeSequence.join(' -> ')}> guarantees every process can acquire its maximum required resources and terminate without deadlock.`
      : `Unsafe State detected (${unfinishedProcesses.join(', ')} cannot be guaranteed completion). Note: An unsafe state is NOT necessarily an immediate deadlock—processes might still release resources early or finish without requesting their full Max claim—but the OS cannot guarantee deadlock avoidance.`;

    return {
      isSimulated: true,
      label: 'SIMULATED_ALGORITHM',
      isSafe,
      safeSequence,
      unfinishedProcesses,
      processNames,
      resourceNames,
      allocation: input.allocation.map((r) => [...r]),
      max: input.max.map((r) => [...r]),
      need,
      available: [...input.available],
      steps,
      explanation,
      ragData: buildRagData(processNames, resourceNames, input.allocation, need, input.available),
    };
  }

  public static evaluateRequest(input: BankersRequestInput): BankersRequestResult {
    const n = input.allocation.length;
    const m = input.available.length;
    const processNames = normalizeNames(input.processNames, n, 'P');
    const pName = processNames[input.processIndex];

    const baselineSafety = this.checkSafety({
      processNames: input.processNames,
      resourceNames: input.resourceNames,
      allocation: input.allocation,
      max: input.max,
      available: input.available,
    });

    const needOfP = baselineSafety.need[input.processIndex];
    if (!leqVector(input.request, needOfP)) {
      return {
        isSimulated: true,
        label: 'SIMULATED_ALGORITHM',
        granted: false,
        decision: 'DENIED_EXCEEDS_MAX_CLAIM',
        processName: pName,
        request: [...input.request],
        reason: `Request [${input.request.join(', ')}] by ${pName} exceeds its declared remaining Need [${needOfP.join(', ')}].`,
        safetyResult: baselineSafety,
      };
    }

    if (!leqVector(input.request, input.available)) {
      return {
        isSimulated: true,
        label: 'SIMULATED_ALGORITHM',
        granted: false,
        decision: 'MUST_WAIT_INSUFFICIENT_RESOURCES',
        processName: pName,
        request: [...input.request],
        reason: `Request [${input.request.join(', ')}] by ${pName} exceeds currently Available [${input.available.join(', ')}]. ${pName} must wait.`,
        safetyResult: baselineSafety,
      };
    }

    // Tentatively allocate
    const nextAvailable = subVectors(input.available, input.request);
    const nextAllocation = input.allocation.map((row, idx) =>
      idx === input.processIndex ? addVectors(row, input.request) : [...row]
    );

    const tentativeSafety = this.checkSafety({
      processNames: input.processNames,
      resourceNames: input.resourceNames,
      allocation: nextAllocation,
      max: input.max,
      available: nextAvailable,
    });

    if (tentativeSafety.isSafe) {
      return {
        isSimulated: true,
        label: 'SIMULATED_ALGORITHM',
        granted: true,
        decision: 'GRANTED',
        processName: pName,
        request: [...input.request],
        reason: `Request [${input.request.join(', ')}] granted to ${pName}. Resulting state remains SAFE with sequence <${tentativeSafety.safeSequence.join(' -> ')}>.`,
        safetyResult: tentativeSafety,
      };
    }

    return {
      isSimulated: true,
      label: 'SIMULATED_ALGORITHM',
      granted: false,
      decision: 'DENIED_UNSAFE_STATE',
      processName: pName,
      request: [...input.request],
      reason: `Request [${input.request.join(', ')}] by ${pName} DENIED: granting immediately leaves the system in an UNSAFE state. ${pName} must wait; original state restored.`,
      safetyResult: baselineSafety,
    };
  }

  public static detectDeadlock(input: DeadlockDetectInput): DeadlockDetectionResult {
    const n = input.allocation.length;
    const m = input.available.length;
    const processNames = normalizeNames(input.processNames, n, 'P');
    const resourceNames = normalizeNames(input.resourceNames, m, 'R');

    const totalInstances = resourceNames.map((_, j) => {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += input.allocation[i][j];
      return input.available[j] + sum;
    });

    const isSingleInstanceSystem = totalInstances.every((t) => t === 1);

    // Multi-instance Matrix Reduction Algorithm
    let work = [...input.available];
    const finish = input.allocation.map((row) => row.every((v) => v === 0));
    const safeReductionOrder: string[] = [];
    const steps: SafetyStep[] = [];

    processNames.forEach((name, idx) => {
      if (finish[idx]) {
        safeReductionOrder.push(name);
      }
    });

    let stepNum = 1;
    let progress = true;
    while (progress) {
      progress = false;
      const checkedCandidates: SafetyStep['checkedCandidates'] = [];
      let chosenIdx: number | null = null;

      for (let i = 0; i < n; i++) {
        if (finish[i]) continue;
        const canSatisfy = leqVector(input.request[i], work);
        checkedCandidates.push({
          processName: processNames[i],
          eligible: canSatisfy,
          reason: canSatisfy
            ? `Request [${input.request[i].join(', ')}] <= Work [${work.join(', ')}]`
            : `Request [${input.request[i].join(', ')}] > Work [${work.join(', ')}]`,
        });
        if (canSatisfy && chosenIdx === null) {
          chosenIdx = i;
        }
      }

      if (chosenIdx !== null) {
        progress = true;
        const workBefore = [...work];
        const workAfter = addVectors(work, input.allocation[chosenIdx]);
        work = workAfter;
        finish[chosenIdx] = true;
        safeReductionOrder.push(processNames[chosenIdx]);

        steps.push({
          stepNumber: stepNum++,
          selectedProcessIndex: chosenIdx,
          selectedProcessName: processNames[chosenIdx],
          workBefore,
          workAfter,
          needVector: [...input.request[chosenIdx]],
          allocationVector: [...input.allocation[chosenIdx]],
          checkedCandidates,
          description: `${processNames[chosenIdx]}'s request can be satisfied; reducing matrix and reclaiming Allocation [${input.allocation[chosenIdx].join(', ')}].`,
        });
      } else if (finish.some((f) => !f)) {
        steps.push({
          stepNumber: stepNum++,
          selectedProcessIndex: null,
          selectedProcessName: null,
          workBefore: [...work],
          workAfter: [...work],
          needVector: null,
          allocationVector: null,
          checkedCandidates,
          description: `No remaining process has Request <= Work [${work.join(', ')}]. Unreduced processes are DEADLOCKED.`,
        });
      }
    }

    const deadlockedProcesses = processNames.filter((_, idx) => !finish[idx]);
    const deadlockDetected = deadlockedProcesses.length > 0;

    // Wait-For Graph edges (P_i -> P_k if P_i requests R_j held by P_k)
    const waitForEdges: Array<{ from: string; to: string; resource: string }> = [];
    const adj = new Map<string, string[]>();
    processNames.forEach((p) => adj.set(p, []));

    for (let i = 0; i < n; i++) {
      for (let j = 0; j < m; j++) {
        if (input.request[i][j] > 0) {
          for (let k = 0; k < n; k++) {
            if (i !== k && input.allocation[k][j] > 0) {
              waitForEdges.push({
                from: processNames[i],
                to: processNames[k],
                resource: resourceNames[j],
              });
              adj.get(processNames[i])?.push(processNames[k]);
            }
          }
        }
      }
    }

    // DFS cycle detection in Wait-For Graph
    const color = new Map<string, 0 | 1 | 2>(); // 0=white, 1=gray, 2=black
    processNames.forEach((p) => color.set(p, 0));
    const stack: string[] = [];
    const cycles: string[][] = [];

    const dfs = (u: string) => {
      color.set(u, 1);
      stack.push(u);
      for (const v of adj.get(u) || []) {
        const c = color.get(v) ?? 0;
        if (c === 1) {
          const idx = stack.indexOf(v);
          if (idx !== -1) {
            cycles.push([...stack.slice(idx), v]);
          }
        } else if (c === 0) {
          dfs(v);
        }
      }
      stack.pop();
      color.set(u, 2);
    };

    for (const p of processNames) {
      if (color.get(p) === 0) dfs(p);
    }

    const detectionMethod = isSingleInstanceSystem
      ? 'WAIT_FOR_GRAPH_CYCLE'
      : 'MULTI_INSTANCE_MATRIX_REDUCTION';

    const deadlockedSet = new Set(deadlockedProcesses);
    const explanation = deadlockDetected
      ? `Deadlock detected via ${
          isSingleInstanceSystem ? 'Wait-For Graph cycle detection' : 'Multi-instance matrix reduction'
        }! Deadlocked processes: ${deadlockedProcesses.join(', ')}.${
          cycles.length > 0 ? ` Cycle: ${cycles[0].join(' -> ')}.` : ''
        }`
      : `No deadlock detected. All processes reduced cleanly in order: <${safeReductionOrder.join(' -> ')}>.`;

    return {
      isSimulated: true,
      label: 'SIMULATED_ALGORITHM',
      deadlockDetected,
      detectionMethod,
      isSingleInstanceSystem,
      deadlockedProcesses,
      safeReductionOrder,
      processNames,
      resourceNames,
      totalInstances,
      available: [...input.available],
      allocation: input.allocation.map((r) => [...r]),
      request: input.request.map((r) => [...r]),
      waitForEdges,
      cycles,
      steps,
      explanation,
      ragData: buildRagData(
        processNames,
        resourceNames,
        input.allocation,
        input.request,
        input.available,
        deadlockedSet
      ),
    };
  }
}

