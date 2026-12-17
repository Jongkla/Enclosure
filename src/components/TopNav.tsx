import { Sun, Moon } from 'lucide-react';
import { type ConnectionStatus, formatTimestamp } from '../utils/telemetry';
import { type OverallDiagnosticStatus, formatEpochMs } from '../utils/diagnostics';

interface TopNavProps {
  connectionStatus: ConnectionStatus;
  diagnosticStatus?: OverallDiagnosticStatus;
  lastHeartbeatMs?: number | null;
  lastHeartbeatSec?: number | null;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function TopNav({
  connectionStatus,
  diagnosticStatus,
  lastHeartbeatMs,
  lastHeartbeatSec,
  isDark,
  onToggleTheme,
}: TopNavProps) {
  const effectiveStatus: OverallDiagnosticStatus =
    diagnosticStatus ??
    (connectionStatus === 'online'
      ? 'ready'
      : connectionStatus === 'offline'
        ? 'offline'
        : 'waiting');

  const statusClasses = (() => {
    switch (effectiveStatus) {
      case 'ready':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70';
      case 'degraded':
        return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70';
      case 'checking':
      case 'waiting_verification':
        return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70';
      case 'offline':
      case 'firebase_disconnected':
        return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70';
      default:
        return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70';
    }
  })();

  const dotClass = (() => {
    switch (effectiveStatus) {
      case 'ready':
        return 'bg-emerald-500';
      case 'degraded':
        return 'bg-amber-500';
      case 'checking':
      case 'waiting_verification':
        return 'bg-sky-500 animate-pulse';
      case 'offline':
      case 'firebase_disconnected':
        return 'bg-rose-500';
      default:
        return 'bg-amber-500';
    }
  })();

  const statusText = (() => {
    switch (effectiveStatus) {
      case 'ready':
        return 'System Ready';
      case 'degraded':
        return 'System Degraded';
      case 'checking':
        return 'Checking...';
      case 'waiting_verification':
        return 'Verifying...';
      case 'firebase_disconnected':
        return 'Firebase Disconnected';
      case 'offline':
        return 'ESP32 Offline';
      default:
        return 'Waiting for Device';
    }
  })();

  const heartbeatTitle =
    lastHeartbeatMs && lastHeartbeatMs > 0
      ? `Last ESP32 /device_health heartbeat: ${formatEpochMs(lastHeartbeatMs)}`
      : lastHeartbeatSec && lastHeartbeatSec > 0
        ? `Last ESP32 telemetry: ${formatTimestamp(lastHeartbeatSec).full}`
        : 'Awaiting fresh heartbeat from /device_health';

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B0F17]/95 backdrop-blur-sm">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        <a
          href="#top"
          className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-500 rounded-sm"
        >
          EnclosureGuard
        </a>

        <nav
          aria-label="Dashboard sections"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400"
        >
          <a
            href="#diagnostics-section"
            className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Diagnostics
          </a>
          <a
            href="#capture-section"
            className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Capture
          </a>
          <a
            href="#corrosion-section"
            className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Corrosion
          </a>
          <a
            href="#controls-section"
            className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Controls
          </a>
          <a
            href="#telemetry-section"
            className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Telemetry Log
          </a>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <div
            role="status"
            aria-live="polite"
            title={heartbeatTitle}
            data-testid="connection-status-badge"
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${statusClasses}`}
          >
            <span aria-hidden="true" className={`w-2 h-2 rounded-full ${dotClass}`} />
            <span>{statusText}</span>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            data-testid="theme-toggle-btn"
            className="inline-flex items-center justify-center gap-2 h-9 px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 cursor-pointer"
          >
            {isDark ? (
              <>
                <Sun className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Dark</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
