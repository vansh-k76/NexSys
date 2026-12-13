import { useState, useEffect, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  Activity,
  Database,
  Wifi,
  WifiOff,
  Cpu,
  ShieldAlert,
  HardDrive,
  LayoutDashboard,
  History,
  Settings,
  Loader2,
  X,
  CheckCircle2,
  AlertTriangle,
  Info,
  BookOpen,
  GitMerge,
} from 'lucide-react';
import { GuideCard } from './components/GuideCard';
import {
  ActiveRoute,
  ActiveWorkloadItem,
  HealthResponse,
  PingPongLog,
  PlatformSettings,
  SystemNotification,
  ThemePreset,
} from './types/nexsys';
import { OverviewPage } from './pages/OverviewPage';
import { CpuSchedulerPage } from './pages/CpuSchedulerPage';
import { MlfqSchedulerPage } from './pages/MlfqSchedulerPage';
import { DeadlockMonitorPage } from './pages/DeadlockMonitorPage';
import { MemoryManagerPage } from './pages/MemoryManagerPage';
import { DiskAndFilesPage } from './pages/DiskAndFilesPage';
import { ExecutionHistoryPage } from './pages/ExecutionHistoryPage';
import { SettingsPage } from './pages/SettingsPage';

const DEFAULT_SETTINGS: PlatformSettings = {
  telemetryEnabled: true,
  telemetryIntervalMs: 1000,
  restFallbackIntervalMs: 2500,
  theme: 'dark-cyan',
  toastNotifications: true,
  maxHistoryLimit: 100,
};

interface NavSection {
  title: string;
  items: Array<{
    id: ActiveRoute;
    label: string;
    plainLabel: string;
    icon: typeof LayoutDashboard;
  }>;
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Dashboard',
    items: [
      { id: 'overview', label: 'System Overview', plainLabel: 'Live PC health', icon: LayoutDashboard },
    ],
  },
  {
    title: 'CPU Scheduling',
    items: [
      { id: 'mlfq', label: 'MLFQ Scheduler', plainLabel: 'Multi-Level Feedback Queue', icon: GitMerge },
      { id: 'scheduler', label: 'CPU Scheduler', plainLabel: 'FCFS, SJF, RR, Priority', icon: Cpu },
    ],
  },
  {
    title: 'OS Management',
    items: [
      { id: 'deadlocks', label: 'Deadlock Monitor', plainLabel: 'Banker safety & detection', icon: ShieldAlert },
      { id: 'memory', label: 'Memory Manager', plainLabel: 'Paging & allocation', icon: Activity },
      { id: 'disk', label: 'Disk Scheduler', plainLabel: 'SSTF, SCAN, C-SCAN', icon: HardDrive },
    ],
  },
  {
    title: 'System & Logs',
    items: [
      { id: 'history', label: 'Execution History', plainLabel: 'Task logbook', icon: History },
      { id: 'settings', label: 'Settings', plainLabel: 'Theme & display', icon: Settings },
    ],
  },
];

export default function App() {
  const getInitialRoute = (): ActiveRoute => {
    const hash = window.location.hash.replace('#', '') as ActiveRoute;
    const params = new URLSearchParams(window.location.search);
    const tab = (params.get('tab') || hash) as ActiveRoute;
    const validRoutes: ActiveRoute[] = [
      'overview', 'scheduler', 'mlfq', 'deadlocks', 'memory', 'disk', 'history', 'settings'
    ];
    return validRoutes.includes(tab) ? tab : 'overview';
  };

  const [activeRoute, setActiveRoute] = useState<ActiveRoute>(getInitialRoute);

  useEffect(() => {
    const handleLocationChange = () => {
      const hash = window.location.hash.replace('#', '') as ActiveRoute;
      const params = new URLSearchParams(window.location.search);
      const tab = (params.get('tab') || hash) as ActiveRoute;
      const validRoutes: ActiveRoute[] = [
        'overview', 'scheduler', 'mlfq', 'deadlocks', 'memory', 'disk', 'history', 'settings'
      ];
      if (validRoutes.includes(tab)) {
        setActiveRoute(tab);
      }
    };
    window.addEventListener('hashchange', handleLocationChange);
    window.addEventListener('popstate', handleLocationChange);
    return () => {
      window.removeEventListener('hashchange', handleLocationChange);
      window.removeEventListener('popstate', handleLocationChange);
    };
  }, []);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [socketConnected, setSocketConnected] = useState<boolean>(false);
  const [logs, setLogs] = useState<PingPongLog[]>([]);
  const [testingRest, setTestingRest] = useState<boolean>(false);
  const [testingSocket, setTestingSocket] = useState<boolean>(false);

  // Phase 10 unified platform state
  const [activeWorkloads, setActiveWorkloads] = useState<ActiveWorkloadItem[]>([]);
  const [toasts, setToasts] = useState<SystemNotification[]>([]);
  const [beginnerMode, setBeginnerMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('nexsys_beginner_mode');
    return saved === null ? true : saved === 'true';
  });

  useEffect(() => {
    localStorage.setItem('nexsys_beginner_mode', String(beginnerMode));
  }, [beginnerMode]);
  const [settings, setSettings] = useState<PlatformSettings>(() => {
    const savedTheme = localStorage.getItem('nexsys_theme') as ThemePreset | null;
    return savedTheme ? { ...DEFAULT_SETTINGS, theme: savedTheme } : DEFAULT_SETTINGS;
  });

  const seenToastIdsRef = useRef<Set<string>>(new Set());
  const toastEnabledRef = useRef<boolean>(true);
  toastEnabledRef.current = settings.toastNotifications;

  // Apply synchronized CSS theme attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    localStorage.setItem('nexsys_theme', settings.theme);
  }, [settings.theme]);

  const enqueueToast = useCallback((note: SystemNotification) => {
    if (!toastEnabledRef.current) return;
    if (seenToastIdsRef.current.has(note.id)) return;
    seenToastIdsRef.current.add(note.id);
    if (seenToastIdsRef.current.size > 100) {
      const oldest = seenToastIdsRef.current.values().next().value;
      if (oldest) seenToastIdsRef.current.delete(oldest);
    }

    setToasts((prev) => [note, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== note.id));
    }, 6000);
  }, []);

  const fetchHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/health');
      if (res.ok) {
        const data = await res.json();
        setHealth(data);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const fetchActiveWorkloads = useCallback(async () => {
    try {
      const res = await fetch('/api/workloads/active');
      if (res.ok) {
        const json = await res.json();
        setActiveWorkloads(json.activeWorkloads || []);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/system/settings');
      if (res.ok) {
        const json = await res.json();
        if (json.settings) {
          setSettings(json.settings);
        }
      }
    } catch {
      // keep defaults
    }
  }, []);

  useEffect(() => {
    fetchHealth();
    fetchActiveWorkloads();
    fetchSettings();
    const healthTimer = setInterval(fetchHealth, 10000);
    return () => clearInterval(healthTimer);
  }, [fetchHealth, fetchActiveWorkloads, fetchSettings]);

  useEffect(() => {
    const s = io('http://localhost:5000', {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 8,
    });

    s.on('connect', () => {
      setSocketConnected(true);
      fetchActiveWorkloads();
    });
    s.on('disconnect', () => setSocketConnected(false));

    s.on('pong', (data: any) => {
      const now = Date.now();
      const latency = now - (data.clientTimestamp || now);
      setLogs((prev) => [
        {
          id: Math.random().toString(36).substring(7),
          type: 'WEBSOCKET',
          timestamp: new Date().toLocaleTimeString(),
          latencyMs: latency,
          message: `Echo received: "${data.serverAck}"`,
        },
        ...prev.slice(0, 9),
      ]);
      setTestingSocket(false);
    });

    s.on('notification:event', (note: SystemNotification) => {
      enqueueToast(note);
      fetchActiveWorkloads();
    });

    s.on('workload:status', () => {
      fetchActiveWorkloads();
    });

    s.on('scheduling:dispatch_started', fetchActiveWorkloads);
    s.on('scheduling:dispatch_completed', fetchActiveWorkloads);

    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, [enqueueToast, fetchActiveWorkloads]);

  // Automatic REST polling fallback when WebSocket connection drops
  useEffect(() => {
    if (socketConnected) return;
    const poll = async () => {
      await fetchActiveWorkloads();
      try {
        const res = await fetch('/api/system/notifications?limit=5');
        if (res.ok) {
          const json = await res.json();
          const list: SystemNotification[] = json.notifications || [];
          // Only enqueue events produced within last 12 seconds so stale events aren't replayed on reload
          const now = Date.now();
          for (const n of list) {
            const age = now - new Date(n.timestamp).getTime();
            if (age < 12000) {
              enqueueToast(n);
            }
          }
        }
      } catch {
        // ignore transient fallback poll error
      }
    };

    const timer = setInterval(poll, Math.max(1000, settings.restFallbackIntervalMs));
    return () => clearInterval(timer);
  }, [socketConnected, settings.restFallbackIntervalMs, fetchActiveWorkloads, enqueueToast]);

  const handleSaveSettings = async (patch: Partial<PlatformSettings>) => {
    const res = await fetch('/api/system/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const json = await res.json();
      if (json.settings) {
        setSettings(json.settings);
      }
    }
  };

  const handleCancelActiveWorkload = async (workloadId: string) => {
    await fetch(`/api/workloads/${encodeURIComponent(workloadId)}/cancel`, { method: 'POST' });
    await fetchActiveWorkloads();
  };

  const handleRestPing = async () => {
    setTestingRest(true);
    const start = Date.now();
    try {
      const res = await fetch('/api/ping-pong', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientTime: new Date().toISOString(), payload: 'REST Handshake Probe' }),
      });
      const end = Date.now();
      if (res.ok) {
        const data = await res.json();
        setLogs((prev) => [
          {
            id: Math.random().toString(36).substring(7),
            type: 'REST',
            timestamp: new Date().toLocaleTimeString(),
            latencyMs: end - start,
            message: `REST response: "${data.echo}" (Server: ${data.reply})`,
          },
          ...prev.slice(0, 9),
        ]);
      }
    } catch (err: any) {
      setLogs((prev) => [
        {
          id: Math.random().toString(36).substring(7),
          type: 'REST',
          timestamp: new Date().toLocaleTimeString(),
          latencyMs: 0,
          message: `Error: ${err.message}`,
        },
        ...prev.slice(0, 9),
      ]);
    } finally {
      setTestingRest(false);
    }
  };

  const handleSocketPing = () => {
    if (!socket || !socketConnected) return;
    setTestingSocket(true);
    socket.emit('ping', {
      clientTimestamp: Date.now(),
      clientInfo: 'NexSys UI Probe',
    });
  };

  const executionMode = health?.services.executionMode || 'HOST_SUPERVISOR';

  return (
    <div className="min-h-screen nx-shell-bg flex flex-col font-sans">
      {/* Top Navigation Bar */}
      <header className="h-16 border-b nx-header backdrop-blur px-6 flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 font-mono font-bold text-lg">
            N
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold tracking-tight text-white text-base">NexSys</span>
              <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                v2.0 Release
              </span>
            </div>
            <p className="text-xs text-slate-400">Next-Generation System Management &bull; Real-Time Multi-Level Feedback Queue (MLFQ) Lab</p>
          </div>
        </div>

        {/* Global Connection & Beginner Mode Pills */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            onClick={() => setBeginnerMode((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition ${
              beginnerMode
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                : 'bg-[#0B0F17] border-[#1E293B] text-slate-400 hover:text-slate-200'
            }`}
            title="Toggle plain-English explanations, analogies & term glossary on every page"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Beginner Guide: {beginnerMode ? 'ON' : 'OFF'}</span>
          </button>

          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0B0F17] border border-[#1E293B] text-xs font-mono">
            {socketConnected ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-400">Socket.io Connected</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-amber-300">REST Fallback Polling</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0B0F17] border border-[#1E293B] text-xs font-mono">
            <Database className="w-3.5 h-3.5 text-cyan-400" />
            <span className={health?.services.database === 'connected' ? 'text-cyan-400' : 'text-amber-400'}>
              SQLite: {health?.services.database || 'checking...'}
            </span>
          </div>
        </div>
      </header>

      {/* Unified Global Execution Banner */}
      {activeWorkloads.length > 0 && (
        <div className="bg-cyan-500/10 border-b border-cyan-500/30 px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-cyan-200">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400 shrink-0" />
            <span className="font-semibold">
              {activeWorkloads.length} Active Background Workload{activeWorkloads.length > 1 ? 's' : ''}:
            </span>
            <span className="font-mono text-[11px] text-cyan-100">
              {activeWorkloads.map((w) => `${w.name} (${w.type})`).join(' • ')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {activeWorkloads.slice(0, 2).map((w) => (
              <button
                key={w.id}
                onClick={() => handleCancelActiveWorkload(w.id)}
                className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-200 font-mono text-[11px] hover:bg-rose-500/25"
              >
                Cancel {w.id.slice(0, 10)}
              </button>
            ))}
            <button
              onClick={() => setActiveRoute('history')}
              className="px-2.5 py-0.5 rounded bg-[#0B0F17] border border-cyan-500/40 text-cyan-300 font-mono text-[11px]"
            >
              Inspect Queue
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col md:flex-row">
        {/* Persistent Left Sidebar (All 13 Views) */}
        <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r nx-sidebar p-4 flex flex-col justify-between shrink-0">
          <div className="space-y-4">
            {NAV_SECTIONS.map((section) => (
              <div key={section.title}>
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 px-2 mb-1.5">
                  {section.title}
                </div>
                <nav className="space-y-0.5">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeRoute === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => setActiveRoute(item.id)}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition ${
                          active
                            ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                            : 'text-slate-300 hover:bg-[#131B2A] border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 truncate text-left">
                          <Icon className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                          <span className="flex flex-col truncate">
                            <span className="truncate leading-tight font-medium">{item.label}</span>
                            {beginnerMode && (
                              <span className="text-[10px] font-normal text-slate-400 truncate">
                                {item.plainLabel}
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </nav>
              </div>
            ))}
          </div>

          <div className="hidden md:block pt-4 mt-4 border-t border-[#1E293B] text-[11px] font-mono text-slate-500 space-y-1">
            <div>Engine: {executionMode}</div>
            <div>Host OS: {health?.hostOs || 'detecting...'}</div>
            <div>Theme: {settings.theme}</div>
          </div>
        </aside>

        {/* Main Content Area (8 Dedicated Functional Views) */}
        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">
          <GuideCard route={activeRoute} beginnerMode={beginnerMode} />
          {activeRoute === 'overview' && (
            <OverviewPage
              health={health}
              socket={socket}
              socketConnected={socketConnected}
              logs={logs}
              testingRest={testingRest}
              testingSocket={testingSocket}
              onRestPing={handleRestPing}
              onSocketPing={handleSocketPing}
              onNavigateScheduler={() => setActiveRoute('mlfq')}
            />
          )}
          {activeRoute === 'mlfq' && <MlfqSchedulerPage socket={socket} />}
          {activeRoute === 'scheduler' && <CpuSchedulerPage socket={socket} />}
          {activeRoute === 'deadlocks' && <DeadlockMonitorPage />}
          {activeRoute === 'memory' && <MemoryManagerPage />}
          {activeRoute === 'disk' && <DiskAndFilesPage fixedMode="DISK" />}
          {activeRoute === 'history' && (
            <ExecutionHistoryPage onRefreshActive={fetchActiveWorkloads} />
          )}
          {activeRoute === 'settings' && (
            <SettingsPage
              settings={settings}
              socketConnected={socketConnected}
              onSaveSettings={handleSaveSettings}
            />
          )}
        </main>
      </div>

      {/* Global Notification Toast System */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0">
          {toasts.map((toast) => {
            const borderClass =
              toast.severity === 'success'
                ? 'border-emerald-500/50 bg-[#0F1E1A]/95'
                : toast.severity === 'warning'
                ? 'border-amber-500/50 bg-[#1F1A0F]/95'
                : toast.severity === 'error'
                ? 'border-rose-500/50 bg-[#1F1117]/95'
                : 'border-cyan-500/50 bg-[#131B2A]/95';

            const ToastIcon =
              toast.severity === 'success'
                ? CheckCircle2
                : toast.severity === 'warning' || toast.severity === 'error'
                ? AlertTriangle
                : Info;

            return (
              <div
                key={toast.id}
                className={`pointer-events-auto rounded-xl border ${borderClass} backdrop-blur p-3.5 shadow-2xl flex items-start gap-3`}
              >
                <ToastIcon className="w-4 h-4 mt-0.5 text-cyan-300 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">{toast.title}</span>
                    <span className="text-[9px] font-mono text-slate-400 shrink-0">{toast.category}</span>
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">{toast.message}</p>
                </div>
                <button
                  onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                  className="text-slate-400 hover:text-white shrink-0"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Footer */}
      <footer className="h-12 border-t border-[#1E293B] bg-[#131B2A]/50 px-6 flex items-center justify-between text-xs text-slate-500">
        <div>NexSys &copy; 2026 — One Platform. Complete System Control.</div>
        <div className="font-mono text-[11px]">Phase 11: Security Hardening, Automated QA &amp; Release</div>
      </footer>
    </div>
  );
}
