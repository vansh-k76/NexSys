import { useState } from 'react';
import {
  Activity,
  Layers,
  Cpu,
  Play,
  RefreshCw,
  ArrowRight,
  Minimize2,
  AlertTriangle,
  CheckCircle2,
  BarChart3,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  CompactionResult,
  ContiguousSimulationResult,
  MemoryBlock,
  PageReplacementResult,
  PagingTranslationResult,
} from '../types/nexsys';

type MemoryTab = 'CONTIGUOUS' | 'PAGING' | 'REPLACEMENT';

function MemoryStripBar({ blocks, totalMemory, title }: { blocks: MemoryBlock[]; totalMemory: number; title: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span className="font-mono uppercase tracking-wider">{title}</span>
        <span className="font-mono">0 .. {totalMemory} KB</span>
      </div>
      <div className="w-full h-14 rounded-lg bg-[#0B0F17] border border-[#1E293B] overflow-hidden flex">
        {blocks.map((b) => {
          const widthPct = totalMemory > 0 ? (b.size / totalMemory) * 100 : 0;
          const isAlloc = b.status === 'ALLOCATED';
          const reqSize = b.requestedSize ?? b.size;
          const reqPctInside = isAlloc && b.size > 0 ? (reqSize / b.size) * 100 : 100;

          return (
            <div
              key={b.id}
              style={{ width: `${widthPct}%` }}
              title={`${b.status === 'ALLOCATED' ? b.processName : 'FREE HOLE'} | Start: ${b.start} KB | Size: ${b.size} KB${
                b.internalFragmentation ? ` | Internal Frag: ${b.internalFragmentation} KB` : ''
              }`}
              className={`h-full relative border-r border-[#0B0F17] flex items-center justify-center overflow-hidden ${
                isAlloc ? 'bg-cyan-500/20 text-cyan-200' : 'bg-slate-800/40 text-slate-400'
              }`}
            >
              {isAlloc && b.internalFragmentation && b.internalFragmentation > 0 ? (
                <div
                  style={{ width: `${100 - reqPctInside}%` }}
                  className="absolute right-0 top-0 bottom-0 bg-amber-500/35 border-l border-amber-400/60"
                />
              ) : null}
              <div className="relative z-10 px-1 text-center leading-tight truncate">
                <div className="text-[11px] font-mono font-bold truncate">
                  {isAlloc ? b.processName : 'HOLE'}
                </div>
                <div className="text-[10px] font-mono opacity-80">
                  {isAlloc && b.requestedSize !== undefined && b.requestedSize !== b.size
                    ? `${b.requestedSize}/${b.size}`
                    : `${b.size}K`}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-3 text-[11px] font-mono text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500/30 border border-cyan-500/60 inline-block" /> Allocated
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-slate-800/60 border border-slate-600 inline-block" /> Free Hole
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/40 border border-amber-400/60 inline-block" /> Internal Frag
        </span>
      </div>
    </div>
  );
}

export function MemoryManagerPage() {
  const [activeTab, setActiveTab] = useState<MemoryTab>('CONTIGUOUS');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // --- Tab 1: Contiguous State ---
  const [partitionsStr, setPartitionsStr] = useState('100, 500, 200, 300, 600');
  const [requestsStr, setRequestsStr] = useState('212, 417, 112, 426');
  const [fitAlgorithm, setFitAlgorithm] = useState<'FIRST_FIT' | 'BEST_FIT' | 'WORST_FIT'>('FIRST_FIT');
  const [partitionMode, setPartitionMode] = useState<'DYNAMIC' | 'FIXED'>('DYNAMIC');
  const [contiguousResult, setContiguousResult] = useState<ContiguousSimulationResult | null>(null);
  const [contiguousCompare, setContiguousCompare] = useState<{
    recommendedAlgorithm: string;
    results: ContiguousSimulationResult[];
  } | null>(null);
  const [compactResult, setCompactResult] = useState<CompactionResult | null>(null);

  // --- Tab 2: Paging & TLB State ---
  const [pageSize, setPageSize] = useState(1024);
  const [logicalAddress, setLogicalAddress] = useState(2500);
  const [innerTableSize, setInnerTableSize] = useState(4);
  const [tlbText, setTlbText] = useState('0:5, 1:9');
  const [pageTableText, setPageTableText] = useState('0:5:1, 1:9:1, 2:12:1, 3:7:1, 4:3:0');
  const [pagingResult, setPagingResult] = useState<PagingTranslationResult | null>(null);

  // --- Tab 3: Page Replacement State ---
  const [refStringText, setRefStringText] = useState('7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2, 1, 2, 0, 1, 7, 0, 1');
  const [frameCount, setFrameCount] = useState(3);
  const [prAlgorithm, setPrAlgorithm] = useState<'FIFO' | 'LRU' | 'OPTIMAL'>('LRU');
  const [checkBelady, setCheckBelady] = useState(true);
  const [prResult, setPrResult] = useState<PageReplacementResult | null>(null);
  const [prCompare, setPrCompare] = useState<{
    bestFaultCount: number;
    results: PageReplacementResult[];
  } | null>(null);

  const parseNumberList = (raw: string): number[] =>
    raw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map(Number)
      .filter((n) => Number.isFinite(n) && n >= 0);

  const runContiguous = async () => {
    setErrorMsg(null);
    setCompactResult(null);
    setContiguousCompare(null);
    const partitions = parseNumberList(partitionsStr).filter((n) => n > 0);
    const reqSizes = parseNumberList(requestsStr).filter((n) => n > 0);
    if (partitions.length === 0 || reqSizes.length === 0) {
      setErrorMsg('Enter at least one valid positive partition and one process request.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/memory/contiguous/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partitions,
          requests: reqSizes.map((size, idx) => ({ processName: `P${idx + 1}`, size })),
          algorithm: fitAlgorithm,
          partitionMode,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Contiguous simulation failed');
      setContiguousResult(json.data);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  const runCompareContiguous = async () => {
    setErrorMsg(null);
    const partitions = parseNumberList(partitionsStr).filter((n) => n > 0);
    const reqSizes = parseNumberList(requestsStr).filter((n) => n > 0);
    if (partitions.length === 0 || reqSizes.length === 0) {
      setErrorMsg('Enter valid partitions and requests.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/memory/contiguous/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partitions,
          requests: reqSizes.map((size, idx) => ({ processName: `P${idx + 1}`, size })),
          partitionMode,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Comparison failed');
      setContiguousCompare(json.data);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  const runCompactionNow = async () => {
    if (!contiguousResult) return;
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await fetch('/api/memory/contiguous/compact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blocks: contiguousResult.blocks }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Compaction failed');
      setCompactResult(json.data);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  const parseMappingList = (raw: string) =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((item) => {
        const [p, f, v] = item.split(':').map((x) => Number(x.trim()));
        return {
          pageNumber: Number.isFinite(p) ? p : 0,
          frameNumber: Number.isFinite(f) ? f : 0,
          valid: v === undefined ? true : v !== 0,
        };
      });

  const runPagingTranslate = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const tlb = parseMappingList(tlbText).map(({ pageNumber, frameNumber }) => ({ pageNumber, frameNumber }));
      const pageTable = parseMappingList(pageTableText);
      const res = await fetch('/api/memory/paging/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pageSize,
          logicalAddress,
          innerTableSize,
          tlb,
          pageTable,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Address translation failed');
      setPagingResult(json.data);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  const runPageReplacement = async () => {
    setErrorMsg(null);
    setPrCompare(null);
    const referenceString = parseNumberList(refStringText);
    if (referenceString.length === 0) {
      setErrorMsg('Enter at least one valid page number.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/memory/page-replacement/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceString,
          frameCount,
          algorithm: prAlgorithm,
          checkBelady,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Page replacement failed');
      setPrResult(json.data);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  const runComparePageReplacement = async () => {
    setErrorMsg(null);
    const referenceString = parseNumberList(refStringText);
    if (referenceString.length === 0) {
      setErrorMsg('Enter at least one valid page number.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/memory/page-replacement/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceString,
          frameCount,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Comparison failed');
      setPrCompare(json.data);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#131B2A] border border-[#1E293B] rounded-xl p-5">
        <div>
          <div className="flex items-center gap-2.5">
            <Activity className="w-5 h-5 text-cyan-400" />
            <h1 className="text-lg font-bold text-white">RAM Workspace &amp; Paging Lab (Memory Management)</h1>
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-indigo-300">
              INTERACTIVE MODEL
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            See how an OS fits apps into RAM blocks (First/Best/Worst Fit), looks up page addresses fast with a TLB shortcut, and swaps pages out when RAM gets full.
          </p>
        </div>

        <div className="flex bg-[#0B0F17] p-1 rounded-lg border border-[#1E293B] gap-1">
          {(
            [
              { id: 'CONTIGUOUS', label: '1. RAM Block Fit', icon: Layers },
              { id: 'PAGING', label: '2. Page Address Shortcut (TLB)', icon: Cpu },
              { id: 'REPLACEMENT', label: '3. Page Swapping (FIFO/LRU/Optimal)', icon: RefreshCw },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setActiveTab(t.id);
                  setErrorMsg(null);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition ${
                  activeTab === t.id
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 px-4 py-3 rounded-lg text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {errorMsg}
        </div>
      )}

      {/* TAB 1: CONTIGUOUS ALLOCATION */}
      {activeTab === 'CONTIGUOUS' && (
        <div className="space-y-5">
          <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1.5">
                  Memory Partitions (KB, comma-separated)
                </label>
                <input
                  type="text"
                  value={partitionsStr}
                  onChange={(e) => setPartitionsStr(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1.5">
                  Process Requests (KB, comma-separated)
                </label>
                <input
                  type="text"
                  value={requestsStr}
                  onChange={(e) => setRequestsStr(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs font-mono text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1E293B]">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={fitAlgorithm}
                  onChange={(e) => setFitAlgorithm(e.target.value as any)}
                  className="bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-1.5 text-xs font-mono text-white"
                >
                  <option value="FIRST_FIT">First Fit</option>
                  <option value="BEST_FIT">Best Fit</option>
                  <option value="WORST_FIT">Worst Fit</option>
                </select>

                <div className="flex bg-[#0B0F17] rounded-lg border border-[#1E293B] p-0.5 text-xs font-mono">
                  <button
                    onClick={() => setPartitionMode('DYNAMIC')}
                    className={`px-2.5 py-1 rounded ${
                      partitionMode === 'DYNAMIC' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                    }`}
                  >
                    Dynamic Split
                  </button>
                  <button
                    onClick={() => setPartitionMode('FIXED')}
                    className={`px-2.5 py-1 rounded ${
                      partitionMode === 'FIXED' ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400'
                    }`}
                  >
                    Fixed Partitions
                  </button>
                </div>

                <button
                  onClick={() => {
                    setPartitionsStr('100, 500, 200, 300, 600');
                    setRequestsStr('212, 417, 112, 426');
                  }}
                  className="text-xs font-mono text-slate-400 hover:text-cyan-300 underline"
                >
                  Load Silberschatz Classic
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={runContiguous}
                  disabled={loading}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B0F17] font-semibold text-xs transition"
                >
                  <Play className="w-3.5 h-3.5" /> Simulate Fit
                </button>
                <button
                  onClick={runCompareContiguous}
                  disabled={loading}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B0F17] border border-[#1E293B] hover:border-cyan-500/40 text-slate-200 text-xs transition"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-cyan-400" /> Compare All 3
                </button>
              </div>
            </div>
          </div>

          {contiguousResult && (
            <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-5 space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Utilization</div>
                  <div className="text-lg font-mono font-bold text-cyan-400">{contiguousResult.utilizationPercent}%</div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Allocated</div>
                  <div className="text-lg font-mono font-bold text-emerald-400">
                    {contiguousResult.allocatedCount}/{contiguousResult.allocations.length} Procs
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Internal Frag</div>
                  <div className="text-lg font-mono font-bold text-amber-400">
                    {contiguousResult.internalFragmentation} KB
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">External Frag</div>
                  <div className="text-lg font-mono font-bold text-rose-400">
                    {contiguousResult.externalFragmentation} KB
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Largest Free Hole</div>
                  <div className="text-lg font-mono font-bold text-slate-200">
                    {contiguousResult.largestFreeBlock} KB
                  </div>
                </div>
              </div>

              <MemoryStripBar
                blocks={contiguousResult.blocks}
                totalMemory={contiguousResult.totalMemory}
                title={`Memory Strip (${contiguousResult.algorithm.replace('_', ' ')} - ${contiguousResult.partitionMode})`}
              />

              <div className="flex items-center justify-between border-t border-[#1E293B] pt-4">
                <div className="text-xs text-slate-400">
                  {contiguousResult.unallocatedProcesses.length > 0 ? (
                    <span className="text-rose-300">
                      Waiting / Unallocated:{' '}
                      {contiguousResult.unallocatedProcesses.map((p) => `${p.processName} (${p.size} KB)`).join(', ')}
                    </span>
                  ) : (
                    <span className="text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" /> All process requests satisfied!
                    </span>
                  )}
                </div>
                <button
                  onClick={runCompactionNow}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-xs font-medium hover:bg-indigo-500/30 transition"
                >
                  <Minimize2 className="w-3.5 h-3.5" /> Run Memory Compaction
                </button>
              </div>

              {compactResult && (
                <div className="bg-[#0B0F17] border border-indigo-500/30 rounded-lg p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-indigo-300">Compacted Layout Result</span>
                    <span className="font-mono text-slate-400">
                      Coalesced {compactResult.holesCoalesced} free holes into 1 block ({compactResult.totalFree} KB) | Moved {compactResult.bytesMoved} KB
                    </span>
                  </div>
                  <MemoryStripBar
                    blocks={compactResult.afterBlocks}
                    totalMemory={contiguousResult.totalMemory}
                    title="Post-Compaction Contiguous Strip"
                  />
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-[11px] font-mono text-slate-500 border-b border-[#1E293B]">
                    <tr>
                      <th className="py-2 pr-3">Process</th>
                      <th className="py-2 pr-3">Size</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Base Addr</th>
                      <th className="py-2">Decision Trace</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B]/60">
                    {contiguousResult.allocations.map((a) => (
                      <tr key={a.processName}>
                        <td className="py-2 pr-3 font-mono font-semibold text-white">{a.processName}</td>
                        <td className="py-2 pr-3 font-mono text-slate-300">{a.requestedSize} KB</td>
                        <td className="py-2 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                              a.allocated
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {a.allocated ? 'ALLOCATED' : 'WAIT / FAILED'}
                          </span>
                        </td>
                        <td className="py-2 pr-3 font-mono text-cyan-300">
                          {a.startAddress !== null ? `${a.startAddress} KB` : '—'}
                        </td>
                        <td className="py-2 text-slate-400">{a.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {contiguousCompare && (
            <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Contiguous Strategy Comparison</h3>
                <span className="text-xs font-mono px-2.5 py-1 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Best Fit Winner: {contiguousCompare.recommendedAlgorithm}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {contiguousCompare.results.map((r) => (
                  <div key={r.algorithm} className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-4 space-y-2 text-xs">
                    <div className="font-mono font-bold text-cyan-300">{r.algorithm.replace('_', ' ')}</div>
                    <div className="text-slate-300">Utilization: {r.utilizationPercent}%</div>
                    <div className="text-slate-300">
                      Allocated: {r.allocatedCount} | Failed: {r.failedCount}
                    </div>
                    <div className="text-amber-300">Internal Frag: {r.internalFragmentation} KB</div>
                    <div className="text-rose-300">External Frag: {r.externalFragmentation} KB</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PAGING & ADDRESS TRANSLATION */}
      {activeTab === 'PAGING' && (
        <div className="space-y-5">
          <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1.5">Page Size (Bytes, Power of 2)</label>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs font-mono text-white"
                >
                  {[256, 512, 1024, 2048, 4096, 8192].map((sz) => (
                    <option key={sz} value={sz}>
                      {sz} bytes ({Math.log2(sz)} offset bits)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1.5">Logical Byte Address</label>
                <input
                  type="number"
                  min={0}
                  value={logicalAddress}
                  onChange={(e) => setLogicalAddress(Number(e.target.value))}
                  className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1.5">2-Level Inner Table Size</label>
                <input
                  type="number"
                  min={2}
                  max={64}
                  value={innerTableSize}
                  onChange={(e) => setInnerTableSize(Number(e.target.value))}
                  className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs font-mono text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1.5">
                  TLB Cache Entries (page:frame, comma-separated)
                </label>
                <input
                  type="text"
                  value={tlbText}
                  onChange={(e) => setTlbText(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1.5">
                  Page Table Entries (page:frame:valid 1/0)
                </label>
                <input
                  type="text"
                  value={pageTableText}
                  onChange={(e) => setPageTableText(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs font-mono text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1E293B]">
              <div className="flex flex-wrap gap-3 text-xs font-mono">
                <button
                  onClick={() => setLogicalAddress(1500)}
                  className="text-emerald-400 hover:underline"
                >
                  Preset: TLB Hit (1500)
                </button>
                <button
                  onClick={() => setLogicalAddress(2500)}
                  className="text-cyan-400 hover:underline"
                >
                  Preset: TLB Miss -&gt; Page Hit (2500)
                </button>
                <button
                  onClick={() => setLogicalAddress(4500)}
                  className="text-rose-400 hover:underline"
                >
                  Preset: Page Fault (4500)
                </button>
              </div>
              <button
                onClick={runPagingTranslate}
                disabled={loading}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B0F17] font-semibold text-xs transition"
              >
                <ArrowRight className="w-3.5 h-3.5" /> Translate Address
              </button>
            </div>
          </div>

          {pagingResult && (
            <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Logical Addr</div>
                  <div className="text-sm font-mono font-bold text-white">
                    {pagingResult.logicalAddress} ({pagingResult.logicalHex})
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Page / Offset</div>
                  <div className="text-sm font-mono font-bold text-cyan-300">
                    p={pagingResult.pageNumber} | d={pagingResult.offset}
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">2-Level Index</div>
                  <div className="text-sm font-mono font-bold text-indigo-300">
                    p1={pagingResult.twoLevel.outerDirectoryIndex}, p2={pagingResult.twoLevel.innerTableIndex}
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">TLB / Table</div>
                  <div
                    className={`text-sm font-mono font-bold ${
                      pagingResult.tlbLookup.hit
                        ? 'text-emerald-400'
                        : pagingResult.pageTableLookup.pageFault
                        ? 'text-rose-400'
                        : 'text-amber-300'
                    }`}
                  >
                    {pagingResult.tlbLookup.hit
                      ? 'TLB HIT'
                      : pagingResult.pageTableLookup.pageFault
                      ? 'PAGE FAULT'
                      : 'TLB MISS -> HIT'}
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Physical Addr</div>
                  <div className="text-sm font-mono font-bold text-emerald-300">
                    {pagingResult.physicalAddress !== null
                      ? `${pagingResult.physicalAddress} (${pagingResult.physicalHex})`
                      : 'TRAP TO OS'}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {pagingResult.steps.map((s, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-3 bg-[#0B0F17] border border-[#1E293B] rounded-lg px-4 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-cyan-400 mr-2">[{s.stage}]</span>
                      <span className="text-slate-300">{s.detail}</span>
                    </div>
                    <span
                      className={`font-mono text-[10px] px-2 py-0.5 rounded shrink-0 ${
                        s.status === 'HIT' || s.status === 'OK'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : s.status === 'MISS'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                ))}
              </div>
              <div className="text-xs font-mono text-slate-400">
                Total Memory Access Latency: {pagingResult.totalAccessTimeNs} ns ({pagingResult.memoryAccessCount} RAM lookup(s))
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PAGE REPLACEMENT */}
      {activeTab === 'REPLACEMENT' && (
        <div className="space-y-5">
          <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-mono text-slate-400 mb-1.5">
                  Page Reference String (comma or space separated)
                </label>
                <input
                  type="text"
                  value={refStringText}
                  onChange={(e) => setRefStringText(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1.5">
                  Physical Frames: {frameCount}
                </label>
                <input
                  type="range"
                  min={1}
                  max={8}
                  value={frameCount}
                  onChange={(e) => setFrameCount(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1E293B]">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={prAlgorithm}
                  onChange={(e) => setPrAlgorithm(e.target.value as any)}
                  className="bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-1.5 text-xs font-mono text-white"
                >
                  <option value="FIFO">FIFO (First-In, First-Out)</option>
                  <option value="LRU">LRU (Least Recently Used)</option>
                  <option value="OPTIMAL">Optimal (Belady&apos;s Min)</option>
                </select>

                <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checkBelady}
                    onChange={(e) => setCheckBelady(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  Belady&apos;s Anomaly Check (FIFO)
                </label>

                <button
                  onClick={() => {
                    setRefStringText('7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2, 1, 2, 0, 1, 7, 0, 1');
                    setFrameCount(3);
                  }}
                  className="text-xs font-mono text-cyan-400 hover:underline"
                >
                  Textbook 20-Ref
                </button>
                <button
                  onClick={() => {
                    setRefStringText('1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5');
                    setFrameCount(3);
                    setPrAlgorithm('FIFO');
                    setCheckBelady(true);
                  }}
                  className="text-xs font-mono text-amber-400 hover:underline"
                >
                  Belady&apos;s Anomaly Seq
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={runPageReplacement}
                  disabled={loading}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B0F17] font-semibold text-xs transition"
                >
                  <Play className="w-3.5 h-3.5" /> Simulate {prAlgorithm}
                </button>
                <button
                  onClick={runComparePageReplacement}
                  disabled={loading}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B0F17] border border-[#1E293B] hover:border-cyan-500/40 text-slate-200 text-xs transition"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-cyan-400" /> Compare All 3
                </button>
              </div>
            </div>
          </div>

          {prResult && (
            <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-5 space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Page Faults</div>
                  <div className="text-xl font-mono font-bold text-rose-400">{prResult.pageFaults}</div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Page Hits</div>
                  <div className="text-xl font-mono font-bold text-emerald-400">{prResult.pageHits}</div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Hit Ratio</div>
                  <div className="text-xl font-mono font-bold text-cyan-400">{prResult.hitRatio}%</div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Fault Ratio</div>
                  <div className="text-xl font-mono font-bold text-amber-300">{prResult.faultRatio}%</div>
                </div>
              </div>

              {prResult.beladyAnalysis && (
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    prResult.beladyAnalysis.anomalyDetected
                      ? 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                      : 'bg-[#0B0F17] border-[#1E293B] text-slate-300'
                  }`}
                >
                  <span className="font-mono font-bold mr-2">[BELADY CHECK]</span>
                  {prResult.beladyAnalysis.explanation}
                </div>
              )}

              {/* Visual Frame Matrix Table */}
              <div className="overflow-x-auto pb-2">
                <table className="border-collapse text-xs font-mono">
                  <thead>
                    <tr>
                      <th className="px-2 py-1.5 text-left text-slate-500 border border-[#1E293B] bg-[#0B0F17]">
                        Ref #
                      </th>
                      {prResult.steps.map((s) => (
                        <th
                          key={s.stepIndex}
                          className="px-2.5 py-1.5 text-center text-white border border-[#1E293B] bg-[#0B0F17]"
                        >
                          {s.page}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: prResult.frameCount }, (_, fIdx) => (
                      <tr key={fIdx}>
                        <td className="px-2 py-1.5 text-slate-400 border border-[#1E293B] bg-[#0B0F17]">
                          F{fIdx}
                        </td>
                        {prResult.steps.map((s) => (
                          <td
                            key={s.stepIndex}
                            title={s.reason}
                            className={`px-2.5 py-1.5 text-center border border-[#1E293B] ${
                              s.hit ? 'bg-emerald-500/10 text-emerald-200' : 'bg-slate-900/60 text-slate-200'
                            }`}
                          >
                            {s.framesAfter[fIdx] !== null ? s.framesAfter[fIdx] : '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                    <tr>
                      <td className="px-2 py-1.5 text-slate-400 border border-[#1E293B] bg-[#0B0F17]">Status</td>
                      {prResult.steps.map((s) => (
                        <td
                          key={s.stepIndex}
                          title={s.reason}
                          className={`px-2 py-1 text-center text-[10px] font-bold border border-[#1E293B] ${
                            s.hit ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {s.hit ? 'H' : 'F'}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {prCompare && (
            <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">
                  Page Replacement Comparison ({frameCount} Frames)
                </h3>
                <span className="text-xs font-mono text-emerald-300">
                  Theoretical Optimal Lower Bound: {prCompare.bestFaultCount} faults
                </span>
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={prCompare.results.map((r) => ({
                      algorithm: r.algorithm,
                      'Page Faults': r.pageFaults,
                      'Page Hits': r.pageHits,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                    <XAxis dataKey="algorithm" stroke="#94A3B8" fontSize={12} />
                    <YAxis stroke="#94A3B8" fontSize={12} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0B0F17', borderColor: '#1E293B', fontSize: '12px' }}
                    />
                    <Legend />
                    <Bar dataKey="Page Faults" fill="#F43F5E" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Page Hits" fill="#10B981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

