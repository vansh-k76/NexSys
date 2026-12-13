import { useState, useEffect, useMemo } from 'react';
import { Socket } from 'socket.io-client';
import {
  Play,
  BarChart2,
  Cpu,
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Pause,
  Zap,
  ShieldAlert,
  Clock,
  Info,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  DispatchReport,
  ScheduleComparisonResponse,
  ScheduleSimulationResult,
  SchedProcessInput,
  SchedulingAlgorithm,
} from '../types/nexsys';

interface CpuSchedulerPageProps {
  socket: Socket | null;
}

const ALGO_LABELS: Record<SchedulingAlgorithm, string> = {
  FCFS: 'FCFS (First-Come, First-Served)',
  SJF: 'SJF (Non-Preemptive)',
  SRTF: 'SRTF (Preemptive SJF)',
  RR: 'Round Robin (RR)',
  PRIORITY_NP: 'Priority (Non-Preemptive)',
  PRIORITY_P: 'Priority (Preemptive)',
};

const PROCESS_PALETTE = [
  '#38BDF8', // Cyan
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#A78BFA', // Violet
  '#F472B6', // Pink
  '#FB7185', // Rose
  '#34D399', // Teal
  '#60A5FA', // Blue
];

const PRESETS: Record<string, SchedProcessInput[]> = {
  textbook: [
    { id: 'P1', name: 'P1', arrivalTime: 0, burstTime: 7, priority: 2 },
    { id: 'P2', name: 'P2', arrivalTime: 2, burstTime: 4, priority: 1 },
    { id: 'P3', name: 'P3', arrivalTime: 4, burstTime: 1, priority: 3 },
    { id: 'P4', name: 'P4', arrivalTime: 5, burstTime: 4, priority: 2 },
  ],
  convoy: [
    { id: 'P1', name: 'P1', arrivalTime: 0, burstTime: 12, priority: 3 },
    { id: 'P2', name: 'P2', arrivalTime: 1, burstTime: 2, priority: 1 },
    { id: 'P3', name: 'P3', arrivalTime: 2, burstTime: 1, priority: 2 },
    { id: 'P4', name: 'P4', arrivalTime: 3, burstTime: 2, priority: 1 },
  ],
  idleGap: [
    { id: 'P1', name: 'P1', arrivalTime: 0, burstTime: 5, priority: 2 },
    { id: 'P2', name: 'P2', arrivalTime: 2, burstTime: 3, priority: 1 },
    { id: 'P3', name: 'P3', arrivalTime: 10, burstTime: 4, priority: 3 },
    { id: 'P4', name: 'P4', arrivalTime: 11, burstTime: 2, priority: 1 },
  ],
};

export function CpuSchedulerPage({ socket }: CpuSchedulerPageProps) {
  const [processes, setProcesses] = useState<SchedProcessInput[]>(PRESETS.textbook);
  const [algorithm, setAlgorithm] = useState<SchedulingAlgorithm>('SRTF');
  const [timeQuantum, setTimeQuantum] = useState<number>(2);
  const [burstScaleMs, setBurstScaleMs] = useState<number>(50);

  const [simResult, setSimResult] = useState<ScheduleSimulationResult | null>(null);
  const [compareResult, setCompareResult] = useState<ScheduleComparisonResponse | null>(null);
  const [dispatchResult, setDispatchResult] = useState<DispatchReport | null>(null);

  const [timelineStep, setTimelineStep] = useState<number>(0);
  const [playingTimeline, setPlayingTimeline] = useState<boolean>(false);
  const [liveDispatchLog, setLiveDispatchLog] = useState<string[]>([]);

  const [loadingSim, setLoadingSim] = useState(false);
  const [loadingCmp, setLoadingCmp] = useState(false);
  const [loadingDispatch, setLoadingDispatch] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Run initial simulation on mount so the view is immediately populated
  useEffect(() => {
    handleSimulate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-advance Ready Queue timeline when playing
  useEffect(() => {
    if (!playingTimeline || !simResult || simResult.timeline.length === 0) return;
    const timer = setInterval(() => {
      setTimelineStep((prev) => {
        if (prev >= simResult.timeline.length - 1) {
          setPlayingTimeline(false);
          return prev;
        }
        return prev + 1;
      });
    }, 900);
    return () => clearInterval(timer);
  }, [playingTimeline, simResult]);

  // Listen for real-time dispatcher events over Socket.io
  useEffect(() => {
    if (!socket) return;
    const onStarted = (d: any) =>
      setLiveDispatchLog((prev) => [
        `[${new Date().toLocaleTimeString()}] DISPATCH_STARTED (${d.algorithm}, ${d.totalSlices} slices)`,
        ...prev.slice(0, 19),
      ]);
    const onSliceDone = (d: any) =>
      setLiveDispatchLog((prev) => [
        `[${new Date().toLocaleTimeString()}] SLICE #${d.sliceIndex + 1} ${d.processId} (PID=${d.osPid ?? 'IDLE'}): actual=${d.actualWallTimeMs}ms`,
        ...prev.slice(0, 19),
      ]);
    const onCompleted = (d: any) =>
      setLiveDispatchLog((prev) => [
        `[${new Date().toLocaleTimeString()}] DISPATCH_${d.status}: theoretical=${d.totalTheoreticalMs}ms vs actual=${d.totalActualMs}ms`,
        ...prev.slice(0, 19),
      ]);

    socket.on('scheduling:dispatch_started', onStarted);
    socket.on('scheduling:slice_completed', onSliceDone);
    socket.on('scheduling:dispatch_completed', onCompleted);
    return () => {
      socket.off('scheduling:dispatch_started', onStarted);
      socket.off('scheduling:slice_completed', onSliceDone);
      socket.off('scheduling:dispatch_completed', onCompleted);
    };
  }, [socket]);

  const colorByProcessId = useMemo(() => {
    const map = new Map<string, string>();
    processes.forEach((p, idx) => {
      map.set(p.id, PROCESS_PALETTE[idx % PROCESS_PALETTE.length]);
    });
    return map;
  }, [processes]);

  const handleAddProcess = () => {
    if (processes.length >= 12) return;
    const nextNum = processes.length + 1;
    let id = `P${nextNum}`;
    const existing = new Set(processes.map((p) => p.id));
    let k = nextNum;
    while (existing.has(id)) {
      k++;
      id = `P${k}`;
    }
    setProcesses([...processes, { id, name: id, arrivalTime: 0, burstTime: 3, priority: 1 }]);
  };

  const handleRemoveProcess = (idx: number) => {
    if (processes.length <= 1) return;
    setProcesses(processes.filter((_, i) => i !== idx));
  };

  const handleUpdateProcess = (idx: number, field: keyof SchedProcessInput, value: string | number) => {
    setProcesses((prev) =>
      prev.map((p, i) => {
        if (i !== idx) return p;
        if (field === 'id') {
          return { ...p, id: String(value), name: String(value) };
        }
        const num = Number(value);
        if (field === 'arrivalTime') return { ...p, arrivalTime: Math.max(0, Number.isNaN(num) ? 0 : num) };
        if (field === 'burstTime') return { ...p, burstTime: Math.max(1, Number.isNaN(num) ? 1 : num) };
        if (field === 'priority') return { ...p, priority: Math.max(0, Number.isNaN(num) ? 1 : num) };
        return p;
      })
    );
  };

  const handleSimulate = async () => {
    setErrorMsg(null);
    setLoadingSim(true);
    setPlayingTimeline(false);
    try {
      const res = await fetch('/api/scheduling/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ algorithm, timeQuantum, processes }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.message || 'Simulation failed');
      } else {
        setSimResult(json.data);
        setTimelineStep(0);
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingSim(false);
    }
  };

  const handleCompare = async () => {
    setErrorMsg(null);
    setLoadingCmp(true);
    try {
      const res = await fetch('/api/scheduling/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeQuantum, processes }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.message || 'Comparison failed');
      } else {
        setCompareResult(json.data);
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingCmp(false);
    }
  };

  const handleDispatch = async () => {
    setErrorMsg(null);
    setLoadingDispatch(true);
    try {
      const res = await fetch('/api/scheduling/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ algorithm, timeQuantum, burstScaleMs, processes }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.message || 'Workload dispatch failed');
      } else {
        setDispatchResult(json.data);
        setSimResult(json.data.simulation);
        setTimelineStep(0);
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingDispatch(false);
    }
  };

  const comparisonChartData = useMemo(() => {
    if (!compareResult) return [];
    return compareResult.comparisons.map((c) => ({
      algorithm: c.algorithm,
      'Avg TAT': c.metrics.avgTurnaroundTime,
      'Avg WT': c.metrics.avgWaitingTime,
      'Avg RT': c.metrics.avgResponseTime,
    }));
  }, [compareResult]);

  const currentSnapshot =
    simResult && simResult.timeline.length > 0
      ? simResult.timeline[Math.min(timelineStep, simResult.timeline.length - 1)]
      : null;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl border border-[#1E293B] bg-gradient-to-r from-[#131B2A] to-[#162032] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-bold text-white tracking-tight">
              Phase 3: CPU Scheduling &amp; Workload Dispatcher
            </h1>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300">
              SIMULATED ALGORITHM
            </span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
              REAL USER-SPACE DISPATCHER
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-3xl">
            Model FCFS, SJF, SRTF, Round Robin, and Priority scheduling with exact <code className="text-cyan-300">CT / TAT / WT / RT</code> math, SVG Gantt charts, and real CPU-bound job dispatching.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setProcesses(PRESETS.textbook)}
            className="px-2.5 py-1.5 rounded bg-[#0B0F17] hover:bg-[#1B263B] border border-[#1E293B] text-[11px] font-mono text-slate-300 transition"
          >
            Preset: Textbook
          </button>
          <button
            onClick={() => setProcesses(PRESETS.convoy)}
            className="px-2.5 py-1.5 rounded bg-[#0B0F17] hover:bg-[#1B263B] border border-[#1E293B] text-[11px] font-mono text-slate-300 transition"
          >
            Preset: Convoy Effect
          </button>
          <button
            onClick={() => setProcesses(PRESETS.idleGap)}
            className="px-2.5 py-1.5 rounded bg-[#0B0F17] hover:bg-[#1B263B] border border-[#1E293B] text-[11px] font-mono text-slate-300 transition"
          >
            Preset: Idle Gap
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 flex items-center gap-2 text-xs text-rose-300">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Input Workload Configuration */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-cyan-400" />
              Process Workload Queue ({processes.length} Processes)
            </h2>
            <button
              onClick={handleAddProcess}
              disabled={processes.length >= 12}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs font-medium transition disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Process</span>
            </button>
          </div>

          <div className="overflow-x-auto border border-[#1E293B] rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#0B0F17] border-b border-[#1E293B] text-[11px] font-mono uppercase text-slate-400">
                  <th className="py-2 px-3">PID</th>
                  <th className="py-2 px-3">Arrival Time (AT)</th>
                  <th className="py-2 px-3">Burst Time (BT)</th>
                  <th className="py-2 px-3">Priority (1=High)</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60 font-mono">
                {processes.map((proc, idx) => (
                  <tr key={idx} className="hover:bg-[#1B263B]/30">
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: PROCESS_PALETTE[idx % PROCESS_PALETTE.length] }}
                        />
                        <input
                          type="text"
                          value={proc.id}
                          maxLength={12}
                          onChange={(e) => handleUpdateProcess(idx, 'id', e.target.value)}
                          className="w-20 bg-[#0B0F17] border border-[#1E293B] rounded px-2 py-1 text-xs text-slate-100"
                        />
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        value={proc.arrivalTime}
                        onChange={(e) => handleUpdateProcess(idx, 'arrivalTime', e.target.value)}
                        className="w-24 bg-[#0B0F17] border border-[#1E293B] rounded px-2 py-1 text-xs text-slate-100"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        value={proc.burstTime}
                        onChange={(e) => handleUpdateProcess(idx, 'burstTime', e.target.value)}
                        className="w-24 bg-[#0B0F17] border border-[#1E293B] rounded px-2 py-1 text-xs text-slate-100"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={proc.priority}
                        onChange={(e) => handleUpdateProcess(idx, 'priority', e.target.value)}
                        className="w-24 bg-[#0B0F17] border border-[#1E293B] rounded px-2 py-1 text-xs text-slate-100"
                      />
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        onClick={() => handleRemoveProcess(idx)}
                        disabled={processes.length <= 1}
                        className="p-1 text-slate-400 hover:text-rose-400 disabled:opacity-30 transition"
                        title="Remove process"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Algorithm & Dispatcher Controls */}
        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-white">Scheduler Parameters</h2>

            <div>
              <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1">
                Scheduling Algorithm
              </label>
              <select
                value={algorithm}
                onChange={(e) => setAlgorithm(e.target.value as SchedulingAlgorithm)}
                className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
              >
                {(Object.keys(ALGO_LABELS) as SchedulingAlgorithm[]).map((alg) => (
                  <option key={alg} value={alg}>
                    {ALGO_LABELS[alg]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1">
                  Time Quantum (RR)
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={timeQuantum}
                  onChange={(e) => setTimeQuantum(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1">
                  Burst Scale (ms/unit)
                </label>
                <input
                  type="number"
                  min={10}
                  max={500}
                  step={10}
                  value={burstScaleMs}
                  onChange={(e) => setBurstScaleMs(Math.min(500, Math.max(10, Number(e.target.value) || 50)))}
                  className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <button
              onClick={handleSimulate}
              disabled={loadingSim}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-semibold transition disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{loadingSim ? 'Simulating...' : 'Simulate Algorithm & Gantt'}</span>
            </button>

            <button
              onClick={handleCompare}
              disabled={loadingCmp}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/40 text-indigo-300 text-xs font-semibold transition disabled:opacity-50"
            >
              <BarChart2 className="w-3.5 h-3.5" />
              <span>{loadingCmp ? 'Comparing...' : 'Compare All 6 Algorithms'}</span>
            </button>

            <button
              onClick={handleDispatch}
              disabled={loadingDispatch}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition disabled:opacity-50"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{loadingDispatch ? 'Dispatching CPU Jobs...' : 'Dispatch Real CPU Workloads'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* SVG Gantt Chart + Step-by-Step Ready Queue Timeline */}
      {simResult && (
        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-5">
          <div className="rounded-lg bg-cyan-500/5 border border-cyan-500/25 px-3.5 py-2.5 text-xs text-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong className="text-cyan-300">What this result means:</strong> Under{' '}
              <span className="font-mono text-white">{ALGO_LABELS[simResult.algorithm]}</span>, all tasks finished at{' '}
              <span className="font-mono text-cyan-300">{simResult.metrics.totalTime}s</span>. On average, each task waited{' '}
              <span className="font-mono text-emerald-300">{simResult.metrics.avgWaitingTime}s</span> sitting idle in line and took{' '}
              <span className="font-mono text-amber-300">{simResult.metrics.avgTurnaroundTime}s</span> total from arrival to completion.
            </span>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-white">
                Execution Timeline (Gantt Chart) — {ALGO_LABELS[simResult.algorithm]}
              </h2>
              {simResult.algorithm === 'RR' && (
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
                  q = {simResult.timeQuantum}
                </span>
              )}
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              Total Timeline: {simResult.metrics.totalTime} units • Idle: {simResult.metrics.idleTime} • Context Switches: {simResult.metrics.contextSwitches}
            </span>
          </div>

          {/* Custom Responsive SVG Gantt Chart */}
          <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-4 overflow-x-auto">
            {(() => {
              const total = Math.max(simResult.metrics.totalTime, 1);
              const svgWidth = 920;
              const padX = 20;
              const chartWidth = svgWidth - padX * 2;
              const barY = 16;
              const barH = 48;

              return (
                <svg
                  viewBox={`0 0 ${svgWidth} 96`}
                  className="w-full min-w-[640px] h-24 select-none"
                  role="img"
                  aria-label="CPU Scheduling Gantt Chart"
                >
                  <defs>
                    <pattern
                      id="idleHatch"
                      width="8"
                      height="8"
                      patternTransform="rotate(45 0 0)"
                      patternUnits="userSpaceOnUse"
                    >
                      <line x1="0" y1="0" x2="0" y2="8" stroke="#334155" strokeWidth="2" />
                    </pattern>
                  </defs>

                  {simResult.gantt.map((seg, idx) => {
                    const x = padX + (seg.start / total) * chartWidth;
                    const w = Math.max(((seg.end - seg.start) / total) * chartWidth, 2);
                    const color = seg.isIdle
                      ? 'url(#idleHatch)'
                      : colorByProcessId.get(seg.processId) || '#38BDF8';
                    const isHighlighted =
                      currentSnapshot && currentSnapshot.time === seg.start && currentSnapshot.runningProcessId === seg.processId;

                    return (
                      <g key={`${seg.processId}-${seg.start}-${idx}`}>
                        <rect
                          x={x}
                          y={barY}
                          width={w}
                          height={barH}
                          rx={4}
                          fill={color}
                          fillOpacity={seg.isIdle ? 0.5 : 0.22}
                          stroke={isHighlighted ? '#FFFFFF' : seg.isIdle ? '#475569' : color}
                          strokeWidth={isHighlighted ? 2.2 : 1.5}
                        >
                          <title>
                            {seg.processId}: [{seg.start} → {seg.end}] (duration {seg.duration})
                          </title>
                        </rect>

                        {w >= 24 && (
                          <text
                            x={x + w / 2}
                            y={barY + barH / 2 + 4}
                            textAnchor="middle"
                            fill={seg.isIdle ? '#94A3B8' : '#F8FAFC'}
                            fontSize="11"
                            fontFamily="JetBrains Mono, monospace"
                            fontWeight="600"
                          >
                            {seg.processId}
                          </text>
                        )}

                        {/* Start tick */}
                        <text
                          x={x}
                          y={barY + barH + 18}
                          textAnchor="middle"
                          fill="#94A3B8"
                          fontSize="10"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {seg.start}
                        </text>
                      </g>
                    );
                  })}

                  {/* Final end tick */}
                  <text
                    x={padX + chartWidth}
                    y={barY + barH + 18}
                    textAnchor="middle"
                    fill="#38BDF8"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="700"
                  >
                    {simResult.metrics.totalTime}
                  </text>
                </svg>
              );
            })()}
          </div>

          {/* Step-by-step Ready Queue Timeline */}
          <div className="rounded-lg border border-[#1E293B] bg-[#0B0F17] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200">
                Step-by-Step Ready Queue Timeline
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setTimelineStep((s) => Math.max(0, s - 1))}
                  disabled={timelineStep <= 0}
                  className="p-1.5 rounded bg-[#131B2A] border border-[#1E293B] text-slate-300 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => {
                    if (timelineStep >= simResult.timeline.length - 1) setTimelineStep(0);
                    setPlayingTimeline((p) => !p);
                  }}
                  className="px-2.5 py-1 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-mono flex items-center gap-1"
                >
                  {playingTimeline ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{playingTimeline ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  onClick={() => setTimelineStep((s) => Math.min(simResult.timeline.length - 1, s + 1))}
                  disabled={timelineStep >= simResult.timeline.length - 1}
                  className="p-1.5 rounded bg-[#131B2A] border border-[#1E293B] text-slate-300 disabled:opacity-40"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono text-slate-400">
                  Step {timelineStep + 1} / {simResult.timeline.length}
                </span>
              </div>
            </div>

            {currentSnapshot && (
              <div className="flex flex-wrap items-center gap-4 text-xs font-mono pt-1">
                <div className="px-2.5 py-1 rounded bg-[#131B2A] border border-[#1E293B] text-cyan-300">
                  t = {currentSnapshot.time}
                </div>
                <div className="px-2.5 py-1 rounded bg-[#131B2A] border border-[#1E293B] text-slate-300">
                  Event: <span className="text-white">{currentSnapshot.event}</span>
                </div>
                <div className="px-2.5 py-1 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                  Running CPU: {currentSnapshot.runningProcessId}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-slate-400">Ready Queue:</span>
                  {currentSnapshot.readyQueue.length === 0 ? (
                    <span className="text-slate-500">[empty]</span>
                  ) : (
                    currentSnapshot.readyQueue.map((pid, idx) => (
                      <span
                        key={`${pid}-${idx}`}
                        className="px-2 py-0.5 rounded bg-[#131B2A] border border-[#1E293B] text-slate-200"
                      >
                        {pid}
                      </span>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Aggregate Metrics Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3 font-mono">
            <div className="rounded-lg bg-[#0B0F17] border border-[#1E293B] p-3">
              <div className="text-[10px] text-slate-400 uppercase">Avg Turnaround</div>
              <div className="text-base font-bold text-cyan-300 mt-0.5">{simResult.metrics.avgTurnaroundTime}</div>
            </div>
            <div className="rounded-lg bg-[#0B0F17] border border-[#1E293B] p-3">
              <div className="text-[10px] text-slate-400 uppercase">Avg Waiting</div>
              <div className="text-base font-bold text-emerald-300 mt-0.5">{simResult.metrics.avgWaitingTime}</div>
            </div>
            <div className="rounded-lg bg-[#0B0F17] border border-[#1E293B] p-3">
              <div className="text-[10px] text-slate-400 uppercase">Avg Response</div>
              <div className="text-base font-bold text-amber-300 mt-0.5">{simResult.metrics.avgResponseTime}</div>
            </div>
            <div className="rounded-lg bg-[#0B0F17] border border-[#1E293B] p-3">
              <div className="text-[10px] text-slate-400 uppercase">CPU Utilization</div>
              <div className="text-base font-bold text-white mt-0.5">{simResult.metrics.cpuUtilizationPercent}%</div>
            </div>
            <div className="rounded-lg bg-[#0B0F17] border border-[#1E293B] p-3">
              <div className="text-[10px] text-slate-400 uppercase">Context Switches</div>
              <div className="text-base font-bold text-slate-200 mt-0.5">{simResult.metrics.contextSwitches}</div>
            </div>
            <div className="rounded-lg bg-[#0B0F17] border border-[#1E293B] p-3">
              <div className="text-[10px] text-slate-400 uppercase">Throughput</div>
              <div className="text-base font-bold text-slate-200 mt-0.5">{simResult.metrics.throughput}/u</div>
            </div>
          </div>

          {/* Per-Process Metrics Table */}
          <div className="overflow-x-auto border border-[#1E293B] rounded-lg">
            <table className="w-full text-left border-collapse text-xs font-mono">
              <thead>
                <tr className="bg-[#0B0F17] border-b border-[#1E293B] text-[11px] uppercase text-slate-400">
                  <th className="py-2 px-3">PID</th>
                  <th className="py-2 px-3">AT</th>
                  <th className="py-2 px-3">BT</th>
                  <th className="py-2 px-3">Prio</th>
                  <th className="py-2 px-3">Start</th>
                  <th className="py-2 px-3">CT</th>
                  <th className="py-2 px-3 text-cyan-300">TAT (CT-AT)</th>
                  <th className="py-2 px-3 text-emerald-300">WT (TAT-BT)</th>
                  <th className="py-2 px-3 text-amber-300">RT (Start-AT)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {simResult.processes.map((p) => (
                  <tr key={p.id} className="hover:bg-[#1B263B]/30">
                    <td className="py-2 px-3 font-semibold text-white">{p.id}</td>
                    <td className="py-2 px-3 text-slate-300">{p.arrivalTime}</td>
                    <td className="py-2 px-3 text-slate-300">{p.burstTime}</td>
                    <td className="py-2 px-3 text-slate-300">{p.priority}</td>
                    <td className="py-2 px-3 text-slate-300">{p.startTime}</td>
                    <td className="py-2 px-3 text-slate-200">{p.completionTime}</td>
                    <td className="py-2 px-3 text-cyan-300 font-semibold">{p.turnaroundTime}</td>
                    <td className="py-2 px-3 text-emerald-300 font-semibold">{p.waitingTime}</td>
                    <td className="py-2 px-3 text-amber-300 font-semibold">{p.responseTime}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Multi-Algorithm Comparison Bar Chart */}
      {compareResult && (
        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-indigo-400" />
              Multi-Algorithm Performance Comparison (q = {compareResult.timeQuantum})
            </h2>
            <div className="flex flex-wrap gap-2 text-[11px] font-mono">
              <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                Best WT: {compareResult.summary.bestAvgWaitingTime.algorithm} ({compareResult.summary.bestAvgWaitingTime.value})
              </span>
              <span className="px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-cyan-300">
                Best TAT: {compareResult.summary.bestAvgTurnaroundTime.algorithm} ({compareResult.summary.bestAvgTurnaroundTime.value})
              </span>
            </div>
          </div>

          <div className="h-64 bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="algorithm" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#131B2A',
                    borderColor: '#1E293B',
                    color: '#F8FAFC',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Avg TAT" fill="#38BDF8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Avg WT" fill="#10B981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Avg RT" fill="#F59E0B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Real User-Space Workload Dispatcher Results */}
      {(dispatchResult || liveDispatchLog.length > 0) && (
        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-emerald-400" />
              Real User-Space Workload Dispatcher (Theoretical vs. Wall-Clock)
            </h2>
            {dispatchResult && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                {dispatchResult.executionMode} • Total: {dispatchResult.totalActualMs}ms (Theoretical: {dispatchResult.totalTheoreticalMs}ms)
              </span>
            )}
          </div>

          <div className="rounded-lg border border-cyan-500/20 bg-cyan-500/5 px-3 py-2 flex items-center gap-2 text-xs text-cyan-200">
            <Info className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>
              Each non-idle Gantt slice spawns a real CPU-bound worker process computing prime numbers for <code className="font-mono">duration × {burstScaleMs}ms</code> and records true wall-clock execution time.
            </span>
          </div>

          {dispatchResult && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="overflow-x-auto border border-[#1E293B] rounded-lg">
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead>
                    <tr className="bg-[#0B0F17] border-b border-[#1E293B] text-[11px] uppercase text-slate-400">
                      <th className="py-2 px-3">PID</th>
                      <th className="py-2 px-3">Burst Units</th>
                      <th className="py-2 px-3">Theoretical</th>
                      <th className="py-2 px-3 text-emerald-300">Actual Wall</th>
                      <th className="py-2 px-3">Overhead</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B]/60">
                    {dispatchResult.processComparison.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2 px-3 font-semibold text-white">{row.id}</td>
                        <td className="py-2 px-3 text-slate-300">{row.burstUnits}</td>
                        <td className="py-2 px-3 text-slate-300">{row.theoreticalBurstMs} ms</td>
                        <td className="py-2 px-3 text-emerald-300 font-semibold">{row.actualExecutionMs} ms</td>
                        <td className="py-2 px-3 text-amber-300">
                          {row.overheadMs >= 0 ? `+${row.overheadMs}` : row.overheadMs} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3 font-mono text-[11px] max-h-52 overflow-y-auto space-y-1.5">
                {liveDispatchLog.length === 0 ? (
                  <div className="text-slate-500">Dispatch slices completed.</div>
                ) : (
                  liveDispatchLog.map((line, i) => (
                    <div key={i} className="text-slate-300">
                      {line}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

