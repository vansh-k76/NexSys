import { useEffect, useState } from 'react';
import { Settings, Palette, Bell, Database, Wifi, Save, Zap } from 'lucide-react';
import { PlatformSettings, ThemePreset } from '../types/nexsys';

interface SettingsPageProps {
  settings: PlatformSettings;
  socketConnected: boolean;
  onSaveSettings: (patch: Partial<PlatformSettings>) => Promise<void>;
}

export function SettingsPage({ settings, socketConnected, onSaveSettings }: SettingsPageProps) {
  const [draft, setDraft] = useState<PlatformSettings>(settings);
  const [tableCounts, setTableCounts] = useState<Record<string, number>>({});
  const [environment, setEnvironment] = useState<Record<string, any> | null>(null);
  const [saving, setSaving] = useState(false);

  const loadMetadata = async () => {
    const res = await fetch('/api/system/settings');
    if (res.ok) {
      const json = await res.json();
      setTableCounts(json.tableCounts || {});
      setEnvironment(json.environment || null);
      if (json.settings) {
        setDraft(json.settings);
      }
    }
  };

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    loadMetadata();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings(draft);
      await loadMetadata();
    } finally {
      setSaving(false);
    }
  };

  const triggerEvent = async (category: 'WORKLOAD_COMPLETED' | 'LOCK_TIMEOUT' | 'DEADLOCK_DETECTED') => {
    await fetch('/api/system/test-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category }),
    });
  };

  const themes: Array<{ id: ThemePreset; name: string; desc: string; swatch: string }> = [
    { id: 'dark-cyan', name: 'Obsidian Dark (Default)', desc: 'Balanced dark developer canvas with cyan accents', swatch: '#22D3EE' },
    { id: 'high-contrast', name: 'High-Contrast Accessible', desc: 'Deep pitch background & crisp slate borders for legibility', swatch: '#38BDF8' },
    { id: 'emerald-terminal', name: 'Emerald Kernel Terminal', desc: 'Low-glare forest terminal tones for extended sessions', swatch: '#34D399' },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-cyan-400" />
            <h1 className="text-xl font-bold text-white">Platform Settings &amp; Synchronized Theme</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Configure theme presets, live telemetry polling cadence, REST WebSocket-drop fallback intervals, and global notifications.
          </p>
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs transition"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Applying...' : 'Apply Settings'}
        </button>
      </div>

      {/* Synchronized Theme Manager */}
      <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-4">
        <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-300">
          <Palette className="w-4 h-4 text-cyan-400" />
          Synchronized Theme Manager
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {themes.map((t) => {
            const active = draft.theme === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  const next = { ...draft, theme: t.id };
                  setDraft(next);
                  onSaveSettings({ theme: t.id });
                }}
                className={`text-left p-4 rounded-xl border transition ${
                  active ? 'border-cyan-400 bg-cyan-500/10' : 'border-[#1E293B] bg-[#0B0F17] hover:border-slate-500'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-white">{t.name}</span>
                  <span className="w-3 h-3 rounded-full" style={{ backgroundColor: t.swatch }} />
                </div>
                <p className="text-[11px] text-slate-400">{t.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Telemetry & Fallback Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-300">
            <Wifi className="w-4 h-4 text-cyan-400" />
            Telemetry &amp; REST Fallback Polling
          </div>

          <div className="space-y-4 text-xs">
            <label className="flex items-center justify-between p-3 rounded-lg bg-[#0B0F17] border border-[#1E293B]">
              <span className="text-slate-200">Enable Live 1s Socket Telemetry Stream</span>
              <input
                type="checkbox"
                checked={draft.telemetryEnabled}
                onChange={(e) => setDraft({ ...draft, telemetryEnabled: e.target.checked })}
                className="accent-cyan-400 w-4 h-4"
              />
            </label>

            <div>
              <div className="flex justify-between font-mono text-[11px] text-slate-400 mb-1">
                <span>Telemetry Interval</span>
                <span className="text-cyan-400">{draft.telemetryIntervalMs} ms</span>
              </div>
              <input
                type="range"
                min={500}
                max={5000}
                step={250}
                value={draft.telemetryIntervalMs}
                onChange={(e) => setDraft({ ...draft, telemetryIntervalMs: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </div>

            <div>
              <div className="flex justify-between font-mono text-[11px] text-slate-400 mb-1">
                <span>REST Fallback Polling Interval (when WebSocket drops)</span>
                <span className="text-amber-300">{draft.restFallbackIntervalMs} ms</span>
              </div>
              <input
                type="range"
                min={1000}
                max={10000}
                step={500}
                value={draft.restFallbackIntervalMs}
                onChange={(e) => setDraft({ ...draft, restFallbackIntervalMs: Number(e.target.value) })}
                className="w-full accent-amber-400"
              />
            </div>

            <div className="text-[11px] font-mono text-slate-400">
              Transport state:{' '}
              <span className={socketConnected ? 'text-emerald-400' : 'text-amber-300'}>
                {socketConnected ? 'WebSocket Primary Connected' : 'REST Polling Fallback Active'}
              </span>
            </div>
          </div>
        </div>

        {/* Notifications & Diagnostics */}
        <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-300">
            <Bell className="w-4 h-4 text-cyan-400" />
            Notification Toast System &amp; Diagnostics
          </div>

          <label className="flex items-center justify-between p-3 rounded-lg bg-[#0B0F17] border border-[#1E293B] text-xs">
            <span className="text-slate-200">Show Global Event Toasts</span>
            <input
              type="checkbox"
              checked={draft.toastNotifications}
              onChange={(e) => setDraft({ ...draft, toastNotifications: e.target.checked })}
              className="accent-cyan-400 w-4 h-4"
            />
          </label>

          <div className="space-y-2">
            <div className="text-[11px] font-mono text-slate-400">Trigger Diagnostic Broadcast Event:</div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => triggerEvent('WORKLOAD_COMPLETED')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-mono"
              >
                <Zap className="w-3.5 h-3.5" /> WORKLOAD_COMPLETED
              </button>
              <button
                onClick={() => triggerEvent('LOCK_TIMEOUT')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-mono"
              >
                <Zap className="w-3.5 h-3.5" /> LOCK_TIMEOUT
              </button>
              <button
                onClick={() => triggerEvent('DEADLOCK_DETECTED')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-mono"
              >
                <Zap className="w-3.5 h-3.5" /> DEADLOCK_DETECTED
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* SQLite Storage Inspection */}
      <div className="rounded-xl border border-[#1E293B] bg-[#131B2A] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-300">
            <Database className="w-4 h-4 text-cyan-400" />
            SQLite Persistence &amp; Runtime Environment
          </div>
          {environment && (
            <span className="text-[11px] font-mono text-slate-400">
              {environment.platform} &bull; {environment.nodeVersion} &bull; Sockets: {environment.connectedSockets}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {Object.entries(tableCounts).map(([table, count]) => (
            <div key={table} className="rounded-lg bg-[#0B0F17] border border-[#1E293B] p-3">
              <div className="text-[10px] font-mono text-slate-500 truncate">{table}</div>
              <div className="text-lg font-mono font-bold text-white mt-0.5">{count}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

