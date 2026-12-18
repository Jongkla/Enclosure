import { Sun, Moon, Terminal, LayoutDashboard, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { type ConnectionStatus, formatTimestamp } from '../utils/telemetry';
import {
  type ConnectivityIndicatorStatus,
  type OverallDiagnosticStatus,
  formatEpochMs,
} from '../utils/diagnostics';

export type AppTab = 'dashboard' | 'camera' | 'diagnostics' | 'serial';

interface TopNavProps {
  activeTab?: AppTab;
  onTabChange?: (tab: AppTab) => void;
  connectionStatus: ConnectionStatus;
  connectivityStatus?: ConnectivityIndicatorStatus;
  connectivityLabel?: string;
  diagnosticStatus?: OverallDiagnosticStatus;
  healthLabel?: string;
  lastHeartbeatMs?: number | null;
  lastHeartbeatSec?: number | null;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function TopNav({
  activeTab = 'dashboard',
  onTabChange,
  connectionStatus,
  connectivityStatus,
  connectivityLabel,
  diagnosticStatus,
  healthLabel,
  lastHeartbeatMs,
  lastHeartbeatSec,
  isDark,
  onToggleTheme,
}: TopNavProps) {
  const effectiveConnectivity: ConnectivityIndicatorStatus =
    connectivityStatus ??
    (connectionStatus === 'online' ? 'online' : 'offline');

  const effectiveConnectivityLabel =
    connectivityLabel ??
    (effectiveConnectivity === 'online'
      ? 'Device Online'
      : effectiveConnectivity === 'delayed'
        ? 'Heartbeat Delayed'
        : effectiveConnectivity === 'unknown'
          ? 'Status Unknown'
          : 'Device Offline');

  const compactConnectivityLabel =
    effectiveConnectivity === 'online'
      ? 'Online'
      : effectiveConnectivity === 'delayed'
        ? 'Delayed'
        : effectiveConnectivity === 'unknown'
          ? 'Unknown'
          : 'Offline';

  const connectivityClasses =
    effectiveConnectivity === 'online'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
      : effectiveConnectivity === 'delayed'
        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
        : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70';

  const connectivityDotClass =
    effectiveConnectivity === 'online'
      ? 'bg-emerald-500'
      : effectiveConnectivity === 'delayed'
        ? 'bg-amber-500'
        : 'bg-rose-500';

  const effectiveHealthStatus: OverallDiagnosticStatus =
    diagnosticStatus ??
    (connectionStatus === 'online'
      ? 'ready'
      : connectionStatus === 'offline'
        ? 'offline'
        : 'waiting');

  const healthClasses = (() => {
    switch (effectiveHealthStatus) {
      case 'ready':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70';
      case 'degraded':
      case 'delayed':
      case 'legacy_firmware':
        return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70';
      case 'fault':
        return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70';
      case 'checking':
      case 'waiting_verification':
        return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
    }
  })();

  const healthDotClass = (() => {
    switch (effectiveHealthStatus) {
      case 'ready':
        return 'bg-emerald-500';
      case 'degraded':
      case 'delayed':
      case 'legacy_firmware':
        return 'bg-amber-500';
      case 'fault':
        return 'bg-rose-500';
      case 'checking':
      case 'waiting_verification':
        return 'bg-sky-500 animate-pulse';
      default:
        return 'bg-slate-400';
    }
  })();

  const effectiveHealthLabel =
    healthLabel ??
    (() => {
      switch (effectiveHealthStatus) {
        case 'ready':
          return 'System Ready';
        case 'degraded':
          return 'System Degraded';
        case 'delayed':
          return 'Heartbeat Delayed';
        case 'legacy_firmware':
          return 'Update Firmware';
        case 'fault':
          return 'System Fault';
        case 'checking':
          return 'Checking';
        case 'waiting_verification':
          return 'Verifying';
        default:
          return 'Status Unavailable';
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
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 min-h-14 sm:h-16 py-2 sm:py-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-3 sm:gap-x-4 gap-y-2">
        <a
          href="#top"
          onClick={() => onTabChange?.('dashboard')}
          className="order-1 text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-500 rounded-sm"
        >
          EnclosureGuard
        </a>

        {onTabChange && (
          <div
            role="tablist"
            aria-label="Primary views"
            className="order-3 sm:order-2 w-full sm:w-auto sm:mr-auto grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'dashboard'}
              data-testid="tab-dashboard-btn"
              onClick={() => onTabChange('dashboard')}
              className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'dashboard'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Dashboard</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'camera'}
              data-testid="tab-camera-config-btn"
              onClick={() => onTabChange('camera')}
              className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'camera'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">Camera Config</span>
              <span className="hidden sm:inline">Camera Configuration</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'diagnostics'}
              data-testid="tab-diagnostics-btn"
              onClick={() => onTabChange('diagnostics')}
              className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'diagnostics'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Diagnostics</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'serial'}
              data-testid="tab-serial-monitor-btn"
              onClick={() => onTabChange('serial')}
              className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'serial'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Terminal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">Serial</span>
              <span className="hidden sm:inline">Serial Monitor</span>
            </button>
          </div>
        )}

        {activeTab === 'dashboard' && (
          <nav
            aria-label="Dashboard sections"
            className="hidden 2xl:flex order-3 2xl:mr-auto items-center gap-5 text-sm font-medium text-slate-600 dark:text-slate-400"
          >
            <a
              href="#capture-section"
              className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Capture
            </a>
            <a
              href="#radar-section"
              className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Radar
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
        )}

        <div className="order-2 sm:order-4 flex items-center gap-2 shrink-0">
          {/* Independent Connectivity Indicator */}
          <div
            role="status"
            aria-live="polite"
            title={heartbeatTitle}
            data-testid="connection-status-badge"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${connectivityClasses}`}
          >
            <span aria-hidden="true" className={`w-2 h-2 rounded-full ${connectivityDotClass}`} />
            <span className="sm:hidden">{compactConnectivityLabel}</span>
            <span className="hidden sm:inline">{effectiveConnectivityLabel}</span>
          </div>

          {/* Independent Hardware Health Indicator */}
          {diagnosticStatus !== undefined && (
            <div
              role="status"
              aria-live="polite"
              data-testid="nav-health-status-badge"
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${healthClasses}`}
            >
              <span aria-hidden="true" className={`w-2 h-2 rounded-full ${healthDotClass}`} />
              <span>{effectiveHealthLabel}</span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            data-testid="theme-toggle-btn"
            className="inline-flex items-center justify-center gap-2 h-9 px-2.5 sm:px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 cursor-pointer"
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
