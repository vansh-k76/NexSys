import { useEffect, useState } from 'react';
import { History, Search, RefreshCw, XCircle, Eye } from 'lucide-react';
import { UnifiedWorkloadRecord } from '../types/nexsys';

interface ExecutionHistoryPageProps {
  onRefreshActive: () => void;
}

export function ExecutionHistoryPage({ onRefreshActive }: ExecutionHistoryPageProps) {
  const [workloads, setWorkloads] = useState<UnifiedWorkloadRecord[]>([]);
  const [availableTypes, setAvailableTypes] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<any | null>(null);

  const loadHistory = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (typeFilter !== 'ALL') params.set('type', typeFilter);
      if (search.trim()) params.set('search', search.trim());
      params.set('limit', '100');

      const res = await fetch(`/api/workloads?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setWorkloads(json.workloads || []);
        setAvailableTypes(json.availableTypes || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, [statusFilter, typeFilter]);

  const inspectWorkload = async (id: string) => {
    const res = await fetch(`/api/workloads/${encodeURIComponent(id)}`);
    if (res.ok) {
      const json = await res.json();
      setSelectedDetail(json);
    }
  };

  const cancelWorkload = async (id: string) => {
    await fetch(`/api/workloads/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
    onRefreshActive();
    await loadHistory();
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5 text-cyan-400" />
            <h1 className="text-xl font-bold text-white">Execution History &amp; Audit Explorer</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Unified SQLite log across every OS process, CPU schedule, synchronization experiment, thread pool, and benchmark.
          </p>
        </div>

        <button
          onClick={loadHistory}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B0F17] border border-[#1E293B] hover:border-cyan-500/40 text-xs text-slate-200 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Reload
        </button>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search by workload name, ID, or type..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadHistory()}
            className="w-full pl-9 pr-3 py-2 bg-[#0B0F17] border border-[#1E293B] rounded-lg text-xs text-white"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs font-mono text-white"
        >
          <option value="ALL">All Types</option>
          {availableTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs font-mono text-white"
        >
          <option value="ALL">All Statuses</option>
          <option value="RUNNING">RUNNING</option>
          <option value="COMPLETED">COMPLETED</option>
          <option value="FAILED">FAILED</option>
          <option value="CANCELLED">CANCELLED</option>
        </select>
      </div>

      {/* History Table */}
      <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B0F17] text-slate-400 font-mono text-[11px]">
              <tr>
                <th className="px-4 py-2.5">Workload</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Procs / Threads</th>
                <th className="px-4 py-2.5">Duration</th>
                <th className="px-4 py-2.5">Created</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]">
              {workloads.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No matching execution records found.
                  </td>
                </tr>
              ) : (
                workloads.map((w) => (
                  <tr key={w.id} className="hover:bg-[#0B0F17]/60">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-white">{w.name}</div>
                      <div className="text-[10px] font-mono text-slate-500">{w.id}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-cyan-300">{w.type}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                          w.status === 'COMPLETED'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : w.status === 'RUNNING'
                            ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300'
                            : w.status === 'CANCELLED'
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                            : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                        }`}
                      >
                        {w.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-300">
                      {w.process_count}P / {w.thread_count}T
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-200">
                      {w.duration_ms !== null ? `${w.duration_ms} ms` : '—'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-400 text-[11px]">{w.created_at}</td>
                    <td className="px-4 py-2.5 text-right space-x-2">
                      <button
                        onClick={() => inspectWorkload(w.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0B0F17] border border-[#1E293B] hover:border-cyan-500/40 text-cyan-300 text-[11px]"
                      >
                        <Eye className="w-3 h-3" /> Inspect
                      </button>
                      {(w.status === 'RUNNING' || w.status === 'PENDING') && (
                        <button
                          onClick={() => cancelWorkload(w.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px]"
                        >
                          <XCircle className="w-3 h-3" /> Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Drill-down Detail Card */}
      {selectedDetail && (
        <div className="rounded-xl border border-cyan-500/40 bg-[#131B2A] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white">
                Workload Trace: {selectedDetail.workload?.name} ({selectedDetail.workload?.id})
              </h3>
              <p className="text-[11px] font-mono text-slate-400">
                Runs: {selectedDetail.runs?.length ?? 0} | Processes: {selectedDetail.processes?.length ?? 0} | Threads:{' '}
                {selectedDetail.threads?.length ?? 0} | Logs: {selectedDetail.logs?.length ?? 0}
              </p>
            </div>
            <button
              onClick={() => setSelectedDetail(null)}
              className="text-xs font-mono text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3 space-y-2">
              <div className="text-[11px] font-mono uppercase text-slate-400">Execution Logs</div>
              <div className="max-h-48 overflow-y-auto space-y-1 text-[11px] font-mono">
                {(selectedDetail.logs || []).length === 0 ? (
                  <div className="text-slate-500">No execution logs recorded.</div>
                ) : (
                  selectedDetail.logs.map((l: any) => (
                    <div key={l.id} className="text-slate-300">
                      <span className="text-cyan-400">[{l.source}]</span> {l.message}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3 space-y-2">
              <div className="text-[11px] font-mono uppercase text-slate-400">Runs &amp; Configuration</div>
              <pre className="max-h-48 overflow-auto text-[11px] font-mono text-slate-300">
                {JSON.stringify({ runs: selectedDetail.runs, config: selectedDetail.workload?.config_json }, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

