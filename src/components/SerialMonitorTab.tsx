import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Terminal,
  Pause,
  Play,
  Trash2,
  Download,
  ArrowDownToLine,
  Wifi,
  WifiOff,
  AlertTriangle,
  ShieldAlert,
  Clock,
} from 'lucide-react';
import { type LiveStatusData, formatTimestamp, isLiveStatusFresh, isValidResistanceReading } from '../utils/telemetry';
import {
  type BrowserHandshakeState,
  type DeviceHealthData,
  type HardwareCapabilities,
  type HeartbeatFreshness,
  formatEpochMs,
} from '../utils/diagnostics';
import {
  type SerialBufferState,
  computeEstimatedUptimeMs,
  formatUptimeDuration,
} from '../utils/serialMonitor';
import { formatCameraProfileSummaryLine } from '../utils/cameraTuning';

interface SerialMonitorTabProps {
  health: DeviceHealthData | null;
  liveStatus: LiveStatusData | null;
  freshness: HeartbeatFreshness;
  handshake: BrowserHandshakeState;
  capabilities: HardwareCapabilities;
  serverNowMs: number;
  serialBuffer: SerialBufferState;
  autoScroll: boolean;
  onToggleAutoScroll: (next: boolean) => void;
  onTogglePause: () => void;
  onClearLogs: () => void;
  onExportText: () => string;
}

type SerialFilterMode = 'all' | 'warnings_errors';

export function SerialMonitorTab({
  health,
  liveStatus,
  freshness,
  handshake,
  capabilities,
  serverNowMs,
  serialBuffer,
  autoScroll,
  onToggleAutoScroll,
  onTogglePause,
  onClearLogs,
  onExportText,
}: SerialMonitorTabProps) {
  const [filterMode, setFilterMode] = useState<SerialFilterMode>('all');
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  const visibleLines = useMemo(() => {
    if (filterMode === 'warnings_errors') {
      return serialBuffer.lines.filter(
        (line) =>
          line.type === 'boot_separator' ||
          line.severity === 'warning' ||
          line.severity === 'error'
      );
    }
    return serialBuffer.lines;
  }, [serialBuffer.lines, filterMode]);

  useEffect(() => {
    if (!autoScroll || serialBuffer.paused || !logContainerRef.current) {
      return;
    }
    logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
  }, [visibleLines.length, autoScroll, serialBuffer.paused]);

  const estimatedUptimeMs = computeEstimatedUptimeMs(
    health?.uptime_ms ?? null,
    health?.heartbeat_at ?? 0,
    serverNowMs,
    freshness.isFresh
  );

  const liveFresh = isLiveStatusFresh(
    liveStatus,
    health?.session_id ?? null,
    serverNowMs
  );

  const probeResistanceDisplay = (() => {
    if (!health && !liveStatus) return 'Unavailable';
    if (liveStatus) {
      if (!liveStatus.probe_connected || !isValidResistanceReading(liveStatus.resistance_ohms)) {
        return 'Unavailable (Probe Open / Invalid)';
      }
      if (!liveFresh && !freshness.isFresh) {
        return `${liveStatus.resistance_ohms.toFixed(4)} Ω (Last known · Stale)`;
      }
      if (!liveFresh) {
        return 'Unavailable (Sample Stale)';
      }
      return `${liveStatus.resistance_ohms.toFixed(4)} Ω`;
    }
    if (health && health.probe_connected === false) {
      return 'Unavailable (Probe Open / Invalid)';
    }
    if (health && isValidResistanceReading(health.resistance_ohms)) {
      return freshness.isFresh
        ? `${health.resistance_ohms.toFixed(4)} Ω`
        : `${health.resistance_ohms.toFixed(4)} Ω (Last known)`;
    }
    return 'Unavailable';
  })();

  const wifiDisplay = (() => {
    if (!capabilities.firebaseConnected) return 'Unknown (Browser disconnected)';
    if (!health || health.wifi_connected === null) return 'Unknown';
    const stateText = health.wifi_connected ? 'Connected' : 'Disconnected';
    return freshness.isFresh ? stateText : `${stateText} (Last known)`;
  })();

  const rssiDisplay =
    health && health.wifi_rssi_dbm !== null
      ? `${health.wifi_rssi_dbm} dBm${freshness.isFresh ? '' : ' (Last known)'}`
      : 'Unavailable';

  const heapDisplay =
    health && health.free_heap_bytes !== null
      ? `${(health.free_heap_bytes / 1024).toFixed(1)} KiB (${health.free_heap_bytes.toLocaleString()} B)`
      : 'Unavailable';

  const flashDisplay =
    health && health.flash_on !== null
      ? `${health.flash_on ? 'ON' : 'OFF'}${freshness.isFresh ? ' (Device reported)' : ' (Last known)'}`
      : 'Unavailable';

  const radarDisplay = health
    ? `Monitoring enabled · ${health.radar_out ? 'HIGH (Motion detected)' : 'LOW (No motion)'} · ${health.radar_rising_edges} edges${
        !freshness.isFresh ? ' · Last known' : ''
      }`
    : 'Unavailable';

  const cameraSummary = health
    ? `Local: ${health.camera_local} · Upload: ${health.camera_upload} · Received: ${
        health.camera_received ? 'Yes' : 'No'
      }${
        health.last_capture_status !== 'none'
          ? ` · Last capture: ${health.last_capture_status} (${health.last_capture_source}${
              health.last_capture_id ? ` #${health.last_capture_id}` : ''
            })`
          : ''
      }`
    : 'Unavailable';

  const cameraProfileSummary = !health
    ? 'Waiting for /device_health'
    : !health.supportsCameraTuning
      ? 'Unavailable (Requires camera-tuning-1.2 firmware)'
      : formatCameraProfileSummaryLine(health.camera_config, freshness.isFresh);

  const corrosionSummary = health
    ? `Live: ${health.corrosion_live} · Startup: ${health.corrosion_sensor} (${health.probe_samples}/5 valid, ${health.attempts}/5 attempts)`
    : 'Unavailable';

  const heartbeatAgeText =
    health && health.heartbeat_at > 0
      ? `${formatEpochMs(health.heartbeat_at)} (${
          freshness.isFutureInvalid
            ? 'Invalid future timestamp'
            : freshness.ageMs !== null
              ? `${Math.floor(freshness.ageMs / 1000)}s ago`
              : '—'
        })`
      : 'Waiting for heartbeat';

  const handleDownloadTxt = () => {
    const content = onExportText();
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `enclosureguard-serial-${health?.boot_id ?? 'log'}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const [changedFields, setChangedFields] = useState<Record<string, boolean>>({});
  const prevValuesRef = useRef<Record<string, string>>({});

  type StatusTone = 'good' | 'warn' | 'bad' | 'live' | 'neutral';

  const toneTextClass = (tone: StatusTone): string => {
    switch (tone) {
      case 'good':
        return 'text-emerald-600 dark:text-emerald-400';
      case 'warn':
        return 'text-amber-600 dark:text-amber-400';
      case 'bad':
        return 'text-rose-600 dark:text-rose-400';
      case 'live':
        return 'text-sky-600 dark:text-sky-400';
      default:
        return 'text-slate-600 dark:text-slate-300';
    }
  };

  const wifiTone: StatusTone =
    !capabilities.firebaseConnected || health?.wifi_connected === false
      ? 'bad'
      : health?.wifi_connected
        ? freshness.isFresh
          ? 'good'
          : 'warn'
        : 'neutral';

  const linkHeartbeatTone: StatusTone =
    capabilities.websiteLink.isVerified && capabilities.connectivityStatus === 'online'
      ? 'good'
      : capabilities.connectivityStatus === 'offline' || !capabilities.firebaseConnected
        ? 'bad'
        : 'warn';

  const rssiTone: StatusTone =
    !health || health.wifi_rssi_dbm === null
      ? 'neutral'
      : health.wifi_rssi_dbm >= -65
        ? freshness.isFresh
          ? 'good'
          : 'warn'
        : health.wifi_rssi_dbm >= -80
          ? 'warn'
          : 'bad';

  const rttTone: StatusTone =
    capabilities.websiteLink.rttMs === null
      ? 'neutral'
      : capabilities.websiteLink.rttMs <= 1500
        ? 'good'
        : capabilities.websiteLink.rttMs <= 5000
          ? 'warn'
          : 'bad';

  const cameraTone: StatusTone =
    !health
      ? 'neutral'
      : health.camera_local === 'fail' || health.camera_upload === 'fail' || health.last_capture_status === 'fail'
        ? 'bad'
        : health.camera_local === 'pass' && health.camera_upload === 'pass' && health.camera_received
          ? freshness.isFresh
            ? 'good'
            : 'warn'
          : 'warn';

  const cameraProfileTone: StatusTone =
    !health
      ? 'neutral'
      : !health.supportsCameraTuning
        ? 'neutral'
        : !health.camera_config || !health.camera_config.settings_valid || !health.camera_config.sensor_applied
          ? 'bad'
          : !freshness.isFresh || !health.camera_config.persisted
            ? 'warn'
            : 'good';

  const corrosionTone: StatusTone =
    !health
      ? 'neutral'
      : health.corrosion_sensor === 'fail' || health.corrosion_live === 'fail'
        ? 'bad'
        : health.corrosion_sensor === 'pass' && health.corrosion_live === 'pass'
          ? freshness.isFresh
            ? 'good'
            : 'warn'
          : 'warn';

  const resistanceTone: StatusTone =
    probeResistanceDisplay.startsWith('Unavailable')
      ? 'bad'
      : liveFresh && freshness.isFresh
        ? 'live'
        : 'warn';

  const radarTone: StatusTone = !health
    ? 'neutral'
    : health.radar_out
      ? 'warn'
      : freshness.isFresh
        ? 'good'
        : 'live';

  const flashTone: StatusTone = !health || health.flash_on === null
    ? 'neutral'
    : health.flash_on
      ? 'warn'
      : 'good';

  const heapTone: StatusTone =
    !health || health.free_heap_bytes === null
      ? 'neutral'
      : health.free_heap_bytes < 45000
        ? 'bad'
        : freshness.isFresh
          ? 'live'
          : 'warn';

  const uptimeTone: StatusTone =
    estimatedUptimeMs === null ? 'neutral' : freshness.isFresh ? 'live' : 'warn';

  const heartbeatTone: StatusTone = !health || health.heartbeat_at <= 0
    ? 'neutral'
    : freshness.isFresh
      ? 'good'
      : freshness.isDelayed
        ? 'warn'
        : 'bad';

  const overallTone: StatusTone =
    capabilities.healthStatus === 'ready'
      ? 'good'
      : capabilities.healthStatus === 'fault'
        ? 'bad'
        : 'warn';

  const statusItems: { label: string; value: string; tone: StatusTone }[] = useMemo(
    () => [
      { label: 'Wi-Fi', value: wifiDisplay, tone: wifiTone },
      {
        label: 'Website Communication & Heartbeat',
        value: `${capabilities.websiteLink.label} · ${capabilities.connectivityLabel}`,
        tone: linkHeartbeatTone,
      },
      { label: 'Wi-Fi RSSI', value: rssiDisplay, tone: rssiTone },
      {
        label: 'Communication Latency',
        value:
          capabilities.websiteLink.rttMs !== null
            ? `${capabilities.websiteLink.rttMs} ms`
            : '—',
        tone: rttTone,
      },
      { label: 'Camera', value: cameraSummary, tone: cameraTone },
      { label: 'Camera Profile', value: cameraProfileSummary, tone: cameraProfileTone },
      { label: 'Copper Corrosion Sensor', value: corrosionSummary, tone: corrosionTone },
      { label: 'Probe Resistance', value: probeResistanceDisplay, tone: resistanceTone },
      { label: 'Radar (RCWL-0516)', value: radarDisplay, tone: radarTone },
      { label: 'Flash LED (Reported)', value: flashDisplay, tone: flashTone },
      { label: 'Free Heap Memory', value: heapDisplay, tone: heapTone },
      {
        label: 'Uptime',
        value:
          estimatedUptimeMs !== null
            ? `${formatUptimeDuration(estimatedUptimeMs)}${
                health?.boot_id ? ` (Boot ${health.boot_id})` : ''
              }${!freshness.isFresh ? ' · Frozen (Stale)' : ''}`
            : 'Unavailable',
        tone: uptimeTone,
      },
      { label: 'Last Heartbeat', value: heartbeatAgeText, tone: heartbeatTone },
      {
        label: 'Overall System',
        value: `${capabilities.healthLabel} · controls_ready: ${
          health ? String(health.controls_ready) : 'false'
        } · ${
          handshake.confirmedSessionId === health?.session_id
            ? 'Browser handshake verified'
            : 'Browser handshake unverified'
        }`,
        tone: overallTone,
      },
    ],
    [
      wifiDisplay,
      wifiTone,
      capabilities.websiteLink.label,
      capabilities.websiteLink.rttMs,
      capabilities.connectivityLabel,
      capabilities.healthLabel,
      linkHeartbeatTone,
      rssiDisplay,
      rssiTone,
      rttTone,
      cameraSummary,
      cameraTone,
      cameraProfileSummary,
      cameraProfileTone,
      corrosionSummary,
      corrosionTone,
      probeResistanceDisplay,
      resistanceTone,
      radarDisplay,
      radarTone,
      flashDisplay,
      flashTone,
      heapDisplay,
      heapTone,
      estimatedUptimeMs,
      health?.boot_id,
      health?.controls_ready,
      health?.session_id,
      freshness.isFresh,
      uptimeTone,
      heartbeatAgeText,
      heartbeatTone,
      handshake.confirmedSessionId,
      overallTone,
    ]
  );

  useEffect(() => {
    const prev = prevValuesRef.current;
    const newlyChanged: string[] = [];
    for (const item of statusItems) {
      if (prev[item.label] !== undefined && prev[item.label] !== item.value) {
        newlyChanged.push(item.label);
      }
      prev[item.label] = item.value;
    }

    if (newlyChanged.length === 0) {
      return;
    }

    setChangedFields((curr) => {
      const next = { ...curr };
      for (const label of newlyChanged) {
        next[label] = true;
      }
      return next;
    });

    const timer = window.setTimeout(() => {
      setChangedFields((curr) => {
        const next = { ...curr };
        for (const label of newlyChanged) {
          delete next[label];
        }
        return next;
      });
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [statusItems]);

  return (
    <div className="space-y-6" data-testid="serial-monitor-view">
      {/* Section A: Live System Status */}
      <section
        aria-labelledby="serial-status-heading"
        data-testid="serial-live-status-section"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="serial-status-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Section A · Live System Status
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Color-coded live telemetry synchronized from /device_health and /live_status (flashes on change)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium border ${
                capabilities.connectivityStatus === 'online'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
                  : capabilities.connectivityStatus === 'delayed'
                    ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
                    : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70'
              }`}
            >
              {capabilities.firebaseConnected ? (
                <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{capabilities.connectivityLabel}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200">
              <span>{capabilities.healthLabel}</span>
            </span>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:gap-px bg-slate-200 dark:bg-slate-800">
          {statusItems.map((item, idx, arr) => {
            const isChanged = Boolean(changedFields[item.label]);
            return (
              <div
                key={item.label}
                className={`px-4 py-3 flex flex-col justify-between gap-1 transition-colors duration-300 ${
                  isChanged
                    ? 'bg-sky-50 dark:bg-sky-950/40'
                    : 'bg-white dark:bg-[#111827]'
                } ${
                  idx === arr.length - 1
                    ? 'sm:col-span-1 lg:col-span-2'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {item.label}
                  </dt>
                  {isChanged && (
                    <span className="text-[10px] font-mono font-semibold text-sky-600 dark:text-sky-400">
                      Updated
                    </span>
                  )}
                </div>
                <dd
                  className={`text-xs sm:text-sm font-mono tabular-nums font-medium break-words ${toneTextClass(
                    item.tone
                  )}`}
                >
                  {item.value}
                </dd>
              </div>
            );
          })}
        </dl>
      </section>

      {/* Section B: Serial Monitor Output */}
      <section
        aria-labelledby="serial-output-heading"
        data-testid="serial-output-section"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
              <h2
                id="serial-output-heading"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Section B · Serial Monitor Output
              </h2>
              <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {visibleLines.length} / 500 lines
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              115200 baud USB console mirror via Firebase /device_health/serial_tail snapshots (wall times labeled ~Approx)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Filter serial severity"
              className="inline-flex items-center gap-0.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
            >
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('warnings_errors')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filterMode === 'warnings_errors'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Warnings &amp; Errors
              </button>
            </div>

            <button
              type="button"
              onClick={() => onToggleAutoScroll(!autoScroll)}
              aria-pressed={autoScroll}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                autoScroll
                  ? 'border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Auto-scroll: {autoScroll ? 'On' : 'Off'}</span>
            </button>

            <button
              type="button"
              onClick={onTogglePause}
              data-testid="serial-pause-btn"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                serialBuffer.paused
                  ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {serialBuffer.paused ? (
                <>
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    Resume
                    {serialBuffer.bufferedSnapshots.length > 0
                      ? ` (${serialBuffer.bufferedSnapshots.length} buffered)`
                      : ''}
                  </span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClearLogs}
              data-testid="serial-clear-btn"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadTxt}
              disabled={serialBuffer.lines.length === 0}
              data-testid="serial-export-btn"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export .txt</span>
            </button>
          </div>
        </div>

        {/* Notices: Offline/Delayed preservation & sequence gap notice */}
        {(!capabilities.firebaseConnected || !freshness.isFresh) && (
          <div
            role="status"
            className="px-5 py-2 border-b border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2"
          >
            {capabilities.firebaseConnected ? (
              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {!capabilities.firebaseConnected
                ? 'Browser Firebase disconnected — preserving last received serial lines.'
                : freshness.isDelayed
                  ? 'Heartbeat delayed — preserving last known serial lines until fresh snapshot.'
                  : 'Device offline — preserving last known serial lines.'}
            </span>
          </div>
        )}

        {serialBuffer.hasGap && (
          <div
            role="status"
            data-testid="serial-gap-banner"
            className="px-5 py-2 border-b border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Some earlier serial lines were not retained ({serialBuffer.gapCount} skipped sequence{' '}
              {serialBuffer.gapCount === 1 ? 'number' : 'numbers'}).
            </span>
          </div>
        )}

        <div
          ref={logContainerRef}
          data-testid="serial-log-console"
          className="h-[400px] overflow-y-auto bg-slate-950 text-slate-100 font-mono text-xs leading-relaxed p-4 space-y-1"
        >
          {visibleLines.length > 0 ? (
            visibleLines.map((line) => {
              if (line.type === 'boot_separator') {
                return (
                  <div
                    key={line.id}
                    className="py-1.5 my-1 border-y border-slate-800 text-sky-400 text-[11px] text-center"
                  >
                    ─── {line.message} ───
                  </div>
                );
              }
              const approxText =
                line.approxWallMs !== null
                  ? ` ~Approx ${formatTimestamp(line.approxWallMs).time}`
                  : '';
              const isCameraLine = line.message.startsWith('[CAMERA]');
              const lineColor =
                line.severity === 'error'
                  ? 'text-rose-400'
                  : line.severity === 'warning'
                    ? 'text-amber-300'
                    : isCameraLine
                      ? 'text-sky-300'
                      : 'text-slate-200';

              return (
                <div key={line.id} className="flex items-start gap-2 break-all">
                  <span className="text-slate-500 shrink-0 select-none">
                    [{formatUptimeDuration(line.uptime_ms)} #{line.seq}
                    {approxText}]
                  </span>
                  <span className={lineColor}>{line.message}</span>
                </div>
              );
            })
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 px-4">
              <Terminal className="w-7 h-7 text-slate-600 mb-2" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-300">
                {serialBuffer.lastClearNotice
                  ? 'Local serial monitor view cleared — waiting for new /device_health/serial_tail lines'
                  : filterMode === 'warnings_errors'
                    ? 'No warning or error serial lines in buffer'
                    : 'Waiting for /device_health/serial_tail output from ESP32'}
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-md">
                {serialBuffer.lastClearNotice
                  ? 'Clear only affects your local browser buffer; RTDB data on Firebase is untouched.'
                  : 'Up to 500 deduplicated lines are retained automatically across tabs.'}
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
