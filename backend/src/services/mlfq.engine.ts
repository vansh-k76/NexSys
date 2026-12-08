import { MlfqProcessInput, QueueAlgorithm, SimulateMlfqInput } from '../validators/mlfq.validator.js';

export interface MlfqGanttSegment {
  processId: string;
  processName: string;
  queueLevel: number; // 0, 1, 2, 3 (-1 for IDLE)
  queueAlgorithm: QueueAlgorithm | 'IDLE';
  start: number;
  end: number;
  duration: number;
  isIdle: boolean;
}

export interface MlfqQueueItem {
  id: string;
  name: string;
  remainingBurst: number;
  timeSpentInCurrentQueue: number;
  waitingTimeInCurrentQueue: number;
  currentQueue: number;
  priority: number;
  isIoBound?: boolean;
}

export interface MlfqQueueSnapshot {
  time: number;
  event: string;
  runningProcessId: string;
  runningProcessName: string;
  runningQueueLevel: number;
  runningQueueAlgorithm: QueueAlgorithm | 'IDLE';
  q0: MlfqQueueItem[];
  q1: MlfqQueueItem[];
  q2: MlfqQueueItem[];
  q3: MlfqQueueItem[];
  queues: MlfqQueueItem[][];
  details: string;
}

export interface MlfqProcessMetrics {
  id: string;
  name: string;
  arrivalTime: number;
  burstTime: number;
  priority: number;
  startTime: number;
  completionTime: number;
  turnaroundTime: number;
  waitingTime: number;
  responseTime: number;
  demotions: number;
  promotions: number;
  finalQueue: number;
}

export interface MlfqAggregateMetrics {
  avgTurnaroundTime: number;
  avgWaitingTime: number;
  avgResponseTime: number;
  totalTime: number;
  idleTime: number;
  contextSwitches: number;
  totalDemotions: number;
  totalPromotions: number;
  cpuUtilizationPercent: number;
  throughput: number;
}

export interface MlfqSimulationResult {
  algorithm: 'MLFQ';
  queueAlgorithms: QueueAlgorithm[];
  queueQuanta: number[];
  agingThreshold: number;
  isSimulated: true;
  label: 'REAL_TIME_MLFQ_SCHEDULER';
  gantt: MlfqGanttSegment[];
  processes: MlfqProcessMetrics[];
  timeline: MlfqQueueSnapshot[];
  metrics: MlfqAggregateMetrics;
  eventsLog: Array<{
    time: number;
    type: 'ARRIVAL' | 'DISPATCH' | 'PREEMPTION' | 'DEMOTION' | 'AGING_PROMOTION' | 'COMPLETION';
    processId: string;
    message: string;
  }>;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

interface InternalProc {
  id: string;
  name: string;
  arrivalTime: number;
  burstTime: number;
  priority: number;
  remainingBurst: number;
  originalIndex: number;
  isIoBound: boolean;
  currentQueue: number; // 0..3
  allotmentUsedInQueue: number;
  waitingInCurrentQueue: number;
  firstStartTime: number;
  completionTime: number;
  demotions: number;
  promotions: number;
  finished: boolean;
}

export class MlfqEngine {
  public static simulate(input: SimulateMlfqInput): MlfqSimulationResult {
    const queueAlgorithms: QueueAlgorithm[] = input.queueAlgorithms || ['RR', 'RR', 'RR', 'FCFS'];
    const numQueues = Math.max(2, Math.min(6, queueAlgorithms.length));
    const queueQuanta = input.queueQuanta || [2, 4, 8, 16];
    while (queueQuanta.length < numQueues) {
      queueQuanta.push((queueQuanta[queueQuanta.length - 1] || 8) * 2);
    }
    const agingThreshold = input.agingThreshold || 20;

    const procs: InternalProc[] = input.processes.map((p, idx) => ({
      id: p.id,
      name: p.name || p.id,
      arrivalTime: p.arrivalTime,
      burstTime: p.burstTime,
      priority: p.priority ?? 1,
      remainingBurst: p.burstTime,
      originalIndex: idx,
      isIoBound: !!p.isIoBound,
      currentQueue: 0,
      allotmentUsedInQueue: 0,
      waitingInCurrentQueue: 0,
      firstStartTime: -1,
      completionTime: 0,
      demotions: 0,
      promotions: 0,
      finished: false,
    }));

    const n = procs.length;
    let completedCount = 0;
    let currentTime = 0;

    // N Queues dynamically (Q0 up to Q_{numQueues - 1})
    const queues: number[][] = Array.from({ length: numQueues }, () => []);
    const gantt: MlfqGanttSegment[] = [];
    const timeline: MlfqQueueSnapshot[] = [];
    const eventsLog: MlfqSimulationResult['eventsLog'] = [];

    const order = procs.map((_, idx) => idx).sort((a, b) => {
      return procs[a].arrivalTime - procs[b].arrivalTime || procs[a].originalIndex - procs[b].originalIndex;
    });
    let arrivalIndex = 0;

    const snapshotQueues = (
      time: number,
      event: string,
      runningId: string,
      runningName: string,
      runningQ: number,
      runningAlgo: QueueAlgorithm | 'IDLE',
      details: string
    ) => {
      const mapItem = (idx: number): MlfqQueueItem => ({
        id: procs[idx].id,
        name: procs[idx].name,
        remainingBurst: procs[idx].remainingBurst,
        timeSpentInCurrentQueue: procs[idx].allotmentUsedInQueue,
        waitingTimeInCurrentQueue: procs[idx].waitingInCurrentQueue,
        currentQueue: procs[idx].currentQueue,
        priority: procs[idx].priority,
        isIoBound: procs[idx].isIoBound,
      });

      const queueItemsList = queues.map((q) => q.map(mapItem));

      timeline.push({
        time,
        event,
        runningProcessId: runningId,
        runningProcessName: runningName,
        runningQueueLevel: runningQ,
        runningQueueAlgorithm: runningAlgo,
        q0: queueItemsList[0] || [],
        q1: queueItemsList[1] || [],
        q2: queueItemsList[2] || [],
        q3: queueItemsList[3] || [],
        queues: queueItemsList,
        details,
      });
    };

    const enqueueArrivals = (targetTime: number) => {
      while (arrivalIndex < n && procs[order[arrivalIndex]].arrivalTime <= targetTime) {
        const pIdx = order[arrivalIndex++];
        procs[pIdx].currentQueue = 0;
        procs[pIdx].allotmentUsedInQueue = 0;
        procs[pIdx].waitingInCurrentQueue = 0;
        queues[0].push(pIdx);
        eventsLog.push({
          time: procs[pIdx].arrivalTime,
          type: 'ARRIVAL',
          processId: procs[pIdx].id,
          message: `Process ${procs[pIdx].name} arrived -> enqueued into Q0 [${queueAlgorithms[0]}]`,
        });
      }
    };

    const applyAging = (stepTime: number, runningIdx: number | null) => {
      for (let q = 1; q < numQueues; q++) {
        const remainingQueue: number[] = [];
        for (const idx of queues[q]) {
          if (idx === runningIdx) {
            remainingQueue.push(idx);
            continue;
          }
          procs[idx].waitingInCurrentQueue += stepTime;
          if (procs[idx].waitingInCurrentQueue >= agingThreshold) {
            // Starvation Prevention: Promote to higher queue
            const newQ = Math.max(0, q - 1);
            procs[idx].currentQueue = newQ;
            procs[idx].allotmentUsedInQueue = 0;
            procs[idx].waitingInCurrentQueue = 0;
            procs[idx].promotions++;
            queues[newQ].push(idx);

            eventsLog.push({
              time: currentTime,
              type: 'AGING_PROMOTION',
              processId: procs[idx].id,
              message: `Starvation Prevention: ${procs[idx].name} waited ${agingThreshold} units -> Promoted from Q${q} to Q${newQ}`,
            });
          } else {
            remainingQueue.push(idx);
          }
        }
        queues[q] = remainingQueue;
      }
    };

    const appendSegment = (
      pid: string,
      pname: string,
      qLevel: number,
      qAlgo: QueueAlgorithm | 'IDLE',
      start: number,
      end: number,
      isIdle: boolean
    ) => {
      if (start >= end) return;
      const last = gantt[gantt.length - 1];
      if (
        last &&
        last.isIdle === isIdle &&
        last.processId === pid &&
        last.queueLevel === qLevel &&
        last.end === start
      ) {
        last.end = end;
        last.duration = last.end - last.start;
      } else {
        gantt.push({
          processId: pid,
          processName: pname,
          queueLevel: qLevel,
          queueAlgorithm: qAlgo,
          start,
          end,
          duration: end - start,
          isIdle,
        });
      }
    };

    enqueueArrivals(currentTime);

    while (completedCount < n) {
      // Find highest-priority non-empty queue (Q0 > Q1 > ... > Q_{numQueues - 1})
      let selectedQ = -1;
      for (let q = 0; q < numQueues; q++) {
        if (queues[q].length > 0) {
          selectedQ = q;
          break;
        }
      }

      if (selectedQ === -1) {
        // CPU is Idle until next process arrives
        const nextArrival = procs[order[arrivalIndex]].arrivalTime;
        appendSegment('IDLE', 'IDLE', -1, 'IDLE', currentTime, nextArrival, true);
        snapshotQueues(
          currentTime,
          'CPU_IDLE',
          'IDLE',
          'IDLE',
          -1,
          'IDLE',
          `CPU idle waiting for arrival at t=${nextArrival}`
        );
        currentTime = nextArrival;
        enqueueArrivals(currentTime);
        continue;
      }

      const currentAlgo = queueAlgorithms[selectedQ] || 'RR';

      // Pick next process from selectedQ based on its configured algorithm
      let chosenQueueIndex = 0;
      if (currentAlgo === 'SJF') {
        // Shortest remaining burst first
        let minBurst = Number.MAX_SAFE_INTEGER;
        for (let i = 0; i < queues[selectedQ].length; i++) {
          const pIdx = queues[selectedQ][i];
          if (procs[pIdx].remainingBurst < minBurst) {
            minBurst = procs[pIdx].remainingBurst;
            chosenQueueIndex = i;
          }
        }
      } else if (currentAlgo === 'PRIORITY') {
        // Highest priority (lowest number)
        let bestPriority = Number.MAX_SAFE_INTEGER;
        for (let i = 0; i < queues[selectedQ].length; i++) {
          const pIdx = queues[selectedQ][i];
          if (procs[pIdx].priority < bestPriority) {
            bestPriority = procs[pIdx].priority;
            chosenQueueIndex = i;
          }
        }
      } else {
        // RR and FCFS take the head of the arrival queue
        chosenQueueIndex = 0;
      }

      const chosenIdx = queues[selectedQ].splice(chosenQueueIndex, 1)[0];
      const chosenProc = procs[chosenIdx];

      if (chosenProc.firstStartTime === -1) {
        chosenProc.firstStartTime = currentTime;
      }

      snapshotQueues(
        currentTime,
        'DISPATCH',
        chosenProc.id,
        chosenProc.name,
        selectedQ,
        currentAlgo,
        `Dispatched ${chosenProc.name} from Q${selectedQ} [${currentAlgo}]`
      );

      eventsLog.push({
        time: currentTime,
        type: 'DISPATCH',
        processId: chosenProc.id,
        message: `Dispatched ${chosenProc.name} on CPU from Q${selectedQ} [${currentAlgo}]`,
      });

      // Compute how long this process can run
      let maxSlice = chosenProc.remainingBurst;
      if (currentAlgo === 'RR') {
        maxSlice = Math.min(maxSlice, (queueQuanta[selectedQ] || 2) - chosenProc.allotmentUsedInQueue);
      } else if (selectedQ < numQueues - 1 && (queueQuanta[selectedQ] || 0) > 0) {
        // If not the bottom queue, demotion quantum also applies to prevent starvation
        maxSlice = Math.min(maxSlice, queueQuanta[selectedQ] - chosenProc.allotmentUsedInQueue);
      }

      // Check preemption by an arrival into a higher-priority queue (if selectedQ > 0)
      let nextHighArrival = Number.MAX_SAFE_INTEGER;
      if (selectedQ > 0) {
        for (let i = arrivalIndex; i < n; i++) {
          const at = procs[order[i]].arrivalTime;
          if (at > currentTime) {
            nextHighArrival = at;
            break;
          }
        }
      }

      let runDuration = maxSlice;
      let preemptedByHigherArrival = false;

      if (nextHighArrival !== Number.MAX_SAFE_INTEGER && nextHighArrival < currentTime + runDuration) {
        runDuration = nextHighArrival - currentTime;
        preemptedByHigherArrival = true;
      }

      const segmentStart = currentTime;
      const segmentEnd = currentTime + runDuration;
      appendSegment(chosenProc.id, chosenProc.name, selectedQ, currentAlgo, segmentStart, segmentEnd, false);

      chosenProc.remainingBurst -= runDuration;
      chosenProc.allotmentUsedInQueue += runDuration;
      currentTime = segmentEnd;

      // Update wait time for other processes and apply aging
      applyAging(runDuration, chosenIdx);
      // Enqueue new arrivals
      enqueueArrivals(currentTime);

      if (chosenProc.remainingBurst === 0) {
        // Finished
        chosenProc.completionTime = currentTime;
        chosenProc.finished = true;
        completedCount++;

        eventsLog.push({
          time: currentTime,
          type: 'COMPLETION',
          processId: chosenProc.id,
          message: `Process ${chosenProc.name} completed execution at t=${currentTime}`,
        });

        snapshotQueues(
          currentTime,
          'COMPLETION',
          chosenProc.id,
          chosenProc.name,
          selectedQ,
          currentAlgo,
          `${chosenProc.name} completed execution`
        );
      } else if (preemptedByHigherArrival) {
        // Put back at head of same queue
        queues[selectedQ].unshift(chosenIdx);
        eventsLog.push({
          time: currentTime,
          type: 'PREEMPTION',
          processId: chosenProc.id,
          message: `${chosenProc.name} preempted by newly arrived higher-priority task in Q0`,
        });
      } else if (
        (currentAlgo === 'RR' || selectedQ < numQueues - 1) &&
        chosenProc.allotmentUsedInQueue >= (queueQuanta[selectedQ] || 2)
      ) {
        // Quantum exhausted -> Demote to lower queue
        chosenProc.allotmentUsedInQueue = 0;
        chosenProc.waitingInCurrentQueue = 0;
        const nextQ = Math.min(numQueues - 1, selectedQ + 1);
        if (nextQ !== selectedQ) {
          chosenProc.currentQueue = nextQ;
          chosenProc.demotions++;
          queues[nextQ].push(chosenIdx);

          eventsLog.push({
            time: currentTime,
            type: 'DEMOTION',
            processId: chosenProc.id,
            message: `Quantum exhausted in Q${selectedQ} (${queueQuanta[selectedQ]} units) -> Demoted ${chosenProc.name} to Q${nextQ} [${queueAlgorithms[nextQ]}]`,
          });

          snapshotQueues(
            currentTime,
            'DEMOTION',
            chosenProc.id,
            chosenProc.name,
            nextQ,
            queueAlgorithms[nextQ],
            `${chosenProc.name} demoted to Q${nextQ} [${queueAlgorithms[nextQ]}] after quantum exhaustion`
          );
        } else {
          // Bottom queue (e.g. FCFS or RR), re-queue at tail
          queues[numQueues - 1].push(chosenIdx);
        }
      } else {
        // Still has time or running FCFS
        queues[selectedQ].push(chosenIdx);
      }
    }

    // Calculate process metrics
    let sumTat = 0;
    let sumWt = 0;
    let sumRt = 0;
    let totalBurst = 0;
    let totalDemotions = 0;
    let totalPromotions = 0;

    const processMetrics: MlfqProcessMetrics[] = procs.map((p) => {
      const ct = p.completionTime;
      const tat = ct - p.arrivalTime;
      const wt = tat - p.burstTime;
      const rt = p.firstStartTime - p.arrivalTime;

      sumTat += tat;
      sumWt += wt;
      sumRt += rt;
      totalBurst += p.burstTime;
      totalDemotions += p.demotions;
      totalPromotions += p.promotions;

      return {
        id: p.id,
        name: p.name,
        arrivalTime: p.arrivalTime,
        burstTime: p.burstTime,
        priority: p.priority,
        startTime: p.firstStartTime,
        completionTime: ct,
        turnaroundTime: tat,
        waitingTime: wt,
        responseTime: rt,
        demotions: p.demotions,
        promotions: p.promotions,
        finalQueue: p.currentQueue,
      };
    });

    const totalTime = Math.max(...procs.map((p) => p.completionTime), 0);
    const idleTime = gantt.reduce((acc, seg) => acc + (seg.isIdle ? seg.duration : 0), 0);

    let contextSwitches = 0;
    let prevPid = '';
    for (const seg of gantt) {
      if (seg.isIdle) continue;
      if (prevPid && prevPid !== seg.processId) {
        contextSwitches++;
      }
      prevPid = seg.processId;
    }

    return {
      algorithm: 'MLFQ',
      queueAlgorithms,
      queueQuanta,
      agingThreshold,
      isSimulated: true,
      label: 'REAL_TIME_MLFQ_SCHEDULER',
      gantt,
      processes: processMetrics,
      timeline,
      eventsLog,
      metrics: {
        avgTurnaroundTime: round2(sumTat / n),
        avgWaitingTime: round2(sumWt / n),
        avgResponseTime: round2(sumRt / n),
        totalTime,
        idleTime,
        contextSwitches,
        totalDemotions,
        totalPromotions,
        cpuUtilizationPercent: totalTime > 0 ? round2((totalBurst / totalTime) * 100) : 0,
        throughput: totalTime > 0 ? round4(n / totalTime) : 0,
      },
    };
  }
}
