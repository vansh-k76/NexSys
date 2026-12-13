import { useState, useEffect } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Plus,
  Minus,
  Network,
  Info,
  AlertTriangle,
} from 'lucide-react';
import {
  BankersRequestResult,
  BankersSafetyResult,
  DeadlockDetectionResult,
  RagGraphData,
  SafetyStep,
} from '../types/nexsys';

const PRESETS = {
  safeClassic: {
    mode: 'BANKERS' as const,
    allocation: [
      [0, 1, 0],
      [2, 0, 0],
      [3, 0, 2],
      [2, 1, 1],
      [0, 0, 2],
    ],
    max: [
      [7, 5, 3],
      [3, 2, 2],
      [9, 0, 2],
      [2, 2, 2],
      [4, 3, 3],
    ],
    available: [3, 3, 2],
  },
  unsafeNotDeadlocked: {
    mode: 'BANKERS' as const,
    allocation: [
      [2, 0, 0],
      [1, 2, 0],
      [1, 0, 2],
    ],
    max: [
      [5, 3, 2],
      [4, 4, 2],
      [3, 2, 4],
    ],
    available: [1, 1, 0],
  },
  singleCycle: {
    mode: 'DETECT' as const,
    allocation: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    request: [
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
    ],
    available: [0, 0, 0],
  },
  multiInstanceDeadlock: {
    mode: 'DETECT' as const,
    allocation: [
      [0, 1, 0],
      [2, 0, 0],
      [3, 0, 3],
      [2, 1, 1],
      [0, 0, 2],
    ],
    request: [
      [0, 0, 0],
      [2, 0, 2],
      [0, 0, 1],
      [1, 0, 0],
      [0, 0, 2],
    ],
    available: [0, 0, 0],
  },
};

export function DeadlockMonitorPage() {
  const [labMode, setLabMode] = useState<'BANKERS' | 'DETECT'>('BANKERS');
  const [allocation, setAllocation] = useState<number[][]>(PRESETS.safeClassic.allocation);
  const [maxOrRequest, setMaxOrRequest] = useState<number[][]>(PRESETS.safeClassic.max);
  const [available, setAvailable] = useState<number[]>(PRESETS.safeClassic.available);

  const [reqProcessIndex, setReqProcessIndex] = useState<number>(1);
  const [reqVector, setReqVector] = useState<number[]>([1, 0, 2]);

  const [safetyResult, setSafetyResult] = useState<BankersSafetyResult | null>(null);
  const [requestResult, setRequestResult] = useState<BankersRequestResult | null>(null);
  const [detectResult, setDetectResult] = useState<DeadlockDetectionResult | null>(null);

  const [playbackStep, setPlaybackStep] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const numProcs = allocation.length;
  const numRes = available.length;

  useEffect(() => {
    runSafetyCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeSteps: SafetyStep[] =
    labMode === 'BANKERS' ? safetyResult?.steps ?? [] : detectResult?.steps ?? [];

  useEffect(() => {
    if (!playing || activeSteps.length === 0) return;
    const timer = setInterval(() => {
      setPlaybackStep((prev) => {
        if (prev >= activeSteps.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [playing, activeSteps.length]);

  const applyPreset = (key: keyof typeof PRESETS) => {
    setErrorMsg(null);
    setRequestResult(null);
    setPlaying(false);
    setPlaybackStep(0);
    if (key === 'safeClassic' || key === 'unsafeNotDeadlocked') {
      const p = PRESETS[key];
      setLabMode('BANKERS');
      setAllocation(p.allocation.map((r) => [...r]));
      setMaxOrRequest(p.max.map((r) => [...r]));
      setAvailable([...p.available]);
      setReqVector(new Array(p.available.length).fill(0));
      setReqProcessIndex(0);
    } else {
      const p = PRESETS[key];
      setLabMode('DETECT');
      setAllocation(p.allocation.map((r) => [...r]));
      setMaxOrRequest(p.request.map((r) => [...r]));
      setAvailable([...p.available]);
    }
  };

  const handleAddProcess = () => {
    if (numProcs >= 8) return;
    setAllocation([...allocation, new Array(numRes).fill(0)]);
    setMaxOrRequest([...maxOrRequest, new Array(numRes).fill(1)]);
  };

  const handleRemoveProcess = () => {
    if (numProcs <= 1) return;
    setAllocation(allocation.slice(0, -1));
    setMaxOrRequest(maxOrRequest.slice(0, -1));
    if (reqProcessIndex >= numProcs - 1) setReqProcessIndex(0);
  };

  const handleAddResource = () => {
    if (numRes >= 6) return;
    setAllocation(allocation.map((r) => [...r, 0]));
    setMaxOrRequest(maxOrRequest.map((r) => [...r, 1]));
    setAvailable([...available, 1]);
    setReqVector([...reqVector, 0]);
  };

  const handleRemoveResource = () => {
    if (numRes <= 1) return;
    setAllocation(allocation.map((r) => r.slice(0, -1)));
    setMaxOrRequest(maxOrRequest.map((r) => r.slice(0, -1)));
    setAvailable(available.slice(0, -1));
    setReqVector(reqVector.slice(0, -1));
  };

  const updateCell = (matrix: 'ALLOC' | 'MAXREQ', r: number, c: number, val: number) => {
    const safeVal = Math.max(0, Number.isNaN(val) ? 0 : val);
    if (matrix === 'ALLOC') {
      setAllocation((prev) => prev.map((row, i) => (i === r ? row.map((v, j) => (j === c ? safeVal : v)) : row)));
    } else {
      setMaxOrRequest((prev) => prev.map((row, i) => (i === r ? row.map((v, j) => (j === c ? safeVal : v)) : row)));
    }
  };

  const runSafetyCheck = async () => {
    setErrorMsg(null);
    setRequestResult(null);
    setPlaying(false);
    try {
      const res = await fetch('/api/deadlocks/bankers/safety', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allocation, max: maxOrRequest, available }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.formErrors?.[0] || json.message || 'Safety check failed');
      } else {
        setSafetyResult(json.data);
        setPlaybackStep(0);
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const runResourceRequest = async () => {
    setErrorMsg(null);
    setPlaying(false);
    try {
      const res = await fetch('/api/deadlocks/bankers/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          allocation,
          max: maxOrRequest,
          available,
          processIndex: reqProcessIndex,
          request: reqVector.slice(0, numRes),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.formErrors?.[0] || json.message || 'Request check failed');
      } else {
        setRequestResult(json.data);
        setSafetyResult(json.data.safetyResult);
        setPlaybackStep(0);
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const runDetection = async () => {
    setErrorMsg(null);
    setPlaying(false);
    try {
      const res = await fetch('/api/deadlocks/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allocation, request: maxOrRequest, available }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.formErrors?.[0] || json.message || 'Detection failed');
      } else {
        setDetectResult(json.data);
        setPlaybackStep(0);
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const ragData: RagGraphData | null =
    labMode === 'BANKERS' ? safetyResult?.ragData ?? null : detectResult?.ragData ?? null;
  const currentStep = activeSteps[Math.min(playbackStep, Math.max(0, activeSteps.length - 1))] || null;

  return (
    <div className="space-y-6">
      {/* Banner */}
      <div className="rounded-xl border border-[#1E293B] bg-gradient-to-r from-[#131B2A] to-[#162032] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-bold text-white tracking-tight">
              Deadlock Monitor — Preventing &amp; Spotting System Traffic Jams
            </h1>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300">
              INTERACTIVE ALGORITHM SOLVER
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-3xl">
            Check if programs can finish without freezing (Banker&apos;s Safe Order check), test extra resource requests, and visually spot circular waiting chains on the Resource Graph.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button onClick={() => applyPreset('safeClassic')} className="px-2.5 py-1.5 rounded bg-[#0B0F17] hover:bg-[#1B263B] border border-[#1E293B] text-[11px] font-mono text-emerald-300">
            Safe (5P×3R)
          </button>
          <button onClick={() => applyPreset('unsafeNotDeadlocked')} className="px-2.5 py-1.5 rounded bg-[#0B0F17] hover:bg-[#1B263B] border border-[#1E293B] text-[11px] font-mono text-amber-300">
            Unsafe (Avoidance)
          </button>
          <button onClick={() => applyPreset('singleCycle')} className="px-2.5 py-1.5 rounded bg-[#0B0F17] hover:bg-[#1B263B] border border-[#1E293B] text-[11px] font-mono text-rose-300">
            Cycle (Deadlock)
          </button>
          <button onClick={() => applyPreset('multiInstanceDeadlock')} className="px-2.5 py-1.5 rounded bg-[#0B0F17] hover:bg-[#1B263B] border border-[#1E293B] text-[11px] font-mono text-rose-300">
            Multi-Inst Deadlock
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 flex items-center gap-2 text-xs text-rose-300">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Mode Switch + Matrix Editor */}
      <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] overflow-hidden">
        <div className="border-b border-[#1E293B] flex flex-wrap items-center justify-between px-4 bg-[#0B0F17]/50">
          <div className="flex">
            <button
              onClick={() => setLabMode('BANKERS')}
              className={`px-4 py-3 text-xs font-semibold border-b-2 transition ${
                labMode === 'BANKERS' ? 'border-cyan-400 text-cyan-300' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Banker&apos;s Avoidance (Allocation / Max / Available)
            </button>
            <button
              onClick={() => setLabMode('DETECT')}
              className={`px-4 py-3 text-xs font-semibold border-b-2 transition ${
                labMode === 'DETECT' ? 'border-cyan-400 text-cyan-300' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Deadlock Detection (Allocation / Request / Available)
            </button>
          </div>

          <div className="flex items-center gap-2 py-2 text-xs font-mono">
            <span className="text-slate-400">Procs ({numProcs}):</span>
            <button onClick={handleAddProcess} className="p-1 rounded bg-[#131B2A] border border-[#1E293B] text-cyan-300"><Plus className="w-3 h-3" /></button>
            <button onClick={handleRemoveProcess} className="p-1 rounded bg-[#131B2A] border border-[#1E293B] text-slate-300"><Minus className="w-3 h-3" /></button>
            <span className="text-slate-400 ml-2">Res ({numRes}):</span>
            <button onClick={handleAddResource} className="p-1 rounded bg-[#131B2A] border border-[#1E293B] text-cyan-300"><Plus className="w-3 h-3" /></button>
            <button onClick={handleRemoveResource} className="p-1 rounded bg-[#131B2A] border border-[#1E293B] text-slate-300"><Minus className="w-3 h-3" /></button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Allocation Matrix */}
            <div className="rounded-lg border border-[#1E293B] bg-[#0B0F17] p-3">
              <div className="text-[11px] font-mono uppercase text-emerald-300 mb-2">
                Allocation Matrix <span className="text-slate-400 normal-case font-sans">(Currently Holding)</span>
              </div>
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="text-slate-500">
                    <th className="py-1 text-left">Proc</th>
                    {Array.from({ length: numRes }, (_, j) => (
                      <th key={j} className="py-1 text-center">R{j}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {allocation.map((row, i) => (
                    <tr key={i}>
                      <td className="py-1 text-cyan-300 font-semibold">P{i}</td>
                      {row.map((val, j) => (
                        <td key={j} className="p-0.5 text-center">
                          <input
                            type="number"
                            min={0}
                            value={val}
                            onChange={(e) => updateCell('ALLOC', i, j, Number(e.target.value))}
                            className="w-12 text-center bg-[#131B2A] border border-[#1E293B] rounded py-1 text-slate-100"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Max or Request Matrix */}
            <div className="rounded-lg border border-[#1E293B] bg-[#0B0F17] p-3">
              <div className="text-[11px] font-mono uppercase text-amber-300 mb-2">
                {labMode === 'BANKERS' ? 'Max Claim (Total Needed to Finish)' : 'Current Request (Waiting For Now)'}
              </div>
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="text-slate-500">
                    <th className="py-1 text-left">Proc</th>
                    {Array.from({ length: numRes }, (_, j) => (
                      <th key={j} className="py-1 text-center">R{j}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {maxOrRequest.map((row, i) => (
                    <tr key={i}>
                      <td className="py-1 text-cyan-300 font-semibold">P{i}</td>
                      {row.map((val, j) => (
                        <td key={j} className="p-0.5 text-center">
                          <input
                            type="number"
                            min={0}
                            value={val}
                            onChange={(e) => updateCell('MAXREQ', i, j, Number(e.target.value))}
                            className="w-12 text-center bg-[#131B2A] border border-[#1E293B] rounded py-1 text-slate-100"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Available + Actions */}
            <div className="rounded-lg border border-[#1E293B] bg-[#0B0F17] p-3 flex flex-col justify-between space-y-4">
              <div>
                <div className="text-[11px] font-mono uppercase text-cyan-300 mb-2">Available (Spare Free Resources)</div>
                <div className="flex flex-wrap gap-2">
                  {available.map((val, j) => (
                    <div key={j} className="text-center font-mono text-xs">
                      <div className="text-[10px] text-slate-500 mb-0.5">R{j}</div>
                      <input
                        type="number"
                        min={0}
                        value={val}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          setAvailable((prev) => prev.map((x, idx) => (idx === j ? v : x)));
                        }}
                        className="w-12 text-center bg-[#131B2A] border border-[#1E293B] rounded py-1 text-slate-100"
                      />
                    </div>
                  ))}
                </div>

                {labMode === 'BANKERS' && (
                  <div className="mt-4 pt-3 border-t border-[#1E293B] space-y-2">
                    <div className="text-[11px] font-mono uppercase text-slate-300">Dynamic Resource Request</div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                      <select
                        value={reqProcessIndex}
                        onChange={(e) => setReqProcessIndex(Number(e.target.value))}
                        className="bg-[#131B2A] border border-[#1E293B] rounded px-2 py-1 text-cyan-300"
                      >
                        {allocation.map((_, i) => (
                          <option key={i} value={i}>P{i}</option>
                        ))}
                      </select>
                      {Array.from({ length: numRes }, (_, j) => (
                        <input
                          key={j}
                          type="number"
                          min={0}
                          value={reqVector[j] ?? 0}
                          onChange={(e) => {
                            const v = Math.max(0, Number(e.target.value) || 0);
                            setReqVector((prev) => {
                              const next = [...prev];
                              next[j] = v;
                              return next;
                            });
                          }}
                          className="w-11 text-center bg-[#131B2A] border border-[#1E293B] rounded py-1 text-slate-100"
                        />
                      ))}
                      <button
                        onClick={runResourceRequest}
                        className="px-3 py-1 rounded bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/40 text-indigo-300 font-semibold"
                      >
                        Test Request
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {labMode === 'BANKERS' ? (
                <button
                  onClick={runSafetyCheck}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-semibold transition"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Run Banker&apos;s Safety Algorithm</span>
                </button>
              ) : (
                <button
                  onClick={runDetection}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-semibold transition"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Run Deadlock Detection</span>
                </button>
              )}
            </div>
          </div>

          {/* Result Banners */}
          {labMode === 'BANKERS' && requestResult && (
            <div
              className={`rounded-lg border px-4 py-3 text-xs flex items-start gap-2.5 ${
                requestResult.granted
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              }`}
            >
              {requestResult.granted ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
              <div>
                <strong className="font-mono">{requestResult.decision}:</strong> {requestResult.reason}
              </div>
            </div>
          )}

          {labMode === 'BANKERS' && safetyResult && (
            <div
              className={`rounded-lg border px-4 py-3 text-xs flex items-start gap-2.5 ${
                safetyResult.isSafe
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
              }`}
            >
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  {safetyResult.isSafe
                    ? `SAFE STATE — Sequence: <${safetyResult.safeSequence.join(' → ')}>`
                    : 'UNSAFE STATE — No guaranteed safe sequence'}
                </div>
                <div className="mt-1 opacity-90">{safetyResult.explanation}</div>
              </div>
            </div>
          )}

          {labMode === 'DETECT' && detectResult && (
            <div
              className={`rounded-lg border px-4 py-3 text-xs flex items-start gap-2.5 ${
                detectResult.deadlockDetected
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              }`}
            >
              {detectResult.deadlockDetected ? <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" /> : <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
              <div>
                <div className="font-semibold font-mono">
                  {detectResult.deadlockDetected ? 'DEADLOCK DETECTED' : 'NO DEADLOCK'} ({detectResult.detectionMethod})
                </div>
                <div className="mt-1">{detectResult.explanation}</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Resource Allocation Graph (SVG) + Step-by-Step Playback */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* RAG Visualizer */}
        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Network className="w-4 h-4 text-cyan-400" />
              Resource Allocation Graph (RAG)
            </h2>
            <div className="flex items-center gap-3 text-[10px] font-mono">
              <span className="text-emerald-400">● R→P Alloc</span>
              <span className="text-amber-400">● P→R {labMode === 'BANKERS' ? 'Need' : 'Request'}</span>
              <span className="text-rose-400">● Deadlocked</span>
            </div>
          </div>

          <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3 overflow-x-auto">
            {ragData ? (
              <svg viewBox="0 0 560 320" className="w-full min-w-[460px] h-72">
                <defs>
                  <marker id="arrowAlloc" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                    <path d="M0,0 L0,6 L7,3 z" fill="#10B981" />
                  </marker>
                  <marker id="arrowReq" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                    <path d="M0,0 L0,6 L7,3 z" fill="#F59E0B" />
                  </marker>
                  <marker id="arrowCycle" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                    <path d="M0,0 L0,6 L7,3 z" fill="#EF4444" />
                  </marker>
                </defs>

                {(() => {
                  const pCount = ragData.processes.length;
                  const rCount = ragData.resources.length;
                  const pPos = new Map<string, { x: number; y: number }>();
                  const rPos = new Map<string, { x: number; y: number }>();

                  ragData.processes.forEach((p, idx) => {
                    const y = ((idx + 1) / (pCount + 1)) * 290 + 15;
                    pPos.set(p.id, { x: 115, y });
                  });
                  ragData.resources.forEach((r, idx) => {
                    const y = ((idx + 1) / (rCount + 1)) * 290 + 15;
                    rPos.set(r.id, { x: 435, y });
                  });

                  return (
                    <>
                      {ragData.edges.map((e) => {
                        const fromPt = e.kind === 'ALLOCATION' ? rPos.get(e.from) : pPos.get(e.from);
                        const toPt = e.kind === 'ALLOCATION' ? pPos.get(e.to) : rPos.get(e.to);
                        if (!fromPt || !toPt) return null;

                        const offset = e.kind === 'ALLOCATION' ? -7 : 7;
                        const x1 = fromPt.x + (e.kind === 'ALLOCATION' ? -30 : 22);
                        const y1 = fromPt.y + offset;
                        const x2 = toPt.x + (e.kind === 'ALLOCATION' ? 24 : -32);
                        const y2 = toPt.y + offset;
                        const stroke = e.inCycle ? '#EF4444' : e.kind === 'ALLOCATION' ? '#10B981' : '#F59E0B';
                        const marker = e.inCycle ? 'url(#arrowCycle)' : e.kind === 'ALLOCATION' ? 'url(#arrowAlloc)' : 'url(#arrowReq)';

                        return (
                          <g key={e.id}>
                            <line
                              x1={x1}
                              y1={y1}
                              x2={x2}
                              y2={y2}
                              stroke={stroke}
                              strokeWidth={e.inCycle ? 2 : 1.4}
                              strokeDasharray={e.kind === 'REQUEST' ? '4 3' : undefined}
                              markerEnd={marker}
                              opacity={0.85}
                            />
                            {e.count > 1 && (
                              <text
                                x={(x1 + x2) / 2}
                                y={(y1 + y2) / 2 - 4}
                                textAnchor="middle"
                                fill={stroke}
                                fontSize="9"
                                fontFamily="JetBrains Mono"
                              >
                                ×{e.count}
                              </text>
                            )}
                          </g>
                        );
                      })}

                      {/* Process Circles */}
                      {ragData.processes.map((p) => {
                        const pos = pPos.get(p.id)!;
                        return (
                          <g key={p.id}>
                            <circle
                              cx={pos.x}
                              cy={pos.y}
                              r={20}
                              fill={p.deadlocked ? 'rgba(239,68,68,0.2)' : 'rgba(56,189,248,0.14)'}
                              stroke={p.deadlocked ? '#EF4444' : '#38BDF8'}
                              strokeWidth="2"
                            />
                            <text x={pos.x} y={pos.y + 4} textAnchor="middle" fill="#F8FAFC" fontSize="11" fontFamily="JetBrains Mono" fontWeight="700">
                              {p.label}
                            </text>
                          </g>
                        );
                      })}

                      {/* Resource Boxes with Instance Dots */}
                      {ragData.resources.map((r) => {
                        const pos = rPos.get(r.id)!;
                        const dots = Math.min(r.totalInstances, 6);
                        return (
                          <g key={r.id}>
                            <rect
                              x={pos.x - 28}
                              y={pos.y - 20}
                              width={56}
                              height={40}
                              rx={6}
                              fill="#131B2A"
                              stroke="#64748B"
                              strokeWidth="1.8"
                            />
                            <text x={pos.x} y={pos.y - 4} textAnchor="middle" fill="#E2E8F0" fontSize="10" fontFamily="JetBrains Mono" fontWeight="700">
                              {r.label}
                            </text>
                            {Array.from({ length: dots }, (_, dIdx) => {
                              const dx = pos.x - ((dots - 1) * 8) / 2 + dIdx * 8;
                              return <circle key={dIdx} cx={dx} cy={pos.y + 10} r={2.5} fill="#38BDF8" />;
                            })}
                          </g>
                        );
                      })}
                    </>
                  );
                })()}
              </svg>
            ) : null}
          </div>
        </div>

        {/* Step-by-Step Safety / Matrix Reduction Playback */}
        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Step-by-Step {labMode === 'BANKERS' ? "Banker's Safety" : 'Matrix Reduction'} Playback
            </h2>
            {activeSteps.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPlaybackStep((s) => Math.max(0, s - 1))}
                  disabled={playbackStep <= 0}
                  className="p-1.5 rounded bg-[#0B0F17] border border-[#1E293B] text-slate-300 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => {
                    if (playbackStep >= activeSteps.length - 1) setPlaybackStep(0);
                    setPlaying((p) => !p);
                  }}
                  className="px-2.5 py-1 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-mono flex items-center gap-1"
                >
                  {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{playing ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  onClick={() => setPlaybackStep((s) => Math.min(activeSteps.length - 1, s + 1))}
                  disabled={playbackStep >= activeSteps.length - 1}
                  className="p-1.5 rounded bg-[#0B0F17] border border-[#1E293B] text-slate-300 disabled:opacity-40"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {currentStep ? (
            <div className="rounded-lg border border-[#1E293B] bg-[#0B0F17] p-4 space-y-3 font-mono text-xs">
              <div className="flex items-center justify-between text-cyan-300">
                <span>STEP {currentStep.stepNumber} / {activeSteps.length}</span>
                <span>
                  {currentStep.selectedProcessName ? `Selected: ${currentStep.selectedProcessName}` : 'HALTED'}
                </span>
              </div>
              <div className="text-slate-200 font-sans text-xs">{currentStep.description}</div>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="p-2 rounded bg-[#131B2A] border border-[#1E293B]">
                  <div className="text-[10px] text-slate-400">WORK BEFORE</div>
                  <div className="text-slate-200 mt-0.5">[{currentStep.workBefore.join(', ')}]</div>
                </div>
                <div className="p-2 rounded bg-[#131B2A] border border-[#1E293B]">
                  <div className="text-[10px] text-slate-400">WORK AFTER</div>
                  <div className="text-emerald-300 mt-0.5">[{currentStep.workAfter.join(', ')}]</div>
                </div>
              </div>
              <div className="space-y-1 pt-1 max-h-36 overflow-y-auto">
                {currentStep.checkedCandidates.map((cand) => (
                  <div key={cand.processName} className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-[#131B2A]/70">
                    <span className={cand.eligible ? 'text-emerald-300' : 'text-slate-400'}>
                      {cand.processName}: {cand.reason}
                    </span>
                    <span className={cand.eligible ? 'text-emerald-400' : 'text-rose-400'}>
                      {cand.eligible ? 'ELIGIBLE' : 'WAIT'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500 py-8 text-center">Run Banker&apos;s Safety or Deadlock Detection to view step-by-step playback.</div>
          )}

          {labMode === 'BANKERS' && safetyResult && (
            <div className="rounded-lg border border-[#1E293B] bg-[#0B0F17] p-3">
              <div className="text-[11px] font-mono uppercase text-cyan-300 mb-2">
                Computed Need Matrix (Max - Allocation)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-xs">
                {safetyResult.need.map((row, idx) => (
                  <div key={idx} className="px-2.5 py-1 rounded bg-[#131B2A] border border-[#1E293B] flex justify-between">
                    <span className="text-cyan-300">{safetyResult.processNames[idx]}</span>
                    <span className="text-slate-200">[{row.join(', ')}]</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

