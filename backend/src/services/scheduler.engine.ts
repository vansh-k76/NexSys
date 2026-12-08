import { ProcessSpecInput, SCHEDULING_ALGORITHMS, SchedulingAlgorithm } from '../validators/scheduling.validator.js';

export interface GanttSegment {
  processId: string;
  processName: string;
  start: number;
  end: number;
  duration: number;
  isIdle: boolean;
}

export interface ReadyQueueSnapshot {
  time: number;
  event: string;
  runningProcessId: string;
  readyQueue: string[];
}

export interface ProcessScheduleMetrics {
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
}

export interface ScheduleAggregateMetrics {
  avgTurnaroundTime: number;
  avgWaitingTime: number;
  avgResponseTime: number;
  totalTime: number;
  idleTime: number;
  contextSwitches: number;
  cpuUtilizationPercent: number;
  throughput: number;
}

export interface ScheduleSimulationResult {
  algorithm: SchedulingAlgorithm;
  timeQuantum: number | null;
  isSimulated: true;
  label: 'SIMULATED_ALGORITHM';
  gantt: GanttSegment[];
  processes: ProcessScheduleMetrics[];
  timeline: ReadyQueueSnapshot[];
  metrics: ScheduleAggregateMetrics;
}

interface NormalizedProc {
  id: string;
  name: string;
  arrivalTime: number;
  burstTime: number;
  priority: number;
  originalIndex: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function appendGantt(
  gantt: GanttSegment[],
  processId: string,
  processName: string,
  start: number,
  end: number,
  isIdle: boolean
): void {
  if (start >= end) return;
  const last = gantt[gantt.length - 1];
  if (last && last.isIdle === isIdle && last.processId === processId && last.end === start) {
    last.end = end;
    last.duration = last.end - last.start;
  } else {
    gantt.push({
      processId,
      processName,
      start,
      end,
      duration: end - start,
      isIdle,
    });
  }
}

export class SchedulerEngine {
  public static simulate(
    algorithm: SchedulingAlgorithm,
    inputProcesses: ProcessSpecInput[],
    timeQuantum = 2
  ): ScheduleSimulationResult {
    if (!inputProcesses.length) {
      throw new Error('At least one process is required for scheduling');
    }
    if (algorithm === 'RR' && timeQuantum < 1) {
      throw new Error('Round Robin time quantum must be >= 1');
    }

    const procs: NormalizedProc[] = inputProcesses.map((p, idx) => ({
      id: p.id,
      name: p.name || p.id,
      arrivalTime: p.arrivalTime,
      burstTime: p.burstTime,
      priority: p.priority ?? 1,
      originalIndex: idx,
    }));

    const n = procs.length;
    const remaining = procs.map((p) => p.burstTime);
    const firstStart = new Array<number>(n).fill(-1);
    const completion = new Array<number>(n).fill(0);
    const done = new Array<boolean>(n).fill(false);

    const gantt: GanttSegment[] = [];
    const timeline: ReadyQueueSnapshot[] = [];

    if (algorithm === 'FCFS' || algorithm === 'SJF' || algorithm === 'PRIORITY_NP') {
      let completed = 0;
      let currentTime = 0;

      while (completed < n) {
        const ready: number[] = [];
        for (let i = 0; i < n; i++) {
          if (!done[i] && procs[i].arrivalTime <= currentTime) {
            ready.push(i);
          }
        }

        if (ready.length === 0) {
          let nextAt = Number.MAX_SAFE_INTEGER;
          for (let i = 0; i < n; i++) {
            if (!done[i]) nextAt = Math.min(nextAt, procs[i].arrivalTime);
          }
          appendGantt(gantt, 'IDLE', 'IDLE', currentTime, nextAt, true);
          timeline.push({ time: currentTime, event: 'CPU_IDLE', runningProcessId: 'IDLE', readyQueue: [] });
          currentTime = nextAt;
          continue;
        }

        ready.sort((a, b) => {
          if (algorithm === 'FCFS') {
            return procs[a].arrivalTime - procs[b].arrivalTime || procs[a].originalIndex - procs[b].originalIndex;
          }
          if (algorithm === 'SJF') {
            return (
              procs[a].burstTime - procs[b].burstTime ||
              procs[a].arrivalTime - procs[b].arrivalTime ||
              procs[a].originalIndex - procs[b].originalIndex
            );
          }
          return (
            procs[a].priority - procs[b].priority ||
            procs[a].arrivalTime - procs[b].arrivalTime ||
            procs[a].originalIndex - procs[b].originalIndex
          );
        });

        const chosen = ready[0];
        timeline.push({
          time: currentTime,
          event: 'DISPATCH',
          runningProcessId: procs[chosen].id,
          readyQueue: ready.slice(1).map((idx) => procs[idx].id),
        });

        firstStart[chosen] = currentTime;
        const endTime = currentTime + procs[chosen].burstTime;
        appendGantt(gantt, procs[chosen].id, procs[chosen].name, currentTime, endTime, false);
        completion[chosen] = endTime;
        done[chosen] = true;
        completed++;
        currentTime = endTime;
      }
    } else if (algorithm === 'SRTF' || algorithm === 'PRIORITY_P') {
      let completed = 0;
      let currentTime = 0;
      let lastRunning = '';

      while (completed < n) {
        const ready: number[] = [];
        for (let i = 0; i < n; i++) {
          if (!done[i] && procs[i].arrivalTime <= currentTime) {
            ready.push(i);
          }
        }

        if (ready.length === 0) {
          let nextAt = Number.MAX_SAFE_INTEGER;
          for (let i = 0; i < n; i++) {
            if (!done[i]) nextAt = Math.min(nextAt, procs[i].arrivalTime);
          }
          appendGantt(gantt, 'IDLE', 'IDLE', currentTime, nextAt, true);
          timeline.push({ time: currentTime, event: 'CPU_IDLE', runningProcessId: 'IDLE', readyQueue: [] });
          lastRunning = 'IDLE';
          currentTime = nextAt;
          continue;
        }

        ready.sort((a, b) => {
          if (algorithm === 'SRTF') {
            return (
              remaining[a] - remaining[b] ||
              procs[a].arrivalTime - procs[b].arrivalTime ||
              procs[a].originalIndex - procs[b].originalIndex
            );
          }
          return (
            procs[a].priority - procs[b].priority ||
            procs[a].arrivalTime - procs[b].arrivalTime ||
            procs[a].originalIndex - procs[b].originalIndex
          );
        });

        const chosen = ready[0];
        if (firstStart[chosen] === -1) {
          firstStart[chosen] = currentTime;
        }

        if (lastRunning !== procs[chosen].id) {
          timeline.push({
            time: currentTime,
            event: lastRunning ? 'PREEMPT_DISPATCH' : 'DISPATCH',
            runningProcessId: procs[chosen].id,
            readyQueue: ready.slice(1).map((idx) => procs[idx].id),
          });
          lastRunning = procs[chosen].id;
        }

        let nextArrival = Number.MAX_SAFE_INTEGER;
        for (let i = 0; i < n; i++) {
          if (!done[i] && procs[i].arrivalTime > currentTime) {
            nextArrival = Math.min(nextArrival, procs[i].arrivalTime);
          }
        }

        let runFor = remaining[chosen];
        if (nextArrival !== Number.MAX_SAFE_INTEGER) {
          runFor = Math.min(runFor, nextArrival - currentTime);
        }

        appendGantt(gantt, procs[chosen].id, procs[chosen].name, currentTime, currentTime + runFor, false);
        remaining[chosen] -= runFor;
        currentTime += runFor;

        if (remaining[chosen] === 0) {
          completion[chosen] = currentTime;
          done[chosen] = true;
          completed++;
        }
      }
    } else if (algorithm === 'RR') {
      const order = procs.map((_, idx) => idx).sort((a, b) => {
        return procs[a].arrivalTime - procs[b].arrivalTime || procs[a].originalIndex - procs[b].originalIndex;
      });

      const rq: number[] = [];
      const inQueue = new Array<boolean>(n).fill(false);
      let nextArrivalIdx = 0;
      let completed = 0;
      let currentTime = 0;

      const enqueueArrivals = (upToTime: number) => {
        while (nextArrivalIdx < n && procs[order[nextArrivalIdx]].arrivalTime <= upToTime) {
          const idx = order[nextArrivalIdx++];
          if (!done[idx] && !inQueue[idx]) {
            rq.push(idx);
            inQueue[idx] = true;
          }
        }
      };

      enqueueArrivals(currentTime);

      while (completed < n) {
        if (rq.length === 0) {
          const nextAt = procs[order[nextArrivalIdx]].arrivalTime;
          appendGantt(gantt, 'IDLE', 'IDLE', currentTime, nextAt, true);
          timeline.push({ time: currentTime, event: 'CPU_IDLE', runningProcessId: 'IDLE', readyQueue: [] });
          currentTime = nextAt;
          enqueueArrivals(currentTime);
          continue;
        }

        const chosen = rq.shift()!;
        inQueue[chosen] = false;

        if (firstStart[chosen] === -1) {
          firstStart[chosen] = currentTime;
        }

        timeline.push({
          time: currentTime,
          event: 'QUANTUM_DISPATCH',
          runningProcessId: procs[chosen].id,
          readyQueue: rq.map((idx) => procs[idx].id),
        });

        const slice = Math.min(timeQuantum, remaining[chosen]);
        appendGantt(gantt, procs[chosen].id, procs[chosen].name, currentTime, currentTime + slice, false);
        remaining[chosen] -= slice;
        currentTime += slice;

        enqueueArrivals(currentTime);

        if (remaining[chosen] === 0) {
          completion[chosen] = currentTime;
          done[chosen] = true;
          completed++;
        } else {
          rq.push(chosen);
          inQueue[chosen] = true;
        }
      }
    }

    let sumTat = 0;
    let sumWt = 0;
    let sumRt = 0;
    let totalBurst = 0;

    const processMetrics: ProcessScheduleMetrics[] = procs.map((p, i) => {
      const ct = completion[i];
      const tat = ct - p.arrivalTime;
      const wt = tat - p.burstTime;
      const rt = firstStart[i] - p.arrivalTime;

      sumTat += tat;
      sumWt += wt;
      sumRt += rt;
      totalBurst += p.burstTime;

      return {
        id: p.id,
        name: p.name,
        arrivalTime: p.arrivalTime,
        burstTime: p.burstTime,
        priority: p.priority,
        startTime: firstStart[i],
        completionTime: ct,
        turnaroundTime: tat,
        waitingTime: wt,
        responseTime: rt,
      };
    });

    const totalTime = Math.max(...completion, 0);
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
      algorithm,
      timeQuantum: algorithm === 'RR' ? timeQuantum : null,
      isSimulated: true,
      label: 'SIMULATED_ALGORITHM',
      gantt,
      processes: processMetrics,
      timeline,
      metrics: {
        avgTurnaroundTime: round2(sumTat / n),
        avgWaitingTime: round2(sumWt / n),
        avgResponseTime: round2(sumRt / n),
        totalTime,
        idleTime,
        contextSwitches,
        cpuUtilizationPercent: totalTime > 0 ? round2((totalBurst / totalTime) * 100) : 0,
        throughput: totalTime > 0 ? round4(n / totalTime) : 0,
      },
    };
  }

  public static compareAll(processes: ProcessSpecInput[], timeQuantum = 2): {
    timeQuantum: number;
    comparisons: ScheduleSimulationResult[];
    summary: {
      bestAvgWaitingTime: { algorithm: SchedulingAlgorithm; value: number };
      bestAvgTurnaroundTime: { algorithm: SchedulingAlgorithm; value: number };
      bestAvgResponseTime: { algorithm: SchedulingAlgorithm; value: number };
    };
  } {
    const comparisons = SCHEDULING_ALGORITHMS.map((algo) =>
      this.simulate(algo, processes, timeQuantum)
    );

    const bestWt = comparisons.reduce((best, cur) =>
      cur.metrics.avgWaitingTime < best.metrics.avgWaitingTime ? cur : best
    );
    const bestTat = comparisons.reduce((best, cur) =>
      cur.metrics.avgTurnaroundTime < best.metrics.avgTurnaroundTime ? cur : best
    );
    const bestRt = comparisons.reduce((best, cur) =>
      cur.metrics.avgResponseTime < best.metrics.avgResponseTime ? cur : best
    );

    return {
      timeQuantum,
      comparisons,
      summary: {
        bestAvgWaitingTime: { algorithm: bestWt.algorithm, value: bestWt.metrics.avgWaitingTime },
        bestAvgTurnaroundTime: { algorithm: bestTat.algorithm, value: bestTat.metrics.avgTurnaroundTime },
        bestAvgResponseTime: { algorithm: bestRt.algorithm, value: bestRt.metrics.avgResponseTime },
      },
    };
  }
}

