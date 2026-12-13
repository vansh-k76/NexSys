import { useState, useEffect } from 'react';
import {
  HardDrive,
  FolderOpen,
  FileText,
  FolderPlus,
  FilePlus,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  Play,
  BarChart3,
  Save,
  RefreshCw,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { DiskAlgorithm, DiskSimulationResult, FileAuditEntry, FileMetadata } from '../types/nexsys';

type StorageTab = 'DISK' | 'FILES';

function DiskTrackSvg({ result }: { result: DiskSimulationResult }) {
  const width = 760;
  const paddingX = 44;
  const plotW = width - paddingX * 2;
  const rowH = 34;
  const topY = 44;
  const height = topY + result.seekSequence.length * rowH + 24;
  const maxCyl = Math.max(1, result.diskSize - 1);

  const toX = (cyl: number) => paddingX + (cyl / maxCyl) * plotW;

  const ticks = [0, Math.round(maxCyl * 0.25), Math.round(maxCyl * 0.5), Math.round(maxCyl * 0.75), maxCyl];

  return (
    <div className="w-full overflow-x-auto bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[600px] h-auto">
        {/* Cylinder Ruler */}
        <line x1={paddingX} y1={26} x2={width - paddingX} y2={26} stroke="#334155" strokeWidth={2} />
        {ticks.map((t) => {
          const x = toX(t);
          return (
            <g key={t}>
              <line x1={x} y1={20} x2={x} y2={height - 14} stroke="#1E293B" strokeDasharray="3 3" />
              <text x={x} y={14} textAnchor="middle" fill="#94A3B8" fontSize="11" fontFamily="monospace">
                {t}
              </text>
            </g>
          );
        })}

        {/* Seek Polyline & Points */}
        {result.seekSequence.map((cyl, idx) => {
          const x = toX(cyl);
          const y = topY + idx * rowH;
          const nextCyl = result.seekSequence[idx + 1];
          const isWrap = idx > 0 && result.steps[idx - 1]?.isBoundaryOrWrapJump;

          return (
            <g key={`${idx}-${cyl}`}>
              {nextCyl !== undefined && (
                <line
                  x1={x}
                  y1={y}
                  x2={toX(nextCyl)}
                  y2={topY + (idx + 1) * rowH}
                  stroke={result.steps[idx]?.isBoundaryOrWrapJump ? '#F59E0B' : '#22D3EE'}
                  strokeWidth={2}
                  strokeDasharray={result.steps[idx]?.isBoundaryOrWrapJump ? '5 4' : undefined}
                />
              )}
              <circle
                cx={x}
                cy={y}
                r={5.5}
                fill={idx === 0 ? '#10B981' : isWrap ? '#F59E0B' : '#06B6D4'}
                stroke="#0B0F17"
                strokeWidth={1.5}
              />
              <text
                x={x + (cyl > maxCyl * 0.85 ? -10 : 10)}
                y={y + 4}
                textAnchor={cyl > maxCyl * 0.85 ? 'end' : 'start'}
                fill="#E2E8F0"
                fontSize="11"
                fontFamily="monospace"
              >
                {idx === 0 ? `Start(${cyl})` : cyl}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function DiskAndFilesPage({ fixedMode }: { fixedMode?: StorageTab } = {}) {
  const [activeTab, setActiveTab] = useState<StorageTab>(fixedMode ?? 'DISK');

  useEffect(() => {
    if (fixedMode) {
      setActiveTab(fixedMode);
    }
  }, [fixedMode]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [securityAlert, setSecurityAlert] = useState<string | null>(null);

  // --- Disk Scheduling State ---
  const [requestsStr, setRequestsStr] = useState('98, 183, 37, 122, 14, 124, 65, 67');
  const [headStart, setHeadStart] = useState(53);
  const [diskSize, setDiskSize] = useState(200);
  const [direction, setDirection] = useState<'UP' | 'DOWN'>('UP');
  const [algorithm, setAlgorithm] = useState<DiskAlgorithm>('SCAN');
  const [diskResult, setDiskResult] = useState<DiskSimulationResult | null>(null);
  const [diskCompare, setDiskCompare] = useState<{
    bestAlgorithm: string;
    lowestMovement: number;
    results: DiskSimulationResult[];
  } | null>(null);

  // --- Sandboxed File Manager State ---
  const [currentDir, setCurrentDir] = useState('.');
  const [entries, setEntries] = useState<FileMetadata[]>([]);
  const [selectedFile, setSelectedFile] = useState<FileMetadata | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [newFileName, setNewFileName] = useState('');
  const [newDirName, setNewDirName] = useState('');
  const [chmodInput, setChmodInput] = useState('0644');
  const [traversalProbe, setTraversalProbe] = useState('../../etc/passwd');
  const [auditLogs, setAuditLogs] = useState<FileAuditEntry[]>([]);

  const parseRequests = (): number[] =>
    requestsStr
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0);

  const runDiskSim = async () => {
    setErrorMsg(null);
    setDiskCompare(null);
    const requests = parseRequests();
    if (requests.length === 0) {
      setErrorMsg('Enter valid cylinder request numbers.');
      return;
    }
    try {
      const res = await fetch('/api/disk/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests, headStart, diskSize, direction, algorithm }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Disk simulation failed');
      setDiskResult(json.data);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  useEffect(() => {
    runDiskSim();
  }, []);

  const runDiskCompare = async () => {
    setErrorMsg(null);
    const requests = parseRequests();
    if (requests.length === 0) {
      setErrorMsg('Enter valid cylinder request numbers.');
      return;
    }
    try {
      const res = await fetch('/api/disk/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests, headStart, diskSize, direction }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Disk comparison failed');
      setDiskCompare(json.data);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };


  useEffect(() => {
    runDiskSim();
  }, []);

  const loadDirectory = async (dir = currentDir) => {
    setErrorMsg(null);
    try {
      const [treeRes, auditRes] = await Promise.all([
        fetch(`/api/files/tree?path=${encodeURIComponent(dir)}`),
        fetch('/api/files/audit?limit=15'),
      ]);
      const treeJson = await treeRes.json();
      if (!treeRes.ok) throw new Error(treeJson.message || 'Failed to load sandbox tree');
      setEntries(treeJson.data.entries);
      setCurrentDir(treeJson.data.currentDir);
      if (auditRes.ok) {
        const auditJson = await auditRes.json();
        setAuditLogs(auditJson.data);
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };


  useEffect(() => {
    runDiskSim();
  }, []);

  useEffect(() => {
    if (activeTab === 'FILES') {
      loadDirectory('.');
    }
  }, [activeTab]);

  const openEntry = async (entry: FileMetadata) => {
    setErrorMsg(null);
    setSecurityAlert(null);
    if (entry.type === 'directory') {
      setSelectedFile(entry);
      await loadDirectory(entry.relativePath);
      return;
    }
    try {
      const res = await fetch(`/api/files/read?path=${encodeURIComponent(entry.relativePath)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to read file');
      setSelectedFile(json.data.metadata);
      setFileContent(json.data.content);
      setChmodInput(`0${json.data.metadata.modeOctal}`);
      loadDirectory(currentDir);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };


  useEffect(() => {
    runDiskSim();
  }, []);

  const handleCreateFile = async () => {
    if (!newFileName.trim()) return;
    setErrorMsg(null);
    const rel = currentDir === '.' ? newFileName.trim() : `${currentDir}/${newFileName.trim()}`;
    try {
      const res = await fetch('/api/files/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: rel, content: '// Created in NexSys sandbox\n' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Create file failed');
      setNewFileName('');
      await loadDirectory(currentDir);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };


  useEffect(() => {
    runDiskSim();
  }, []);

  const handleCreateDir = async () => {
    if (!newDirName.trim()) return;
    setErrorMsg(null);
    const rel = currentDir === '.' ? newDirName.trim() : `${currentDir}/${newDirName.trim()}`;
    try {
      const res = await fetch('/api/files/mkdir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: rel }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Create directory failed');
      setNewDirName('');
      await loadDirectory(currentDir);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };


  useEffect(() => {
    runDiskSim();
  }, []);

  const handleSaveFile = async (append: boolean) => {
    if (!selectedFile || selectedFile.type !== 'file') return;
    setErrorMsg(null);
    try {
      const res = await fetch('/api/files/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: selectedFile.relativePath, content: fileContent, append }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Save failed');
      setSelectedFile(json.data.metadata);
      await loadDirectory(currentDir);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };


  useEffect(() => {
    runDiskSim();
  }, []);

  const handleChmod = async () => {
    if (!selectedFile) return;
    setErrorMsg(null);
    try {
      const res = await fetch('/api/files/chmod', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: selectedFile.relativePath, mode: chmodInput }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'chmod failed');
      setSelectedFile(json.data.metadata);
      await loadDirectory(currentDir);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };


  useEffect(() => {
    runDiskSim();
  }, []);

  const handleDelete = async (targetPath: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/files/delete?path=${encodeURIComponent(targetPath)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Delete failed');
      if (selectedFile?.relativePath === targetPath) {
        setSelectedFile(null);
        setFileContent('');
      }
      await loadDirectory(currentDir);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };


  useEffect(() => {
    runDiskSim();
  }, []);

  const runTraversalProbe = async () => {
    setSecurityAlert(null);
    const res = await fetch(`/api/files/read?path=${encodeURIComponent(traversalProbe)}`);
    const json = await res.json();
    setSecurityAlert(`HTTP ${res.status} — ${json.code || 'BLOCKED'}: ${json.message}`);
    await loadDirectory(currentDir);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#131B2A] border border-[#1E293B] rounded-xl p-5">
        <div>
          <div className="flex items-center gap-2.5">
            {activeTab === 'FILES' ? (
              <FolderOpen className="w-5 h-5 text-cyan-400" />
            ) : (
              <HardDrive className="w-5 h-5 text-cyan-400" />
            )}
            <h1 className="text-lg font-bold text-white">
              {fixedMode === 'DISK'
                ? 'Disk Head Movement Simulator (Disk Scheduler)'
                : fixedMode === 'FILES'
                ? 'Safe Folder Workspace (Sandboxed File Manager)'
                : 'Disk Movement & Safe File Manager'}
            </h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {fixedMode === 'FILES'
              ? 'Create, read, edit, and lock files inside a safe sandbox folder — with live protection against escape attacks (../).'
              : fixedMode === 'DISK'
              ? 'Watch how a drive arm picks the smartest order to visit tracks (FCFS, Nearest-First SSTF, Elevator SCAN, C-SCAN, LOOK) so seek distance stays tiny.'
              : 'Compare disk arm travel strategies and manage files inside a locked sandbox folder.'}
          </p>
        </div>

        {!fixedMode && (
          <div className="flex bg-[#0B0F17] p-1 rounded-lg border border-[#1E293B] gap-1">
            <button
              onClick={() => setActiveTab('DISK')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition ${
                activeTab === 'DISK'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" /> Disk Scheduling
            </button>
            <button
              onClick={() => setActiveTab('FILES')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition ${
                activeTab === 'FILES'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" /> Sandboxed Files
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 px-4 py-3 rounded-lg text-xs">
          {errorMsg}
        </div>
      )}

      {/* TAB 1: DISK SCHEDULING */}
      {activeTab === 'DISK' && (
        <div className="space-y-5">
          <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-mono text-slate-400 mb-1.5">
                  Cylinder Request Queue (0 .. {diskSize - 1})
                </label>
                <input
                  type="text"
                  value={requestsStr}
                  onChange={(e) => setRequestsStr(e.target.value)}
                  className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1.5">
                  Initial Head Cylinder: <span className="text-cyan-400">{headStart}</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={diskSize - 1}
                  value={headStart}
                  onChange={(e) => setHeadStart(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1E293B]">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={algorithm}
                  onChange={(e) => setAlgorithm(e.target.value as DiskAlgorithm)}
                  className="bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-1.5 text-xs font-mono text-white"
                >
                  <option value="FCFS">FCFS</option>
                  <option value="SSTF">SSTF (Shortest Seek)</option>
                  <option value="SCAN">SCAN (Elevator)</option>
                  <option value="C_SCAN">C-SCAN (Circular)</option>
                  <option value="LOOK">LOOK</option>
                  <option value="C_LOOK">C-LOOK</option>
                </select>

                <select
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as 'UP' | 'DOWN')}
                  className="bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-1.5 text-xs font-mono text-white"
                >
                  <option value="UP">Direction: UP (toward {diskSize - 1})</option>
                  <option value="DOWN">Direction: DOWN (toward 0)</option>
                </select>

                <div className="flex items-center gap-1.5 text-xs font-mono text-slate-400">
                  Cylinders:
                  <input
                    type="number"
                    min={20}
                    max={1000}
                    value={diskSize}
                    onChange={(e) => setDiskSize(Math.max(20, Number(e.target.value)))}
                    className="w-20 bg-[#0B0F17] border border-[#1E293B] rounded px-2 py-1 text-white"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={runDiskSim}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#0B0F17] font-semibold text-xs transition"
                >
                  <Play className="w-3.5 h-3.5" /> Run {algorithm}
                </button>
                <button
                  onClick={runDiskCompare}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B0F17] border border-[#1E293B] hover:border-cyan-500/40 text-slate-200 text-xs transition"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-cyan-400" /> Compare All 6
                </button>
              </div>
            </div>
          </div>

          {diskResult && (
            <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Total Head Movement</div>
                  <div className="text-xl font-mono font-bold text-cyan-400">
                    {diskResult.totalHeadMovement} cylinders
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Average Seek Length</div>
                  <div className="text-xl font-mono font-bold text-emerald-400">
                    {diskResult.averageSeekLength} cyl/req
                  </div>
                </div>
                <div className="bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-slate-500 uppercase">Seek Sequence</div>
                  <div className="text-xs font-mono text-slate-200 truncate" title={diskResult.seekSequence.join(' -> ')}>
                    {diskResult.seekSequence.join(' -> ')}
                  </div>
                </div>
              </div>

              <DiskTrackSvg result={diskResult} />
            </div>
          )}

          {diskCompare && (
            <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">6-Algorithm Head Movement Comparison</h3>
                <span className="text-xs font-mono px-2.5 py-1 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Lowest Movement: {diskCompare.bestAlgorithm} ({diskCompare.lowestMovement} cylinders)
                </span>
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={diskCompare.results.map((r) => ({
                      algorithm: r.algorithm,
                      'Total Movement': r.totalHeadMovement,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                    <XAxis dataKey="algorithm" stroke="#94A3B8" fontSize={12} />
                    <YAxis stroke="#94A3B8" fontSize={12} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0B0F17', borderColor: '#1E293B', fontSize: '12px' }}
                    />
                    <Bar dataKey="Total Movement" fill="#06B6D4" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SANDBOXED FILE MANAGER */}
      {activeTab === 'FILES' && (
        <div className="space-y-5">
          {/* Security Jail Banner + Traversal Probe */}
          <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-xs">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
              <div>
                <div className="font-semibold text-white">Canonical Path-Traversal Guard Active (sandbox/ jail)</div>
                <div className="text-slate-400">
                  Every path is canonicalized and checked against sandbox root; escaping via .. or absolute paths returns HTTP 403.
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={traversalProbe}
                onChange={(e) => setTraversalProbe(e.target.value)}
                className="bg-[#0B0F17] border border-[#1E293B] rounded-lg px-3 py-1.5 text-xs font-mono text-rose-300 w-48"
              />
              <button
                onClick={runTraversalProbe}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-medium hover:bg-rose-500/25"
              >
                <ShieldAlert className="w-3.5 h-3.5" /> Test Traversal Guard
              </button>
            </div>
          </div>

          {securityAlert && (
            <div className="bg-amber-500/10 border border-amber-500/30 text-amber-200 px-4 py-2.5 rounded-lg text-xs font-mono">
              {securityAlert}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* File Tree */}
            <div className="bg-[#131B2A] border border-[#1E293B] rounded-xl p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-xs font-mono text-cyan-300">
                  sandbox/{currentDir === '.' ? '' : currentDir}
                </div>
                <div className="flex items-center gap-1.5">
                  {currentDir !== '.' && (
                    <button
                      onClick={() => {
                        const parent = currentDir.includes('/')
                          ? currentDir.slice(0, currentDir.lastIndexOf('/'))
                          : '.';
                        loadDirectory(parent);
                      }}
                      className="text-xs font-mono px-2 py-1 rounded bg-[#0B0F17] border border-[#1E293B] text-slate-300"
                    >
                      .. Up
                    </button>
                  )}
                  <button
                    onClick={() => loadDirectory(currentDir)}
                    className="p-1.5 rounded bg-[#0B0F17] border border-[#1E293B] text-slate-400 hover:text-white"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="new_file.txt"
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    className="flex-1 bg-[#0B0F17] border border-[#1E293B] rounded px-2.5 py-1.5 text-xs font-mono text-white"
                  />
                  <button
                    onClick={handleCreateFile}
                    className="px-2.5 py-1.5 rounded bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs flex items-center gap-1"
                  >
                    <FilePlus className="w-3.5 h-3.5" /> File
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="new_folder"
                    value={newDirName}
                    onChange={(e) => setNewDirName(e.target.value)}
                    className="flex-1 bg-[#0B0F17] border border-[#1E293B] rounded px-2.5 py-1.5 text-xs font-mono text-white"
                  />
                  <button
                    onClick={handleCreateDir}
                    className="px-2.5 py-1.5 rounded bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 text-xs flex items-center gap-1"
                  >
                    <FolderPlus className="w-3.5 h-3.5" /> Dir
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[#1E293B]/60 border-t border-[#1E293B]">
                {entries.length === 0 && (
                  <div className="py-4 text-center text-xs text-slate-500">Directory is empty</div>
                )}
                {entries.map((entry) => (
                  <div
                    key={entry.relativePath}
                    className={`flex items-center justify-between py-2 px-2 rounded cursor-pointer transition ${
                      selectedFile?.relativePath === entry.relativePath
                        ? 'bg-cyan-500/15 text-cyan-200'
                        : 'hover:bg-[#0B0F17] text-slate-300'
                    }`}
                  >
                    <button
                      onClick={() => openEntry(entry)}
                      className="flex items-center gap-2 text-xs font-mono text-left flex-1 truncate"
                    >
                      {entry.type === 'directory' ? (
                        <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
                      )}
                      <span className="truncate">{entry.name}</span>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-mono text-slate-500">{entry.modeOctal}</span>
                      <button
                        onClick={() => handleDelete(entry.relativePath)}
                        className="text-slate-500 hover:text-rose-400 p-1"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Editor & POSIX Stat Inspector */}
            <div className="lg:col-span-2 bg-[#131B2A] border border-[#1E293B] rounded-xl p-4 space-y-4">
              {selectedFile ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1E293B]">
                    <div>
                      <div className="text-sm font-mono font-bold text-white">{selectedFile.relativePath}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        Inode #{selectedFile.inode} | {selectedFile.modeSymbolic} ({selectedFile.modeOctal}) | {selectedFile.size} bytes
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={chmodInput}
                        onChange={(e) => setChmodInput(e.target.value)}
                        className="w-20 bg-[#0B0F17] border border-[#1E293B] rounded px-2 py-1 text-xs font-mono text-white"
                      />
                      <button
                        onClick={handleChmod}
                        className="px-3 py-1 rounded bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs font-mono hover:bg-amber-500/30"
                      >
                        chmod
                      </button>
                    </div>
                  </div>

                  {selectedFile.type === 'file' ? (
                    <div className="space-y-3">
                      <textarea
                        rows={8}
                        value={fileContent}
                        onChange={(e) => setFileContent(e.target.value)}
                        className="w-full bg-[#0B0F17] border border-[#1E293B] rounded-lg p-3 text-xs font-mono text-slate-200"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleSaveFile(false)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 text-[#0B0F17] font-semibold text-xs"
                        >
                          <Save className="w-3.5 h-3.5" /> Overwrite File
                        </button>
                        <button
                          onClick={() => handleSaveFile(true)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#0B0F17] border border-[#1E293B] text-slate-200 text-xs"
                        >
                          Append Content
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400 py-4">Directory selected. Inspecting contents in file tree.</div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#1E293B] text-[11px] font-mono">
                    <div className="bg-[#0B0F17] p-2 rounded border border-[#1E293B]">
                      <div className="text-slate-500">Inode</div>
                      <div className="text-slate-200">{selectedFile.inode}</div>
                    </div>
                    <div className="bg-[#0B0F17] p-2 rounded border border-[#1E293B]">
                      <div className="text-slate-500">Links / UID</div>
                      <div className="text-slate-200">
                        {selectedFile.links} / {selectedFile.uid}
                      </div>
                    </div>
                    <div className="bg-[#0B0F17] p-2 rounded border border-[#1E293B]">
                      <div className="text-slate-500">Octal Mode</div>
                      <div className="text-amber-300">{selectedFile.modeOctal}</div>
                    </div>
                    <div className="bg-[#0B0F17] p-2 rounded border border-[#1E293B]">
                      <div className="text-slate-500">Modified</div>
                      <div className="text-slate-200 truncate">{new Date(selectedFile.modifiedAt).toLocaleTimeString()}</div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="h-48 flex items-center justify-center text-xs text-slate-500">
                  Select a file or folder in the sandbox tree to inspect POSIX stat metadata or edit contents.
                </div>
              )}

              {/* Audit Trail */}
              <div className="pt-3 border-t border-[#1E293B]">
                <div className="text-[11px] font-mono uppercase text-slate-500 mb-2">
                  SQLite File Operations Audit Trail
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1 text-[11px] font-mono">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between gap-2 bg-[#0B0F17] px-2.5 py-1.5 rounded border border-[#1E293B]/60"
                    >
                      <span className="text-slate-300 truncate">
                        <span className="text-cyan-400 mr-2">[{log.opType}]</span>
                        {log.filePath}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] shrink-0 ${
                          log.status === 'SUCCESS'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {log.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

