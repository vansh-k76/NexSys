import { useState, useEffect, useMemo } from 'react';
import { Socket } from 'socket.io-client';
import {
  Activity,
  Terminal,
  Cpu,
  Layers,
  Wifi,
  CheckCircle2,
  Play,
  Clock,
  ArrowRight,
  RefreshCw,
  Server,
  Gauge,
  Search,
  Monitor,
} from 'lucide-react';
import { AreaChart, Area, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { HealthResponse, HostProcessRow, HostTelemetrySnapshot, PingPongLog, TelemetryHistoryPoint } from '../types/nexsys';

interface OverviewPageProps {
  health: HealthResponse | null;
  socket: Socket | null;
  socketConnected: boolean;
  logs: PingPongLog[];
  testingRest: boolean;
  testingSocket: boolean;
  onRestPing: () => void;
  onSocketPing: () => void;
  onNavigateScheduler?: () => void;
}

function CpuRadialGauge({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;
  const strokeColor = clamped > 80 ? '#F43F5E' : clamped > 50 ? '#F59E0B' : '#22D3EE';

  return (
    <div className="relative w-28 h-28 flex items-center justify-center shrink-0">
      <svg className="w-28 h-28 -rotate-90" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={radius} stroke="#1E293B" strokeWidth="8" fill="none" />
        <circle
          cx="50"
          cy="50"
          r={radius}
          stroke={strokeColor}
          strokeWidth="8"
          strokeLinecap="round"
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-lg font-mono font-bold text-white">{clamped.toFixed(1)}%</span>
        <span className="text-[10px] font-mono text-slate-400">CPU</span>
      </div>
    </div>
  );
}

export function OverviewPage({
  health,
  socket,
  socketConnected,
  logs,
  testingRest,
  testingSocket,
  onRestPing,
  onSocketPing,
  onNavigateScheduler,
}: OverviewPageProps) {
  const [telemetry, setTelemetry] = useState<HostTelemetrySnapshot | null>(null);
  const [sparkline, setSparkline] = useState<Array<{ time: string; cpu: number; memPct: number }>>([]);
  const [probing, setProbing] = useState(false);

  // Live Host PC Processes state (Synchronized Task Manager)
  const [hostProcesses, setHostProcesses] = useState<HostProcessRow[]>([]);
  const [loadingHost, setLoadingHost] = useState(false);
  const [hostSearch, setHostSearch] = useState('');
  const [autoSync, setAutoSync] = useState(true);

  const fetchHostProcesses = async () => {
    setLoadingHost(true);
    try {
      const res = await fetch('/api/processes/host');
      if (res.ok) {
        const json = await res.json();
        setHostProcesses(json.processes || []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingHost(false);
    }
  };

  useEffect(() => {
    fetchHostProcesses();
  }, []);

  useEffect(() => {
    if (!autoSync) return;
    const timer = setInterval(() => {
      fetchHostProcesses();
    }, 3000);
    return () => clearInterval(timer);
  }, [autoSync]);

  const filteredHostProcesses = useMemo(() => {
    if (!hostSearch.trim()) return hostProcesses;
    const q = hostSearch.toLowerCase().trim();
    return hostProcesses.filter(
      (p) => p.name.toLowerCase().includes(q) || String(p.pid).includes(q)
    );
  }, [hostProcesses, hostSearch]);

  const handleKillHost = async (pid: number, name: string) => {
    if (!confirm(`Are you sure you want to terminate host process "${name}" (PID: ${pid})?`)) return;
    try {
      const res = await fetch('/api/processes/host/kill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pid }),
      });
      if (res.ok) {
        await fetchHostProcesses();
      }
    } catch {
      // ignore
    }
  };

  const pushTelemetryTick = (snap: HostTelemetrySnapshot) => {
    setTelemetry(snap);
    const memPct = snap.memory.usedPercent;
    const label = new Date(snap.timestamp).toLocaleTimeString();
    setSparkline((prev) => [...prev.slice(-29), { time: label, cpu: snap.cpu.totalPercent, memPct }]);
  };

  useEffect(() => {
    (async () => {
      try {
        const [curRes, histRes] = await Promise.all([
          fetch('/api/telemetry/current'),
          fetch('/api/telemetry/history?limit=30'),
        ]);
        if (histRes.ok) {
          const histJson = await histRes.json();
          const pts: TelemetryHistoryPoint[] = histJson.data || [];
          setSparkline(
            pts.map((p) => ({
              time: new Date(p.recordedAt + 'Z').toLocaleTimeString(),
              cpu: p.cpuPercent,
              memPct: p.memoryTotalMb > 0 ? Number(((p.memoryUsedMb / p.memoryTotalMb) * 100).toFixed(2)) : 0,
            }))
          );
        }
        if (curRes.ok) {
          const curJson = await curRes.json();
          pushTelemetryTick(curJson.data);
        }
      } catch {
        // ignore initial load error
      }
    })();
  }, []);

  useEffect(() => {
    if (!socket) return;
    const handler = (snap: HostTelemetrySnapshot) => {
      pushTelemetryTick(snap);
    };
    socket.on('metrics:updated', handler);
    return () => {
      socket.off('metrics:updated', handler);
    };
  }, [socket]);

  // Phase 10: Automatic REST polling fallback when WebSocket connection drops
  useEffect(() => {
    if (socketConnected) return;
    const fallbackTimer = setInterval(async () => {
      try {
        const res = await fetch('/api/telemetry/current');
        if (res.ok) {
          const json = await res.json();
          if (json?.data) {
            pushTelemetryTick(json.data);
          }
        }
      } catch {
        // transient fallback polling error
      }
    }, 2500);
    return () => clearInterval(fallbackTimer);
  }, [socketConnected]);

  const handleManualProbe = async () => {
    setProbing(true);
    try {
      const res = await fetch('/api/telemetry/probe', { method: 'POST' });
      if (res.ok) {
        const json = await res.json();
        pushTelemetryTick(json.data);
      }
    } finally {
      setProbing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#1E293B] bg-gradient-to-r from-[#131B2A] to-[#162032] p-6 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Gauge className="w-5 h-5 text-cyan-400" />
              <h1 className="text-2xl font-bold tracking-tight text-white">
                NexSys Overview &amp; Live Host Telemetry
              </h1>
              {telemetry && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                  {telemetry.source}
                </span>
              )}
            </div>
            <p className="text-slate-400 text-sm mt-1 max-w-2xl">
              Real-time host CPU, memory, load average, resource usage (`rusage`), active processes/threads, and workload queue streamed every 1s via Socket.io.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={handleManualProbe}
              disabled={probing}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B0F17] border border-[#1E293B] hover:border-cyan-500/40 text-xs font-mono text-slate-200 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${probing ? 'animate-spin' : ''}`} />
              Sample Now
            </button>
            <div className="flex items-center gap-2 text-xs font-mono bg-[#0B0F17]/70 border border-[#1E293B] px-3 py-2 rounded-lg text-slate-300">
              <Clock className="w-4 h-4 text-cyan-400" />
              <span>{health?.timestamp ? new Date(health.timestamp).toLocaleTimeString() : '...'}</span>
            </div>
            <button
              onClick={onNavigateScheduler}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-medium transition"
            >
              <span>CPU Scheduler</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Live Telemetry Gauges & Sparklines */}
      {telemetry && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* CPU Radial Gauge + Breakdown */}
          <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 flex items-center gap-5">
            <CpuRadialGauge percent={telemetry.cpu.totalPercent} />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="text-sm font-semibold text-white">CPU Utilization (Brain Activity)</div>
              <div className="text-[11px] font-mono text-slate-400 truncate" title={telemetry.cpu.model}>
                {telemetry.cpu.cores} Cores — {telemetry.cpu.model}
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono">
                <div className="text-cyan-300" title="Work done by your apps">Apps (User): {telemetry.cpu.userPercent}%</div>
                <div className="text-amber-300" title="Work done by OS hardware management">OS Core (Sys): {telemetry.cpu.systemPercent}%</div>
                <div className="text-rose-300" title="Waiting for slow disk or network">Waiting I/O: {telemetry.cpu.iowaitPercent}%</div>
                <div className="text-slate-400" title="Free spare capacity">Free (Idle): {telemetry.cpu.idlePercent}%</div>
              </div>
            </div>
          </div>

          {/* Memory Allocation Bar + rusage */}
          <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-white">RAM Workspace (Memory)</span>
              <span className="text-xs font-mono text-cyan-300">
                {telemetry.memory.usedMb.toFixed(0)} / {telemetry.memory.totalMb.toFixed(0)} MB ({telemetry.memory.usedPercent}%)
              </span>
            </div>
            <div className="w-full h-3.5 rounded-full bg-[#0B0F17] border border-[#1E293B] overflow-hidden">
              <div
                style={{ width: `${Math.min(100, telemetry.memory.usedPercent)}%` }}
                className="h-full bg-gradient-to-r from-cyan-500 to-indigo-500 transition-all duration-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-slate-400">
              <div>Free RAM Left: {telemetry.memory.availableMb.toFixed(0)} MB</div>
              <div>Task Queue (Load): {telemetry.loadavg.load1m} / {telemetry.loadavg.load5m}</div>
              <div>App Footprint (RSS): {(telemetry.rusage.maxRssKb / 1024).toFixed(1)} MB</div>
              <div>Task Swaps: {telemetry.rusage.voluntaryCtxSwitches}</div>
            </div>
          </div>

          {/* Active Counters */}
          <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-white flex items-center gap-2">
                <Server className="w-4 h-4 text-cyan-400" /> Host &amp; Engine Counters
              </span>
              <span className="text-[10px] font-mono text-slate-400">Up {Math.floor(telemetry.uptimeSec / 60)}m</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-2.5">
                <div className="text-[10px] font-mono text-slate-500">
                  {telemetry.workloads.activeProcesses > 0 ? 'ACTIVE PROCS' : 'HOST PC PROCS'}
                </div>
                <div className="text-lg font-mono font-bold text-cyan-400">
                  {telemetry.workloads.activeProcesses > 0
                    ? telemetry.workloads.activeProcesses
                    : telemetry.workloads.hostProcesses ?? 0}
                </div>
              </div>
              <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-2.5">
                <div className="text-[10px] font-mono text-slate-500">ACTIVE THREADS</div>
                <div className="text-lg font-mono font-bold text-emerald-400">{telemetry.workloads.activeThreads}</div>
              </div>
              <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-2.5">
                <div className="text-[10px] font-mono text-slate-500">TOTAL WORKLOADS</div>
                <div className="text-lg font-mono font-bold text-white">{telemetry.workloads.totalWorkloads}</div>
              </div>
              <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-2.5">
                <div className="text-[10px] font-mono text-slate-500">RUNNING NOW</div>
                <div className="text-lg font-mono font-bold text-amber-300">{telemetry.workloads.runningWorkloads}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Real-time Mini Sparkline + Recent Workloads Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Live Telemetry Stream (CPU % &amp; Memory %)</h2>
            <span className="text-[10px] font-mono text-cyan-400">1s Socket.io Tick</span>
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={sparkline}>
                <XAxis dataKey="time" hide />
                <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0B0F17', borderColor: '#1E293B', fontSize: '12px' }} />
                <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#22D3EE" fill="#22D3EE" fillOpacity={0.18} />
                <Area type="monotone" dataKey="memPct" name="Memory %" stroke="#818CF8" fill="#818CF8" fillOpacity={0.14} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Recent Workloads Queue (SQLite)</h2>
            <span className="text-[10px] font-mono text-slate-400">
              {telemetry?.workloads.recentQueue.length || 0} recent
            </span>
          </div>
          <div className="space-y-1.5 max-h-44 overflow-y-auto">
            {(telemetry?.workloads.recentQueue || []).length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">No workloads dispatched yet.</div>
            ) : (
              telemetry!.workloads.recentQueue.map((w) => (
                <div
                  key={w.id}
                  className="flex items-center justify-between gap-2 bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs"
                >
                  <div className="truncate">
                    <span className="font-mono text-cyan-400 mr-2">[{w.type}]</span>
                    <span className="text-slate-200">{w.name}</span>
                  </div>
                  <span
                    className={`font-mono text-[10px] px-2 py-0.5 rounded shrink-0 ${
                      w.status === 'COMPLETED'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : w.status === 'RUNNING'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {w.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Live Host PC Process Monitor (Synchronized Task Manager) */}
      <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Monitor className="w-5 h-5 text-emerald-400" />
              <h2 className="text-base font-semibold text-white">Live Host PC Process Manager</h2>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                {hostProcesses.length > 0 ? `${hostProcesses.length} Active PC Processes` : 'Synchronizing...'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Live tasks and background services currently running on your host machine, sorted by memory footprint.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 bg-[#0B0F17] px-3 py-1.5 rounded-lg border border-[#1E293B]">
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                value={hostSearch}
                onChange={(e) => setHostSearch(e.target.value)}
                placeholder="Filter by name or PID..."
                className="bg-transparent text-xs text-white placeholder-slate-500 outline-none w-36 font-mono"
              />
              {hostSearch && (
                <button onClick={() => setHostSearch('')} className="text-[10px] text-slate-400 hover:text-white">
                  ✕
                </button>
              )}
            </div>

            <label className="flex items-center gap-1.5 text-xs font-mono text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSync}
                onChange={(e) => setAutoSync(e.target.checked)}
                className="rounded border-[#1E293B] text-cyan-500 focus:ring-0"
              />
              <span>Auto-Sync</span>
            </label>

            <button
              onClick={fetchHostProcesses}
              disabled={loadingHost}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/25 text-xs font-mono transition disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingHost ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Processes Table */}
        <div className="overflow-x-auto max-h-[360px] border border-[#1E293B] rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[#0B0F17] text-slate-400 sticky top-0 border-b border-[#1E293B] font-mono text-[11px] uppercase">
              <tr>
                <th className="py-2.5 px-3">PID</th>
                <th className="py-2.5 px-3">Process Name</th>
                <th className="py-2.5 px-3">Memory (RAM)</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">State</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]/70 font-mono text-slate-200">
              {filteredHostProcesses.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500 font-sans">
                    {loadingHost ? 'Synchronizing host PC processes...' : 'No matching processes found.'}
                  </td>
                </tr>
              ) : (
                filteredHostProcesses.slice(0, 50).map((hp: HostProcessRow) => (
                  <tr key={hp.pid} className="hover:bg-[#1A2333]/50 transition">
                    <td className="py-2 px-3 text-cyan-400 font-bold">{hp.pid}</td>
                    <td className="py-2 px-3 text-white font-semibold flex items-center gap-2">
                      <Monitor className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{hp.name}</span>
                    </td>
                    <td className="py-2 px-3 text-slate-300">{hp.memory}</td>
                    <td className="py-2 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] ${
                          hp.isSystem
                            ? 'bg-slate-800 text-slate-400'
                            : 'bg-cyan-500/10 text-cyan-300 border border-cyan-500/20'
                        }`}
                      >
                        {hp.isSystem ? 'System Service' : 'User Application'}
                      </span>
                    </td>
                    <td className="py-2 px-3">
                      <span className="px-2 py-0.5 rounded text-[10px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        {hp.state}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right">
                      {!hp.isSystem && (
                        <button
                          onClick={() => handleKillHost(hp.pid, hp.name)}
                          className="px-2 py-1 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-[11px] transition"
                          title="Terminate Process"
                        >
                          End Task
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="text-[11px] text-slate-500 font-mono flex items-center justify-between px-1">
          <span>Showing top {Math.min(filteredHostProcesses.length, 50)} of {hostProcesses.length} host processes</span>
          <span>Synchronized directly with host OS</span>
        </div>
      </div>

      {/* 3-Tier Architecture Health Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Layers className="w-4 h-4 text-cyan-400" />
              <span>Frontend Layer</span>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              ACTIVE
            </span>
          </div>
          <p className="text-xs text-slate-400">React + Vite + TypeScript + Tailwind CSS cockpit dashboard.</p>
          <div className="text-xs font-mono bg-[#0B0F17] p-2.5 rounded border border-[#1E293B] text-slate-300 space-y-1">
            <div>Vite Dev Server: <span className="text-cyan-400">Port 5173</span></div>
            <div>State Transport: <span className="text-cyan-400">HTTP &amp; WebSocket</span></div>
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Cpu className="w-4 h-4 text-cyan-400" />
              <span>Backend Orchestrator</span>
            </div>
            <span
              className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                health?.status === 'ok'
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
              }`}
            >
              {health?.status === 'ok' ? 'HEALTHY' : 'CONNECTING'}
            </span>
          </div>
          <p className="text-xs text-slate-400">Node.js + Express API + Socket.io gateway with Zod validation.</p>
          <div className="text-xs font-mono bg-[#0B0F17] p-2.5 rounded border border-[#1E293B] text-slate-300 space-y-1">
            <div>Server: <span className="text-cyan-400">Port 5000 ({health?.hostOs || 'host'})</span></div>
            <div>Database: <span className="text-emerald-400">{health?.services.database || '...'}</span></div>
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Terminal className="w-4 h-4 text-cyan-400" />
              <span>Execution Engine Bridge</span>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              {health?.services.executionMode || 'CHECKING'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            C++17 POSIX Engine (`fork`, `pthread`, `ProcFS` probe) with host supervisor fallback.
          </p>
          <div className="text-xs font-mono bg-[#0B0F17] p-2.5 rounded border border-[#1E293B] text-slate-300 space-y-1">
            <div>Protocol: <span className="text-cyan-400">JSON-stdio-v1</span></div>
            <div>Bridge State: <span className="text-cyan-400">{health?.services.engineBridge || '...'}</span></div>
          </div>
        </div>
      </div>

      {/* Handshake Verification */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-400" />
              End-to-End Handshake Verification
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Test communication across both REST HTTP and real-time WebSocket channels.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              onClick={onRestPing}
              disabled={testingRest}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 text-xs font-medium transition disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {testingRest ? 'Sending REST Probe...' : 'Execute REST Ping'}
            </button>

            <button
              onClick={onSocketPing}
              disabled={testingSocket || !socketConnected}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 text-xs font-medium transition disabled:opacity-50"
            >
              <Wifi className="w-3.5 h-3.5" />
              {testingSocket ? 'Emitting Socket Ping...' : 'Execute WebSocket Ping'}
            </button>
          </div>

          <div className="pt-3 border-t border-[#1E293B] space-y-2">
            <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
              Active Phase Modules (P1–P8)
            </h3>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Processes, CPU Scheduling, Synchronization, Deadlocks, Memory, Storage &amp; Live Telemetry active.</span>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-6 flex flex-col space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Terminal className="w-4 h-4 text-cyan-400" />
              Handshake Event Stream Log
            </h2>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400">
              {logs.length} Events Logged
            </span>
          </div>

          <div className="flex-1 bg-[#0B0F17] rounded-lg border border-[#1E293B] p-3 font-mono text-xs overflow-y-auto max-h-[260px] space-y-2">
            {logs.length === 0 ? (
              <div className="h-full flex items-center justify-center text-slate-500 py-10">
                Click &apos;Execute REST Ping&apos; or &apos;Execute WebSocket Ping&apos; to observe live events.
              </div>
            ) : (
              logs.map((log) => (
                <div
                  key={log.id}
                  className="p-2 rounded bg-[#131B2A] border border-[#1E293B] flex items-start justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                          log.type === 'WEBSOCKET'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-cyan-500/20 text-cyan-300'
                        }`}
                      >
                        {log.type}
                      </span>
                      <span className="text-slate-400 text-[11px]">{log.timestamp}</span>
                    </div>
                    <p className="text-slate-200 text-xs mt-1">{log.message}</p>
                  </div>
                  <div className="text-right text-[11px] text-cyan-400 shrink-0 font-medium">{log.latencyMs} ms</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
