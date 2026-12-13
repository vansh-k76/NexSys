import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  ArrowDownCircle,
  ArrowUpCircle,
  Layers,
  Clock,
  Cpu,
  BarChart2,
  AlertTriangle,
  Plus,
  Trash2,
  Zap,
  Sparkles,
  Settings2,
  Edit3,
} from 'lucide-react';
import {
  MlfqComparisonResponse,
  MlfqProcessInput,
  MlfqSimulationResult,
  QueueAlgorithm,
} from '../types/nexsys';

interface MlfqSchedulerPageProps {
  socket?: any;
}

const PROCESS_COLORS = [
  '#38BDF8', // Cyan
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#A78BFA', // Violet
  '#F472B6', // Pink
  '#34D399', // Mint
  '#FB7185', // Rose
  '#60A5FA', // Blue
];

const QUEUE_THEMES = [
  { label: 'Highest', badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40', textClass: 'text-emerald-300' },
  { label: 'Med-High', badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40', textClass: 'text-cyan-300' },
  { label: 'Med-Low', badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40', textClass: 'text-amber-300' },
  { label: 'Low', badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/40', textClass: 'text-purple-300' },
  { label: 'Lowest', badgeClass: 'bg-pink-500/20 text-pink-300 border-pink-500/40', textClass: 'text-pink-300' },
  { label: 'Batch', badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40', textClass: 'text-rose-300' },
];

const PRESETS: Record<string, {
  name: string;
  desc: string;
  numQueues: number;
  processes: MlfqProcessInput[];
  algorithms: QueueAlgorithm[];
  quanta: number[];
  aging: number;
}> = {
  textbookStandard: {
    name: '1. Classic 4-Queue (RR Q0-Q2, FCFS Q3)',
    desc: '4 queues: Q0-Q2 use Round Robin with doubling time quanta; Q3 runs FCFS for long batch computation.',
    numQueues: 4,
    processes: [
      { id: 'P1', name: 'Interactive A', arrivalTime: 0, burstTime: 2, priority: 1, isIoBound: true },
      { id: 'P2', name: 'CPU Heavy', arrivalTime: 1, burstTime: 14, priority: 2, isIoBound: false },
      { id: 'P3', name: 'Interactive B', arrivalTime: 3, burstTime: 3, priority: 1, isIoBound: true },
      { id: 'P4', name: 'Medium Batch', arrivalTime: 5, burstTime: 7, priority: 2, isIoBound: false },
    ],
    algorithms: ['RR', 'RR', 'RR', 'FCFS'],
    quanta: [2, 4, 8, 16],
    aging: 15,
  },
  threeQueueMix: {
    name: '2. Compact 3-Queue (Q0: RR, Q1: SJF, Q2: FCFS)',
    desc: '3 queues: Q0 is fast RR (2ms), Q1 prioritizes Shortest Job First, Q2 is FCFS.',
    numQueues: 3,
    processes: [
      { id: 'P1', name: 'Fast Alert', arrivalTime: 0, burstTime: 2, priority: 1, isIoBound: true },
      { id: 'P2', name: 'Heavy Task', arrivalTime: 1, burstTime: 15, priority: 3, isIoBound: false },
      { id: 'P3', name: 'Medium Job', arrivalTime: 3, burstTime: 6, priority: 2, isIoBound: false },
      { id: 'P4', name: 'Short Job', arrivalTime: 5, burstTime: 3, priority: 1, isIoBound: false },
    ],
    algorithms: ['RR', 'SJF', 'FCFS'],
    quanta: [2, 6, 12],
    aging: 16,
  },
  agingDemo: {
    name: '3. Starvation & Aging Boost Demo',
    desc: 'Heavy jobs in lower queues get starved until the Aging timer rescues and promotes them back to Q0!',
    numQueues: 4,
    processes: [
      { id: 'Hog', name: 'CPU Hog', arrivalTime: 0, burstTime: 18, priority: 3, isIoBound: false },
      { id: 'Task1', name: 'Quick Task 1', arrivalTime: 3, burstTime: 2, priority: 1, isIoBound: true },
      { id: 'Task2', name: 'Quick Task 2', arrivalTime: 6, burstTime: 2, priority: 1, isIoBound: true },
      { id: 'Task3', name: 'Quick Task 3', arrivalTime: 9, burstTime: 2, priority: 1, isIoBound: true },
    ],
    algorithms: ['RR', 'RR', 'RR', 'FCFS'],
    quanta: [2, 4, 8, 16],
    aging: 10,
  },
};

export function MlfqSchedulerPage(_props: MlfqSchedulerPageProps) {
  // MLFQ Configuration State
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>('textbookStandard');
  const [numQueues, setNumQueues] = useState<number>(4);
  const [processes, setProcesses] = useState<MlfqProcessInput[]>(PRESETS.textbookStandard.processes);
  const [queueAlgorithms, setQueueAlgorithms] = useState<QueueAlgorithm[]>(['RR', 'RR', 'RR', 'FCFS']);
  const [queueQuanta, setQueueQuanta] = useState<number[]>([2, 4, 8, 16]);
  const [agingThreshold, setAgingThreshold] = useState<number>(15);

  // Simulation Results
  const [simResult, setSimResult] = useState<MlfqSimulationResult | null>(null);
  const [, setCompareResult] = useState<MlfqComparisonResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Dynamic Step Playback
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(800);
  const playTimerRef = useRef<any>(null);

  // Color Map for Processes
  const colorMap = useMemo(() => {
    const map = new Map<string, string>();
    processes.forEach((p, idx) => {
      map.set(p.id, PROCESS_COLORS[idx % PROCESS_COLORS.length]);
    });
    return map;
  }, [processes]);

  // Initial Run on mount
  useEffect(() => {
    executeMlfq(processes, queueAlgorithms, queueQuanta, agingThreshold);
  }, []);

  // Preset switch
  const handlePresetSelect = (key: string) => {
    setSelectedPresetKey(key);
    const p = PRESETS[key];
    if (p) {
      setProcesses(p.processes);
      setNumQueues(p.numQueues || p.algorithms.length);
      setQueueAlgorithms(p.algorithms);
      setQueueQuanta(p.quanta);
      setAgingThreshold(p.aging);
      executeMlfq(p.processes, p.algorithms, p.quanta, p.aging);
    }
  };

  // Handle Number of Queues Dropdown Change (User Request)
  const handleNumQueuesChange = (newCount: number) => {
    const clamped = Math.max(2, Math.min(6, newCount));
    setNumQueues(clamped);

    let nextAlgos = [...queueAlgorithms];
    let nextQuanta = [...queueQuanta];

    while (nextAlgos.length < clamped) {
      nextAlgos.push('RR');
    }
    nextAlgos = nextAlgos.slice(0, clamped);
    // Ensure bottom queue default is FCFS
    if (nextAlgos.length > 2 && nextAlgos[clamped - 1] === 'RR') {
      nextAlgos[clamped - 1] = 'FCFS';
    }

    while (nextQuanta.length < clamped) {
      const last = nextQuanta[nextQuanta.length - 1] || 8;
      nextQuanta.push(last * 2);
    }
    nextQuanta = nextQuanta.slice(0, clamped);

    setQueueAlgorithms(nextAlgos);
    setQueueQuanta(nextQuanta);
    executeMlfq(processes, nextAlgos, nextQuanta, agingThreshold);
  };

  const executeMlfq = async (
    procs: MlfqProcessInput[],
    algos: QueueAlgorithm[],
    quanta: number[],
    aging: number
  ) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/mlfq/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          processes: procs,
          queueAlgorithms: algos,
          queueQuanta: quanta,
          agingThreshold: aging,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Simulation failed');
      setSimResult(json.data);
      setCurrentStepIndex(0);
      setIsPlaying(false);

      // Fetch comparison silently
      const cmpRes = await fetch('/api/mlfq/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          processes: procs,
          queueAlgorithms: algos,
          queueQuanta: quanta,
          agingThreshold: aging,
        }),
      });
      if (cmpRes.ok) {
        const cmpJson = await cmpRes.json();
        setCompareResult(cmpJson.data);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Error executing MLFQ simulation');
    } finally {
      setLoading(false);
    }
  };

  // Playback timer loop
  useEffect(() => {
    if (!isPlaying) {
      if (playTimerRef.current) clearInterval(playTimerRef.current);
      return;
    }

    playTimerRef.current = setInterval(() => {
      setCurrentStepIndex((prev) => {
        if (!simResult || prev >= simResult.timeline.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, playbackSpeed);

    return () => {
      if (playTimerRef.current) clearInterval(playTimerRef.current);
    };
  }, [isPlaying, playbackSpeed, simResult]);

  // Current Timeline Snapshot
  const currentSnapshot = useMemo(() => {
    if (!simResult || !simResult.timeline.length) return null;
    const clamped = Math.min(Math.max(0, currentStepIndex), simResult.timeline.length - 1);
    return simResult.timeline[clamped];
  }, [simResult, currentStepIndex]);

  // Process list manipulations
  const addProcess = () => {
    const nextNum = processes.length + 1;
    const newP: MlfqProcessInput = {
      id: `P${nextNum}`,
      name: `Task ${nextNum}`,
      arrivalTime: 2,
      burstTime: 4,
      priority: 2,
      isIoBound: false,
    };
    setProcesses([...processes, newP]);
  };

  const removeProcess = (id: string) => {
    if (processes.length <= 1) return;
    setProcesses(processes.filter((p) => p.id !== id));
  };

  const updateProcess = (id: string, field: keyof MlfqProcessInput, val: any) => {
    setProcesses(processes.map((p) => (p.id === id ? { ...p, [field]: val } : p)));
  };

  const updateQueueAlgorithm = (qIndex: number, algo: QueueAlgorithm) => {
    const next = [...queueAlgorithms];
    next[qIndex] = algo;
    setQueueAlgorithms(next);
  };

  const updateQueueQuantum = (qIndex: number, quantum: number) => {
    const next = [...queueQuanta];
    next[qIndex] = Math.max(1, quantum);
    setQueueQuanta(next);
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-10">
      {/* Clean Teacher-Friendly Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#1E293B] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
                Multi-Level Feedback Queue (MLFQ)
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-normal">
                  OS Project Demo
                </span>
              </h1>
              <p className="text-xs text-slate-400">
                Customizable {numQueues}-Queue Multi-Level Scheduler with per-queue algorithm selection, process renaming, demotions &amp; aging.
              </p>
            </div>
          </div>
        </div>

      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* STEP 1: PRESETS, NUMBER OF QUEUES, QUEUE ALGORITHMS & USER INPUT */}
          <div className="p-4 rounded-xl bg-[#0F172A] border border-[#1E293B] space-y-4 shadow-sm">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                  Demo Presets or Custom Queue &amp; Process Setup
                </span>
                <p className="text-[11px] text-slate-400">
                  Select how many queues you want, choose an algorithm for each queue, and rename any process below.
                </p>
              </div>

              {/* Run Simulation Button */}
              <button
                onClick={() => executeMlfq(processes, queueAlgorithms, queueQuanta, agingThreshold)}
                disabled={loading}
                className="flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-xs shadow-md transition disabled:opacity-50 shrink-0"
              >
                <Zap className="w-4 h-4" />
                <span>{loading ? 'Simulating...' : 'Run Simulation'}</span>
              </button>
            </div>

            {/* Presets Row */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {Object.entries(PRESETS).map(([key, p]) => (
                <button
                  key={key}
                  onClick={() => handlePresetSelect(key)}
                  className={`p-3 rounded-lg text-left transition border ${
                    selectedPresetKey === key
                      ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-200'
                      : 'bg-[#131B2A] border-[#1E293B] text-slate-300 hover:bg-[#1E293B]'
                  }`}
                >
                  <div className="text-xs font-semibold">{p.name}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-2 leading-relaxed">
                    {p.desc}
                  </div>
                </button>
              ))}
            </div>

            {/* QUEUE SETUP BAR (DROPDOWN TO ADD/SELECT NO OF QUEUES) */}
            <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-[#1E293B] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Settings2 className="w-3.5 h-3.5 text-cyan-400" />
                    Configure Multi-Level Queues:
                  </span>

                  {/* USER REQUEST: DROPDOWN TO ADD / SELECT NUMBER OF QUEUES */}
                  <div className="flex items-center gap-1.5 bg-[#131B2A] px-2.5 py-1 rounded-lg border border-cyan-500/40">
                    <span className="text-[11px] font-mono text-slate-300 font-medium">No. of Queues:</span>
                    <select
                      value={numQueues}
                      onChange={(e) => handleNumQueuesChange(Number(e.target.value))}
                      className="bg-[#0B0F17] border border-[#334155] rounded px-2 py-0.5 text-xs text-cyan-300 font-bold focus:outline-none cursor-pointer"
                    >
                      <option value={2}>2 Queues (Q0, Q1)</option>
                      <option value={3}>3 Queues (Q0, Q1, Q2)</option>
                      <option value={4}>4 Queues (Q0, Q1, Q2, Q3)</option>
                      <option value={5}>5 Queues (Q0 .. Q4)</option>
                      <option value={6}>6 Queues (Q0 .. Q5)</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs font-mono self-start sm:self-auto">
                  <span className="text-slate-400 text-[11px]">Aging Boost Threshold:</span>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    value={agingThreshold}
                    onChange={(e) => setAgingThreshold(Math.max(5, Number(e.target.value)))}
                    className="w-14 bg-[#1E293B] border border-emerald-500/40 rounded px-1.5 py-0.5 text-emerald-300 font-bold text-center"
                    title="Promotes long-waiting tasks to prevent starvation"
                  />
                  <span className="text-slate-500 text-[10px]">ms</span>
                </div>
              </div>

              {/* DYNAMIC PER-QUEUE CARDS BASED ON SELECTED NO OF QUEUES */}
              <div
                className={`grid grid-cols-1 sm:grid-cols-2 md:grid-cols-${Math.min(
                  numQueues,
                  4
                )} lg:grid-cols-${numQueues} gap-2.5`}
              >
                {Array.from({ length: numQueues }).map((_, qIdx) => {
                  const theme = QUEUE_THEMES[qIdx % QUEUE_THEMES.length];
                  const currentAlgo = queueAlgorithms[qIdx] || 'RR';
                  const quantum = queueQuanta[qIdx] || 2;
                  const isBottom = qIdx === numQueues - 1;

                  return (
                    <div
                      key={qIdx}
                      className="p-2.5 rounded-lg bg-[#131B2A] border border-[#1E293B] space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className={`text-xs font-bold font-mono ${theme.textClass}`}>
                          Q{qIdx} {qIdx === 0 ? '(Highest)' : isBottom ? '(Lowest)' : `(Lvl ${qIdx})`}
                        </span>
                        {currentAlgo === 'RR' && (
                          <span className="text-[10px] font-mono text-slate-400">
                            q={quantum}ms
                          </span>
                        )}
                      </div>

                      {/* Algorithm Dropdown */}
                      <div>
                        <select
                          value={currentAlgo}
                          onChange={(e) =>
                            updateQueueAlgorithm(qIdx, e.target.value as QueueAlgorithm)
                          }
                          className="w-full bg-[#0B0F17] border border-[#334155] rounded px-2 py-1 text-xs text-white font-medium"
                        >
                          <option value="RR">Round Robin (RR)</option>
                          <option value="FCFS">First-Come First-Served (FCFS)</option>
                          <option value="SJF">Shortest Job First (SJF)</option>
                          <option value="PRIORITY">Priority-Based</option>
                        </select>
                      </div>

                      {/* Quantum input (visible for RR or upper queues) */}
                      {currentAlgo === 'RR' ? (
                        <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                          <span>Quantum:</span>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            value={quantum}
                            onChange={(e) => updateQueueQuantum(qIdx, Number(e.target.value))}
                            className="w-14 bg-[#0B0F17] border border-[#334155] rounded px-1.5 py-0.5 text-white text-center font-bold"
                          />
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-500 italic">
                          {currentAlgo === 'FCFS'
                            ? 'Runs in arrival order'
                            : currentAlgo === 'SJF'
                            ? 'Shortest burst runs first'
                            : 'Highest priority runs first'}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* PROCESS LIST WITH USER REQUEST: RENAME PROCESS OPTION */}
            <div className="pt-2 border-t border-[#1E293B] space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-mono uppercase text-slate-300 font-bold flex items-center gap-1.5">
                    <Edit3 className="w-3.5 h-3.5 text-cyan-400" />
                    Processes in Workload (Click Name to Rename):
                  </span>
                  <span className="text-[10px] text-slate-400">
                    You can rename any process (e.g. "Text Editor", "Web Server", "Compiler")
                  </span>
                </div>
                <button
                  onClick={addProcess}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#1E293B] hover:bg-[#334155] text-slate-200 text-xs font-medium"
                >
                  <Plus className="w-3 h-3 text-cyan-400" />
                  <span>Add Process</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                {processes.map((p) => {
                  const color = colorMap.get(p.id) || '#38BDF8';
                  return (
                    <div
                      key={p.id}
                      className="p-2.5 rounded-lg bg-[#0B0F17] border border-[#1E293B] flex flex-col justify-between gap-2.5 text-xs shadow-sm"
                      style={{ borderLeftColor: color, borderLeftWidth: '3.5px' }}
                    >
                      {/* USER REQUEST: RENAME PROCESS FIELD */}
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span className="text-[10px] font-mono px-1 rounded bg-[#1E293B] text-slate-400 font-bold shrink-0">
                            {p.id}
                          </span>
                          <input
                            type="text"
                            value={p.name ?? p.id}
                            onChange={(e) => updateProcess(p.id, 'name', e.target.value)}
                            placeholder="Process Name"
                            className="w-full bg-[#1E293B] border border-[#334155] hover:border-cyan-500/50 focus:border-cyan-400 rounded px-1.5 py-0.5 text-xs text-white font-bold font-mono focus:outline-none"
                            title="Click here to rename this process"
                          />
                        </div>

                        <button
                          onClick={() => removeProcess(p.id)}
                          disabled={processes.length <= 1}
                          className="text-slate-500 hover:text-rose-400 disabled:opacity-20 shrink-0"
                          title="Remove"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                        <div>
                          <span className="text-slate-400 text-[10px]">Arrival:</span>
                          <input
                            type="number"
                            min={0}
                            value={p.arrivalTime}
                            onChange={(e) =>
                              updateProcess(p.id, 'arrivalTime', Number(e.target.value))
                            }
                            className="w-full bg-[#1E293B] border border-[#334155] rounded px-1.5 py-0.5 text-white text-center"
                          />
                        </div>
                        <div>
                          <span className="text-slate-400 text-[10px]">Burst:</span>
                          <input
                            type="number"
                            min={1}
                            value={p.burstTime}
                            onChange={(e) =>
                              updateProcess(p.id, 'burstTime', Number(e.target.value))
                            }
                            className="w-full bg-[#1E293B] border border-[#334155] rounded px-1.5 py-0.5 text-white text-center"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* STEP 2: DYNAMIC MULTI-QUEUE VISUALIZER BOARD (N QUEUES) */}
          <div className="p-5 rounded-2xl bg-[#0B0F17] border border-[#1E293B] space-y-4 shadow-lg">
            {/* Playback Controls & Status Banner */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#1E293B] pb-3">
              <div>
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-cyan-400 animate-pulse" />
                  Live {numQueues}-Queue Step-by-Step Animation
                </h2>
                <p className="text-xs text-slate-400">
                  Processes start at Q0 and demote down through all {numQueues} queues as they exhaust time slices.
                </p>
              </div>

              {/* Action Buttons */}
              {simResult && simResult.timeline.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentStepIndex(0);
                    }}
                    className="p-2 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-slate-300"
                    title="Reset to Start"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentStepIndex((prev) => Math.max(0, prev - 1));
                    }}
                    disabled={currentStepIndex <= 0}
                    className="p-2 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-slate-300 disabled:opacity-40"
                    title="Previous Step"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setIsPlaying((p) => !p)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-xs shadow-md"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isPlaying ? 'Pause' : 'Play Step-by-Step'}</span>
                  </button>
                  <button
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentStepIndex((prev) =>
                        Math.min(simResult.timeline.length - 1, prev + 1)
                      );
                    }}
                    disabled={currentStepIndex >= simResult.timeline.length - 1}
                    className="p-2 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-slate-300 disabled:opacity-40"
                    title="Next Step"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <select
                    value={playbackSpeed}
                    onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                    className="bg-[#1E293B] border border-[#334155] rounded-lg px-2 py-1.5 text-xs text-white"
                  >
                    <option value={1200}>Slow</option>
                    <option value={800}>Normal</option>
                    <option value={350}>Fast</option>
                  </select>
                </div>
              )}
            </div>

            {/* Current Step Tracker & Live Explanation Banner */}
            {simResult && simResult.timeline.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-bold">
                      Step {currentStepIndex + 1} / {simResult.timeline.length}
                    </span>
                    <span className="text-slate-300">
                      Time: <strong className="text-white">t = {currentSnapshot?.time ?? 0} ms</strong>
                    </span>
                  </div>
                  <span className="text-emerald-400 font-semibold">{currentSnapshot?.event}</span>
                </div>

                {/* Scrubber Range Slider */}
                <input
                  type="range"
                  min={0}
                  max={simResult.timeline.length - 1}
                  value={currentStepIndex}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setCurrentStepIndex(Number(e.target.value));
                  }}
                  className="w-full accent-cyan-400 cursor-pointer h-2 bg-[#1E293B] rounded-lg transition-all"
                />

                {/* Animated Explanation Pill */}
                <div className="p-2.5 rounded-xl bg-gradient-to-r from-cyan-500/10 via-blue-500/10 to-transparent border border-cyan-500/25 text-xs text-cyan-200 flex items-center justify-between gap-3 shadow-sm transition-all duration-300">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-ping shrink-0" />
                    <span className="font-semibold text-white truncate">
                      {currentSnapshot?.details || 'System idle'}
                    </span>
                  </div>
                  {currentSnapshot?.event && (
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold shrink-0 transition-all duration-300 ${
                        currentSnapshot.event === 'DEMOTION'
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse'
                          : currentSnapshot.event === 'AGING_PROMOTION'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-bounce'
                          : currentSnapshot.event === 'COMPLETION'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      }`}
                    >
                      {currentSnapshot.event === 'DEMOTION' && '↓ Demoted'}
                      {currentSnapshot.event === 'AGING_PROMOTION' && '↑ Aging Boosted'}
                      {currentSnapshot.event === 'COMPLETION' && '✓ Completed'}
                      {currentSnapshot.event === 'DISPATCH' && '▶ Dispatched to CPU'}
                      {currentSnapshot.event === 'ARRIVAL' && '+ Arrived in Q0'}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Dynamic Multi-Queue Horizontal Tracks + Active CPU */}
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 pt-2">
              {/* CPU Core Display */}
              <div className="lg:col-span-1 p-4 rounded-xl bg-gradient-to-b from-[#131B2A] to-[#0B0F17] border border-cyan-500/30 flex flex-col justify-between shadow-inner">
                <div>
                  <div className="flex items-center justify-between text-xs font-mono text-cyan-300 mb-3">
                    <span className="flex items-center gap-1.5 font-bold">
                      <Cpu className="w-4 h-4 text-cyan-400" />
                      CPU CORE 0
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-bold font-mono transition-colors duration-300 ${
                        currentSnapshot && currentSnapshot.runningProcessId !== 'IDLE'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 animate-pulse'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {currentSnapshot && currentSnapshot.runningProcessId !== 'IDLE'
                        ? 'ACTIVE'
                        : 'IDLE'}
                    </span>
                  </div>

                  {currentSnapshot && currentSnapshot.runningProcessId !== 'IDLE' ? (
                    <div className="p-4 rounded-xl bg-[#0F172A] border border-cyan-500/50 text-center space-y-2.5 shadow-lg transition-all duration-300 transform scale-100">
                      <div className="text-[11px] font-mono text-slate-400">Currently Executing:</div>
                      <div
                        className="inline-block px-3 py-1 rounded-full text-xs font-bold text-slate-950 font-mono shadow-md max-w-full truncate transition-all duration-300"
                        style={{
                          backgroundColor:
                            colorMap.get(currentSnapshot.runningProcessId) || '#38BDF8',
                          boxShadow: '0 0 14px rgba(56, 189, 248, 0.4)',
                        }}
                      >
                        {currentSnapshot.runningProcessName}
                      </div>
                      <div className="text-xs text-slate-200 font-medium">
                        Running from{' '}
                        <strong className="text-cyan-400 font-mono">
                          Q{currentSnapshot.runningQueueLevel} [{currentSnapshot.runningQueueAlgorithm}]
                        </strong>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 bg-[#0B0F17] py-1 px-2 rounded-lg border border-[#1E293B]">
                        {currentSnapshot.runningQueueAlgorithm === 'RR'
                          ? `Quantum: ${queueQuanta[currentSnapshot.runningQueueLevel]} ms`
                          : `Policy: ${currentSnapshot.runningQueueAlgorithm}`}
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 rounded-xl bg-[#0F172A]/40 border border-dashed border-[#334155] text-center text-slate-500 text-xs transition-all duration-300">
                      CPU is Idle (Waiting for process)
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[#1E293B] text-[11px] font-mono text-slate-400 space-y-1">
                  <div>Queues Active: {numQueues}</div>
                  <div>Starvation Aging: &ge; {agingThreshold} ms</div>
                  <div className="truncate">Policies: [{queueAlgorithms.slice(0, numQueues).join(', ')}]</div>
                </div>
              </div>

              {/* Dynamic N Multi-Level Priority Queues */}
              <div className="lg:col-span-3 space-y-2.5">
                {Array.from({ length: numQueues }).map((_, qIdx) => {
                  const theme = QUEUE_THEMES[qIdx % QUEUE_THEMES.length];
                  const algo = queueAlgorithms[qIdx] || 'RR';
                  const quantum = queueQuanta[qIdx] || 2;
                  const isServicing = currentSnapshot?.runningQueueLevel === qIdx;
                  const isBottom = qIdx === numQueues - 1;

                  // Get items for this queue from generic queues array or fallbacks
                  const items: any[] =
                    currentSnapshot?.queues?.[qIdx] ||
                    (qIdx === 0
                      ? currentSnapshot?.q0
                      : qIdx === 1
                      ? currentSnapshot?.q1
                      : qIdx === 2
                      ? currentSnapshot?.q2
                      : currentSnapshot?.q3) ||
                    [];

                  return (
                    <div
                      key={qIdx}
                      className={`p-3 rounded-xl border transition ${
                        isServicing
                          ? 'bg-[#131B2A] border-cyan-500/60 shadow-md ring-1 ring-cyan-500/30'
                          : 'bg-[#0F172A]/60 border-[#1E293B]'
                      } flex flex-col md:flex-row md:items-center justify-between gap-3`}
                    >
                      <div className="w-full md:w-56 shrink-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${theme.badgeClass}`}
                          >
                            Q{qIdx}
                          </span>
                          <span className="text-xs font-semibold text-white">{algo}</span>
                          {algo === 'RR' && (
                            <span className="text-[10px] text-slate-400 font-mono">
                              (q={quantum}ms)
                            </span>
                          )}
                          {isServicing && (
                            <span className="text-[10px] text-cyan-300 font-mono animate-pulse">
                              ● Running
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {qIdx === 0
                            ? 'Top priority (Fast response)'
                            : isBottom
                            ? 'Bottom queue (Batch processing)'
                            : `Intermediate queue level ${qIdx}`}
                        </p>
                      </div>

                      {/* Process Queue Track */}
                      <div className="flex-1 flex items-center gap-2 overflow-x-auto min-h-[44px] p-1.5 rounded-lg bg-[#0B0F17] border border-[#1E293B]">
                        {items.length === 0 ? (
                          <span className="text-[11px] font-mono text-slate-600 pl-2 italic">
                            Queue empty (No waiting tasks)
                          </span>
                        ) : (
                          items.map((item) => {
                            const pColor = colorMap.get(item.id) || '#38BDF8';
                            const isAging = item.waitingTimeInCurrentQueue >= agingThreshold / 2;
                            return (
                              <div
                                key={item.id}
                                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-mono font-medium border shrink-0 transition-all duration-300 transform hover:scale-105 shadow-sm min-w-0 ${
                                  isAging
                                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-200 animate-pulse'
                                    : 'bg-[#1E293B] border-[#334155] text-slate-200'
                                }`}
                                style={{
                                  borderLeftColor: pColor,
                                  borderLeftWidth: '4px',
                                  transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                }}
                              >
                                <span className="font-bold text-white max-w-[110px] truncate" title={item.name}>
                                  {item.name}
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  rem:{item.remainingBurst}ms
                                </span>
                                {isAging && (
                                  <span className="text-[9px] px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                    Aging:{item.waitingTimeInCurrentQueue}
                                  </span>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* STEP 3: GANTT CHART */}
          {simResult && simResult.gantt.length > 0 && (
            <div className="p-4 rounded-xl bg-[#0B0F17] border border-[#1E293B] space-y-3 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-cyan-400" />
                    Execution Gantt Chart (Queue &amp; Algorithm Tags)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Each segment displays which queue executed it and the policy used. Hover or click any block!
                  </p>
                </div>
                <div className="text-xs font-mono text-slate-300">
                  Total Time: <strong className="text-cyan-400">{simResult.metrics.totalTime} ms</strong>
                </div>
              </div>

              {/* Gantt Bar with Smooth Shifting Playhead */}
              <div className="relative w-full flex h-14 rounded-xl overflow-hidden border border-[#334155] bg-[#0F172A] p-1 gap-1">
                {/* Smooth Shifting Playhead Needle */}
                {currentSnapshot && (
                  <div
                    className="absolute top-0 bottom-0 pointer-events-none z-20 transition-all duration-300 ease-out"
                    style={{
                      left: `${Math.min(
                        100,
                        Math.max(
                          0,
                          ((currentSnapshot.time || 0) /
                            Math.max(1, simResult.metrics.totalTime)) *
                            100
                        )
                      )}%`,
                    }}
                  >
                    <div className="w-0.5 h-full bg-cyan-300 shadow-[0_0_10px_#38BDF8]" />
                    <div className="absolute -top-3.5 -translate-x-1/2 px-1.5 py-0.5 rounded bg-cyan-400 text-slate-950 text-[9px] font-black font-mono shadow-md whitespace-nowrap">
                      t={currentSnapshot.time}ms
                    </div>
                  </div>
                )}

                {simResult.gantt.map((seg, idx) => {
                  const widthPercent =
                    (seg.duration / Math.max(1, simResult.metrics.totalTime)) * 100;
                  const bg = seg.isIdle ? '#334155' : colorMap.get(seg.processId) || '#38BDF8';
                  const currentTime = currentSnapshot?.time ?? 0;
                  const isCurrentlyActive =
                    currentTime >= seg.start && currentTime < seg.end;

                  const showFullName =
                    widthPercent >= 16 || (widthPercent >= 10 && seg.processName.length <= 8);
                  const showQueueTag = widthPercent >= 7;
                  const showFullTag = widthPercent >= 14;

                  return (
                    <div
                      key={idx}
                      title={`${seg.processName} (${seg.processId}) | Q${seg.queueLevel}:${seg.queueAlgorithm} | ${seg.start}ms - ${seg.end}ms`}
                      onClick={() => {
                        const stepIdx = simResult.timeline.findIndex(
                          (t) => t.time >= seg.start
                        );
                        if (stepIdx !== -1) {
                          setIsPlaying(false);
                          setCurrentStepIndex(stepIdx);
                        }
                      }}
                      className={`h-full rounded-lg relative group flex flex-col items-center justify-center font-mono font-bold text-slate-950 transition-all duration-300 cursor-pointer overflow-hidden px-1 select-none border-r border-[#0B0F17]/30 ${
                        isCurrentlyActive
                          ? 'ring-2 ring-white shadow-lg shadow-cyan-400/50 scale-[1.02] z-10 brightness-110'
                          : 'hover:brightness-110 opacity-90 hover:opacity-100'
                      }`}
                      style={{
                        width: `${Math.max(widthPercent, 2)}%`,
                        backgroundColor: bg,
                      }}
                    >
                      {/* Responsive Process Label: Clean PID or Full Name without Ugly Truncation */}
                      {showFullName ? (
                        <span className="truncate max-w-full leading-tight text-center text-[10px] px-0.5">
                          {seg.processName}
                        </span>
                      ) : (
                        <span className="font-black text-center text-[10px] leading-tight tracking-wider">
                          {seg.processId}
                        </span>
                      )}

                      {/* Queue & Policy Tag (only shown if width is sufficient) */}
                      {showQueueTag && seg.queueLevel >= 0 && (
                        <span className="text-[8px] opacity-85 leading-none truncate max-w-full text-center mt-0.5 font-semibold">
                          {showFullTag
                            ? `Q${seg.queueLevel}:${seg.queueAlgorithm}`
                            : `Q${seg.queueLevel}`}
                        </span>
                      )}

                      {/* Rich Hover Tooltip */}
                      <div className="hidden group-hover:block absolute bottom-full mb-2 z-30 p-2.5 rounded-lg bg-[#0F172A] border border-[#334155] text-white text-[11px] shadow-2xl whitespace-nowrap pointer-events-none">
                        <div className="font-bold text-cyan-300">
                          {seg.processName} ({seg.processId})
                        </div>
                        <div className="text-slate-300 text-[10px] mt-1 space-y-0.5 font-mono">
                          <div>Queue: <span className="text-emerald-300 font-bold">Q{seg.queueLevel}</span> [{seg.queueAlgorithm}]</div>
                          <div>Execution: <span className="text-amber-300 font-bold">{seg.start}ms &rarr; {seg.end}ms</span> ({seg.duration}ms)</div>
                        </div>
                        <div className="text-[9px] text-cyan-400 mt-1 font-sans">
                          Click to jump to t = {seg.start}ms
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-between text-[10px] font-mono text-slate-500 px-1">
                <span>0 ms</span>
                <span>{Math.round(simResult.metrics.totalTime * 0.5)} ms</span>
                <span>{simResult.metrics.totalTime} ms</span>
              </div>
            </div>
          )}

          {/* STEP 4: METRICS & PROCESS RESULTS TABLE */}
          {simResult && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {/* Metric Cards */}
              <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-[#1E293B]">
                <div className="text-[10px] font-mono text-slate-400">Average Waiting Time</div>
                <div className="text-xl font-bold font-mono text-cyan-300 mt-1">
                  {simResult.metrics.avgWaitingTime}{' '}
                  <span className="text-xs font-normal text-slate-400">ms</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-[#1E293B]">
                <div className="text-[10px] font-mono text-slate-400">Average Turnaround Time</div>
                <div className="text-xl font-bold font-mono text-emerald-300 mt-1">
                  {simResult.metrics.avgTurnaroundTime}{' '}
                  <span className="text-xs font-normal text-slate-400">ms</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-[#1E293B]">
                <div className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                  <ArrowDownCircle className="w-3.5 h-3.5 text-rose-400" />
                  Total Demotions (&darr;)
                </div>
                <div className="text-xl font-bold font-mono text-rose-300 mt-1">
                  {simResult.metrics.totalDemotions}{' '}
                  <span className="text-xs font-normal text-slate-400">times</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-[#1E293B]">
                <div className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                  <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-400" />
                  Aging Boosts (&uarr;)
                </div>
                <div className="text-xl font-bold font-mono text-emerald-300 mt-1">
                  {simResult.metrics.totalPromotions}{' '}
                  <span className="text-xs font-normal text-slate-400">rescued</span>
                </div>
              </div>

              {/* Table with Custom Process Name Display */}
              <div className="md:col-span-4 p-4 rounded-xl bg-[#0B0F17] border border-[#1E293B] space-y-2">
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <BarChart2 className="w-3.5 h-3.5 text-cyan-400" />
                  Per-Process Result Table
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="bg-[#131B2A] text-slate-400 border-b border-[#1E293B]">
                      <tr>
                        <th className="py-2 px-3">Process</th>
                        <th className="py-2 px-2">Arrival</th>
                        <th className="py-2 px-2">Burst</th>
                        <th className="py-2 px-2">Start</th>
                        <th className="py-2 px-2">Finish</th>
                        <th className="py-2 px-2 text-cyan-300 font-bold">Waiting Time</th>
                        <th className="py-2 px-2 text-emerald-300 font-bold">Turnaround</th>
                        <th className="py-2 px-2">Final Queue</th>
                        <th className="py-2 px-2 text-right">Demotions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E293B]/50 text-slate-300">
                      {simResult.processes.map((p) => (
                        <tr key={p.id} className="hover:bg-[#131B2A]/40">
                          <td className="py-2 px-3 font-bold text-white flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: colorMap.get(p.id) || '#38BDF8' }}
                            />
                            <span>{p.name}</span>
                            <span className="text-[10px] text-slate-500 font-normal">({p.id})</span>
                          </td>
                          <td className="py-2 px-2">{p.arrivalTime}</td>
                          <td className="py-2 px-2">{p.burstTime}</td>
                          <td className="py-2 px-2">{p.startTime}</td>
                          <td className="py-2 px-2">{p.completionTime}</td>
                          <td className="py-2 px-2 text-cyan-300 font-bold">{p.waitingTime}</td>
                          <td className="py-2 px-2 text-emerald-300 font-bold">
                            {p.turnaroundTime}
                          </td>
                          <td className="py-2 px-2">
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
                              Q{p.finalQueue} [{queueAlgorithms[p.finalQueue] || 'RR'}]
                            </span>
                          </td>
                          <td className="py-2 px-2 text-right text-rose-300 font-bold">
                            {p.demotions}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
    </div>
  );
}
