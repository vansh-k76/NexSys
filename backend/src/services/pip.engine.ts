import { PipSimulationInput } from '../validators/mlfq.validator.js';

export type PipThreadState = 'READY' | 'RUNNING' | 'BLOCKED' | 'NOT_ARRIVED' | 'TERMINATED';

export interface PipThread {
  id: 'TL' | 'TM' | 'TH';
  name: string;
  basePriority: number;
  effectivePriority: number;
  arrivalTime: number;
  totalBurst: number;
  remainingBurst: number;
  criticalStart: number;
  criticalDuration: number;
  criticalRemaining: number;
  enteredCritical: boolean;
  finishedCritical: boolean;
  state: PipThreadState;
  startTime: number;
  completionTime: number;
  blockedStart: number;
  totalBlockedTime: number;
}

export interface PipGanttSegment {
  threadId: 'TL' | 'TM' | 'TH' | 'IDLE';
  threadName: string;
  start: number;
  end: number;
  duration: number;
  effectivePriority: number;
  state: 'NORMAL_EXEC' | 'CRITICAL_SECTION' | 'BLOCKED_MUTEX' | 'IDLE';
}

export interface PipTimelineSnapshot {
  time: number;
  runningThread: string;
  runningPriority: number;
  mutexLocked: boolean;
  mutexHolder: string | null;
  mutexWaiters: string[];
  threads: Array<{
    id: string;
    name: string;
    basePriority: number;
    effectivePriority: number;
    state: PipThreadState;
    inCritical: boolean;
  }>;
  event: string;
  description: string;
}

export interface PipSimulationResult {
  enablePriorityInheritance: boolean;
  protocolName: string;
  gantt: PipGanttSegment[];
  timeline: PipTimelineSnapshot[];
  metrics: {
    highPriorityBlockingTime: number;
    highPriorityCompletionTime: number;
    totalSimulationTime: number;
    priorityInversionOccurred: boolean;
    priorityInversionDuration: number;
    contextSwitches: number;
    efficiencyGainPercent?: number;
  };
  posixCodeSnippet: string;
  explanation: string[];
}

export class PipEngine {
  public static simulate(input: PipSimulationInput): PipSimulationResult {
    const pip = input.enablePriorityInheritance;

    // TL: Low Priority (Base = 1)
    // TM: Medium Priority (Base = 5)
    // TH: High Priority (Base = 10)
    const TL: PipThread = {
      id: 'TL',
      name: 'TL (Low Priority)',
      basePriority: 1,
      effectivePriority: 1,
      arrivalTime: input.lowPriorityArrivalTime,
      totalBurst: input.lowPriorityBurstTime,
      remainingBurst: input.lowPriorityBurstTime,
      criticalStart: input.lowPriorityCriticalStart,
      criticalDuration: input.lowPriorityCriticalDuration,
      criticalRemaining: input.lowPriorityCriticalDuration,
      enteredCritical: false,
      finishedCritical: false,
      state: 'NOT_ARRIVED',
      startTime: -1,
      completionTime: -1,
      blockedStart: -1,
      totalBlockedTime: 0,
    };

    const TM: PipThread = {
      id: 'TM',
      name: 'TM (Med Priority)',
      basePriority: 5,
      effectivePriority: 5,
      arrivalTime: input.medPriorityArrivalTime,
      totalBurst: input.medPriorityBurstTime,
      remainingBurst: input.medPriorityBurstTime,
      criticalStart: -1,
      criticalDuration: 0,
      criticalRemaining: 0,
      enteredCritical: false,
      finishedCritical: false,
      state: 'NOT_ARRIVED',
      startTime: -1,
      completionTime: -1,
      blockedStart: -1,
      totalBlockedTime: 0,
    };

    const TH: PipThread = {
      id: 'TH',
      name: 'TH (High Priority)',
      basePriority: 10,
      effectivePriority: 10,
      arrivalTime: input.highPriorityArrivalTime,
      totalBurst: input.highPriorityBurstTime,
      remainingBurst: input.highPriorityBurstTime,
      criticalStart: 0, // Requests mutex immediately
      criticalDuration: input.highPriorityCriticalDuration,
      criticalRemaining: input.highPriorityCriticalDuration,
      enteredCritical: false,
      finishedCritical: false,
      state: 'NOT_ARRIVED',
      startTime: -1,
      completionTime: -1,
      blockedStart: -1,
      totalBlockedTime: 0,
    };

    let mutexHolder: PipThread | null = null;
    let mutexWaiters: PipThread[] = [];

    const gantt: PipGanttSegment[] = [];
    const timeline: PipTimelineSnapshot[] = [];
    let currentTime = 0;
    const maxTime = 100;
    let priorityInversionTicks = 0;
    let contextSwitches = 0;
    let lastRunningId = '';

    while (currentTime < maxTime) {
      // Check arrivals
      if (currentTime >= TL.arrivalTime && TL.state === 'NOT_ARRIVED') TL.state = 'READY';
      if (currentTime >= TM.arrivalTime && TM.state === 'NOT_ARRIVED') TM.state = 'READY';
      if (currentTime >= TH.arrivalTime && TH.state === 'NOT_ARRIVED') TH.state = 'READY';

      const allDone =
        TL.remainingBurst <= 0 && TM.remainingBurst <= 0 && TH.remainingBurst <= 0;
      if (allDone) break;

      // TH checks if it needs mutex
      if (TH.state === 'READY' && !TH.enteredCritical) {
        if (mutexHolder !== null && mutexHolder !== TH) {
          // Mutex is held by someone else!
          TH.state = 'BLOCKED';
          if (TH.blockedStart === -1) TH.blockedStart = currentTime;
          if (!mutexWaiters.includes(TH)) mutexWaiters.push(TH);

          // PRIORITY INHERITANCE PROTOCOL LOGIC:
          if (pip) {
            // Holder inherits TH's priority!
            mutexHolder.effectivePriority = Math.max(mutexHolder.effectivePriority, TH.effectivePriority);
          }
        }
      }

      // Check if TL wants to acquire mutex
      const tlProgress = TL.totalBurst - TL.remainingBurst;
      if (
        (TL.state === 'READY' || TL.state === 'RUNNING') &&
        tlProgress >= TL.criticalStart &&
        !TL.enteredCritical &&
        !TL.finishedCritical
      ) {
        if (mutexHolder === null) {
          mutexHolder = TL;
          TL.enteredCritical = true;
        }
      }

      // Candidate threads ready to run
      const candidates: PipThread[] = [];
      if (TL.state === 'READY' || TL.state === 'RUNNING') candidates.push(TL);
      if (TM.state === 'READY' || TM.state === 'RUNNING') candidates.push(TM);
      if (TH.state === 'READY' || TH.state === 'RUNNING') candidates.push(TH);

      // Sort by effective priority descending
      candidates.sort((a, b) => b.effectivePriority - a.effectivePriority);

      let chosen: PipThread | null = candidates[0] || null;

      // Track Priority Inversion:
      // Inversion happens when TH is BLOCKED waiting for mutex held by TL, but TM (medium priority) is running!
      if (!pip && TH.state === 'BLOCKED' && chosen === TM) {
        priorityInversionTicks++;
      }

      const snapRunning = chosen ? chosen.id : 'IDLE';
      const snapPrio = chosen ? chosen.effectivePriority : 0;

      if (snapRunning !== lastRunningId && lastRunningId !== '') {
        contextSwitches++;
      }
      lastRunningId = snapRunning;

      // Record snapshot
      timeline.push({
        time: currentTime,
        runningThread: snapRunning,
        runningPriority: snapPrio,
        mutexLocked: mutexHolder !== null,
        mutexHolder: mutexHolder ? mutexHolder.id : null,
        mutexWaiters: mutexWaiters.map((w) => w.id),
        threads: [
          {
            id: 'TL',
            name: TL.name,
            basePriority: TL.basePriority,
            effectivePriority: TL.effectivePriority,
            state: TL.remainingBurst <= 0 ? 'TERMINATED' : TL.state,
            inCritical: TL.enteredCritical && !TL.finishedCritical,
          },
          {
            id: 'TM',
            name: TM.name,
            basePriority: TM.basePriority,
            effectivePriority: TM.effectivePriority,
            state: TM.remainingBurst <= 0 ? 'TERMINATED' : TM.state,
            inCritical: false,
          },
          {
            id: 'TH',
            name: TH.name,
            basePriority: TH.basePriority,
            effectivePriority: TH.effectivePriority,
            state: TH.remainingBurst <= 0 ? 'TERMINATED' : TH.state,
            inCritical: TH.enteredCritical && !TH.finishedCritical,
          },
        ],
        event:
          chosen === null
            ? 'IDLE'
            : !pip && TH.state === 'BLOCKED' && chosen === TM
            ? 'PRIORITY_INVERSION_ACTIVE'
            : pip && chosen === TL && TL.effectivePriority > TL.basePriority
            ? 'PRIORITY_INHERITANCE_BOOST'
            : 'NORMAL_DISPATCH',
        description:
          chosen === null
            ? 'CPU Idle'
            : !pip && TH.state === 'BLOCKED' && chosen === TM
            ? `PRIORITY INVERSION: TM (Pri ${TM.basePriority}) preempts TL, starving TH (Pri 10)!`
            : pip && chosen === TL && TL.effectivePriority > TL.basePriority
            ? `PRIORITY INHERITANCE: TL boosted to Pri ${TL.effectivePriority} to release Mutex quickly!`
            : `${chosen.name} executing (Pri ${chosen.effectivePriority})`,
      });

      // Advance by 1 unit
      if (chosen === null) {
        const last = gantt[gantt.length - 1];
        if (last && last.threadId === 'IDLE' && last.end === currentTime) {
          last.end = currentTime + 1;
          last.duration++;
        } else {
          gantt.push({
            threadId: 'IDLE',
            threadName: 'IDLE',
            start: currentTime,
            end: currentTime + 1,
            duration: 1,
            effectivePriority: 0,
            state: 'IDLE',
          });
        }
      } else {
        if (chosen.startTime === -1) chosen.startTime = currentTime;
        chosen.remainingBurst -= 1;

        const isCrit = chosen.enteredCritical && !chosen.finishedCritical;
        if (isCrit) {
          chosen.criticalRemaining -= 1;
          if (chosen.criticalRemaining <= 0) {
            // Critical section done -> Release Mutex
            chosen.finishedCritical = true;
            mutexHolder = null;

            // Priority drops back to base priority!
            chosen.effectivePriority = chosen.basePriority;

            // Unblock next waiter (TH)
            if (mutexWaiters.length > 0) {
              const next = mutexWaiters.shift()!;
              next.state = 'READY';
              next.enteredCritical = true;
              mutexHolder = next;
              if (next.blockedStart !== -1) {
                next.totalBlockedTime += currentTime + 1 - next.blockedStart;
              }
            }
          }
        }

        const segState = isCrit ? 'CRITICAL_SECTION' : 'NORMAL_EXEC';
        const last = gantt[gantt.length - 1];
        if (
          last &&
          last.threadId === chosen.id &&
          last.effectivePriority === chosen.effectivePriority &&
          last.state === segState &&
          last.end === currentTime
        ) {
          last.end = currentTime + 1;
          last.duration++;
        } else {
          gantt.push({
            threadId: chosen.id,
            threadName: chosen.name,
            start: currentTime,
            end: currentTime + 1,
            duration: 1,
            effectivePriority: chosen.effectivePriority,
            state: segState,
          });
        }

        if (chosen.remainingBurst <= 0) {
          chosen.completionTime = currentTime + 1;
          chosen.state = 'TERMINATED';
        }
      }

      currentTime++;
    }

    const posixCodeSnippet = `// POSIX Priority Inheritance Configuration
pthread_mutexattr_t mutex_attr;
pthread_mutexattr_init(&mutex_attr);

// Set Mutex protocol to PTHREAD_PRIO_INHERIT (Synopsis Section 3.4 & 5.3)
#if defined(PTHREAD_PRIO_INHERIT)
int ret = pthread_mutexattr_setprotocol(&mutex_attr, PTHREAD_PRIO_INHERIT);
if (ret == 0) {
    printf("[PIP Wrapper] Successfully initialized Priority Inheritance Mutex.\\n");
} else {
    perror("pthread_mutexattr_setprotocol failed");
}
#endif

pthread_mutex_t shared_mutex;
pthread_mutex_init(&shared_mutex, &mutex_attr);
pthread_mutexattr_destroy(&mutex_attr);`;

    const explanation = pip
      ? [
          'Under Priority Inheritance Protocol (PIP), when high-priority task TH requests the mutex held by low-priority task TL, TL temporarily inherits TH\'s priority (raised from 1 to 10).',
          'Medium-priority task TM (priority 5) cannot preempt TL while TL holds the mutex because TL\'s effective priority is 10.',
          'TL finishes its critical section promptly, releases the mutex, and its priority drops back to 1. TH unblocks immediately and executes with minimal delay.',
          'Priority Inversion is completely eliminated, meeting hard real-time deadlines.',
        ]
      : [
          'WITHOUT Priority Inheritance (Standard Mutex): Low-priority task TL acquires mutex M1 at t=0.',
          'Medium-priority task TM arrives and preempts TL at t=3 because TM does not need the mutex and has higher priority (5 > 1).',
          'High-priority task TH arrives at t=4, requests mutex M1, and blocks because TL holds it.',
          'CRITICAL BUG (Unbounded Priority Inversion): The CPU scheduler runs TM because TM is ready and has higher priority than TL (5 > 1).',
          'TH (priority 10) is blocked waiting for TM to finish, even though TM has NOTHING to do with the shared mutex! This is the classic Mars Pathfinder bug.',
        ];

    return {
      enablePriorityInheritance: pip,
      protocolName: pip ? 'POSIX PTHREAD_PRIO_INHERIT' : 'Standard Mutex (Priority Inversion Bug)',
      gantt,
      timeline,
      metrics: {
        highPriorityBlockingTime: TH.totalBlockedTime,
        highPriorityCompletionTime: TH.completionTime,
        totalSimulationTime: currentTime,
        priorityInversionOccurred: priorityInversionTicks > 0,
        priorityInversionDuration: priorityInversionTicks,
        contextSwitches,
      },
      posixCodeSnippet,
      explanation,
    };
  }

  public static compareBoth(input: PipSimulationInput): {
    withoutPip: PipSimulationResult;
    withPip: PipSimulationResult;
    latencyReductionPercent: number;
  } {
    const withoutPip = this.simulate({ ...input, enablePriorityInheritance: false });
    const withPip = this.simulate({ ...input, enablePriorityInheritance: true });

    const delayWithout = withoutPip.metrics.highPriorityCompletionTime - input.highPriorityArrivalTime;
    const delayWith = withPip.metrics.highPriorityCompletionTime - input.highPriorityArrivalTime;
    const latencyReductionPercent =
      delayWithout > 0 ? Math.round(((delayWithout - delayWith) / delayWithout) * 100) : 0;

    return {
      withoutPip,
      withPip,
      latencyReductionPercent,
    };
  }
}
