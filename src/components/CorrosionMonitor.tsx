import { memo, useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import {
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  Activity,
  Crosshair,
  AlertOctagon,
  Loader2,
  X,
  CheckCircle2,
} from 'lucide-react';
import { database, isFirebaseConfigured, ref, onValue } from '../firebase.js';
import {
  BASELINE_SAMPLE_TARGET,
  type CalibrationStatus,
  type ConnectionStatus,
  type EnclosureLog,
  type LiveStatusData,
  type CaptureTrigger,
  calculateCorrosionDriftPct,
  formatTimestamp,
  getCorrosionStatus,
  getLogTrigger,
  getValidHistoricalLogs,
  normalizeUnixTimestampMs,
  parseLiveStatus,
} from '../utils/telemetry';

export interface CalibrationNotice {
  type: 'success' | 'error';
  message: string;
  baselineOhms?: number;
}

interface CorrosionMonitorProps {
  latestLog: EnclosureLog | null;
  liveStatus?: LiveStatusData | null;
  onLiveStatusUpdate?: (status: LiveStatusData | null) => void;
  onFirebaseError?: (message: string) => void;
  baselineOhms: number | null;
}

interface ChartPoint {
  timeLabel: string;
  fullTime: string;
  resistance_ohms: number;
  corrosion_drift_pct: number;
  motion: boolean;
  trigger: CaptureTrigger;
}

export const CorrosionMonitor = memo(function CorrosionMonitor({
  latestLog,
  liveStatus = null,
  onLiveStatusUpdate,
  onFirebaseError,
  baselineOhms,
}: CorrosionMonitorProps) {
  const [directLiveStatus, setDirectLiveStatus] = useState<LiveStatusData | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !database) {
      return;
    }

    const liveStatusRef = ref(database, 'live_status');
    const unsubscribe = onValue(
      liveStatusRef,
      (snapshot) => {
        const parsedLive = parseLiveStatus(snapshot.val());
        setDirectLiveStatus(parsedLive);
        onLiveStatusUpdate?.(parsedLive);
      },
      (error) => {
        onFirebaseError?.(error.message || 'Unable to read /live_status from Firebase RTDB.');
      }
    );

    return () => {
      unsubscribe();
    };
  }, [onLiveStatusUpdate, onFirebaseError]);

  const activeLiveStatus = directLiveStatus ?? liveStatus;
  const isProbeDisconnected = activeLiveStatus !== null && !activeLiveStatus.probe_connected;

  // Never treat 0 or disconnected resistance as a valid measurement
  const resistance = activeLiveStatus
    ? activeLiveStatus.resistance_ohms
    : latestLog && latestLog.resistance_ohms > 0
      ? latestLog.resistance_ohms
      : null;

  // Single canonical baseline: prefer /device_config/baseline_ohms when calibrated, else /live_status.baseline_ohms
  const activeBaseline = baselineOhms ?? activeLiveStatus?.baseline_ohms ?? null;

  // Use firmware-provided corrosion_drift_pct directly; only compute ((R - R0) / R0) * 100 if firmware left drift null
  let driftPct: number | null = null;
  if (!isProbeDisconnected) {
    if (activeLiveStatus) {
      if (activeLiveStatus.corrosion_drift_pct !== null) {
        driftPct = Math.max(0, activeLiveStatus.corrosion_drift_pct);
      } else if (resistance !== null && activeBaseline !== null && activeBaseline > 0) {
        driftPct = calculateCorrosionDriftPct(resistance, activeBaseline, 0);
      }
    } else if (latestLog && latestLog.resistance_ohms > 0) {
      driftPct = Math.max(0, latestLog.corrosion_drift_pct);
    }
  }

  const status = driftPct !== null ? getCorrosionStatus(driftPct) : null;
  const deltaOhms =
    !isProbeDisconnected && resistance !== null && activeBaseline !== null
      ? resistance - activeBaseline
      : null;
  const liveUpdatedTime =
    activeLiveStatus && activeLiveStatus.timestamp > 0
      ? formatTimestamp(activeLiveStatus.timestamp)
      : latestLog && latestLog.timestamp > 0
        ? formatTimestamp(latestLog.timestamp)
        : null;

  const statusBadgeClasses =
    status?.level === 'critical'
      ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70'
      : status?.level === 'warning'
        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70';

  const collapsedValueColor = isProbeDisconnected
    ? 'text-rose-600 dark:text-rose-400'
    : activeBaseline === null
      ? 'text-sky-600 dark:text-sky-400'
      : status?.level === 'critical'
        ? 'text-rose-600 dark:text-rose-400'
        : status?.level === 'warning'
          ? 'text-amber-600 dark:text-amber-400'
          : status?.level === 'normal'
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-slate-400 dark:text-slate-500';

  const collapsedResistanceColor = isProbeDisconnected
    ? 'text-rose-600 dark:text-rose-400'
    : resistance !== null
      ? status?.level === 'critical'
        ? 'text-rose-600 dark:text-rose-400'
        : status?.level === 'warning'
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-emerald-600 dark:text-emerald-400'
      : 'text-slate-400 dark:text-slate-500';

  return (
    <section
      id="corrosion-section"
      aria-labelledby="corrosion-heading"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
    >
      {/* Header with Status Badge */}
      <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h2
              id="corrosion-heading"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              Copper ER Corrosion Monitor
            </h2>
            <p
              data-testid="last-sensor-update"
              className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate"
            >
              {liveUpdatedTime ? `Updated: ${liveUpdatedTime.full}` : 'Awaiting sensor reading'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isProbeDisconnected ? (
            <span
              data-testid="corrosion-alert-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70"
            >
              <AlertOctagon className="w-3 h-3" aria-hidden="true" />
              <span>Open Circuit</span>
            </span>
          ) : activeBaseline === null ? (
            <span
              data-testid="corrosion-alert-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70"
            >
              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              <span>Uncalibrated</span>
            </span>
          ) : (
            status && (
              <span
                data-testid="corrosion-alert-badge"
                title={status.description}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${statusBadgeClasses}`}
              >
                {status.level === 'critical' && (
                  <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                )}
                {status.level === 'warning' && (
                  <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                )}
                {status.level === 'normal' && (
                  <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                )}
                <span>{status.label}</span>
              </span>
            )
          )}
        </div>
      </div>

      <div
        data-testid="corrosion-collapsed-summary"
        className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800"
      >
          <div className="px-5 py-[19px] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                Probe Resistance
              </span>
              <span className="block text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                {activeBaseline !== null ? `R₀ ${activeBaseline.toFixed(4)} Ω` : 'R₀ uncalibrated'}
              </span>
            </div>
            <div className="flex items-baseline gap-1 shrink-0">
              <span
                data-testid="kpi-resistance"
                className={`text-lg font-mono font-bold tabular-nums ${collapsedResistanceColor}`}
              >
                {!isProbeDisconnected && resistance !== null ? resistance.toFixed(3) : 'Unavailable'}
              </span>
              {!isProbeDisconnected && resistance !== null && (
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">Ω</span>
              )}
            </div>
          </div>

          <div className="px-5 py-[19px] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                Corrosion Drift
              </span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isProbeDisconnected
                  ? 'Measurements paused'
                  : deltaOhms !== null
                    ? `Δ ${(deltaOhms >= 0 ? '+' : '') + deltaOhms.toFixed(3)} Ω`
                    : 'Threshold 5.00%'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-baseline gap-0.5">
                <span
                  data-testid="kpi-drift"
                  className={`text-lg font-mono font-bold tabular-nums ${collapsedValueColor}`}
                >
                  {driftPct !== null ? driftPct.toFixed(2) : '—'}
                </span>
                {driftPct !== null && (
                  <span className={`text-xs font-mono font-semibold ${collapsedValueColor}`}>%</span>
                )}
              </div>
              {status && !isProbeDisconnected && activeBaseline !== null && (
                <span className={`text-xs font-medium ${collapsedValueColor}`}>
                  {status.level === 'critical'
                    ? 'Critical'
                    : status.level === 'warning'
                      ? 'Warning'
                      : 'Normal'}
                </span>
              )}
            </div>
          </div>
        </div>
    </section>
  );
});

interface CorrosionExpandedPanelProps {
  logs: EnclosureLog[];
  latestLog: EnclosureLog | null;
  liveStatus: LiveStatusData | null;
  baselineOhms: number | null;
  calibrationStatus: CalibrationStatus;
  calibrationProgress: number;
  calibrationMessage?: string | null;
  calibrationNotice?: CalibrationNotice | null;
  canCalibrate?: boolean;
  calibrationDisableReason?: string | null;
  probeStartupFailed?: boolean;
  onStartCalibration: () => void;
  onCancelCalibration: () => void;
  isDark: boolean;
}

export const CorrosionExpandedPanel = memo(function CorrosionExpandedPanel({
  logs,
  latestLog,
  liveStatus,
  baselineOhms,
  calibrationStatus,
  calibrationProgress,
  calibrationMessage = null,
  calibrationNotice = null,
  canCalibrate = true,
  calibrationDisableReason = null,
  probeStartupFailed = false,
  onStartCalibration,
  onCancelCalibration,
  isDark,
}: CorrosionExpandedPanelProps) {
  const isProbeDisconnected = liveStatus !== null && !liveStatus.probe_connected;
  const isCalibrationCollecting = calibrationStatus === 'collecting';
  const isCalibrationSaving = calibrationStatus === 'saving';
  const isCalibrationActive = isCalibrationCollecting || isCalibrationSaving;

  const resistance = liveStatus
    ? liveStatus.resistance_ohms
    : latestLog && latestLog.resistance_ohms > 0
      ? latestLog.resistance_ohms
      : null;

  const activeBaseline = baselineOhms ?? liveStatus?.baseline_ohms ?? null;

  let driftPct: number | null = null;
  if (!isProbeDisconnected) {
    if (liveStatus) {
      if (liveStatus.corrosion_drift_pct !== null) {
        driftPct = Math.max(0, liveStatus.corrosion_drift_pct);
      } else if (resistance !== null && activeBaseline !== null && activeBaseline > 0) {
        driftPct = calculateCorrosionDriftPct(resistance, activeBaseline, 0);
      }
    } else if (latestLog && latestLog.resistance_ohms > 0) {
      driftPct = Math.max(0, latestLog.corrosion_drift_pct);
    }
  }

  const status = driftPct !== null ? getCorrosionStatus(driftPct) : null;
  const deltaOhms =
    !isProbeDisconnected && resistance !== null && activeBaseline !== null
      ? resistance - activeBaseline
      : null;

  const chartData: ChartPoint[] = useMemo(() => {
    return getValidHistoricalLogs(logs)
      .sort((a, b) => normalizeUnixTimestampMs(a.timestamp) - normalizeUnixTimestampMs(b.timestamp))
      .map((entry) => {
        const formatted = formatTimestamp(entry.timestamp);
        return {
          timeLabel: formatted.shortTime,
          fullTime: formatted.full,
          resistance_ohms: entry.resistance_ohms,
          corrosion_drift_pct: Math.max(0, entry.corrosion_drift_pct),
          motion: entry.motion,
          trigger: getLogTrigger(entry),
        };
      });
  }, [logs]);

  const gridStroke = isDark ? '#1E293B' : '#E2E8F0';
  const tickColor = isDark ? '#94A3B8' : '#64748B';
  const driftStroke =
    status?.level === 'critical'
      ? '#EF4444'
      : status?.level === 'warning'
        ? '#F59E0B'
        : '#0EA5E9';

  const statusBadgeClasses =
    status?.level === 'critical'
      ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70'
      : status?.level === 'warning'
        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70';

  return (
    <section
      aria-label="Copper ER Corrosion Trend and Calibration"
      data-testid="corrosion-expanded-panel"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Copper ER Corrosion Trend &amp; Baseline Calibration
          </h3>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              className="w-2.5 h-0.5 inline-block"
              style={{ backgroundColor: driftStroke }}
              aria-hidden="true"
            />
            Drift
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-0.5 bg-emerald-500 inline-block" aria-hidden="true" />
            Resistance
          </span>
        </div>
      </div>

      {isProbeDisconnected && (
        <div
          role="alert"
          data-testid="probe-disconnected-badge"
          className="px-5 py-2.5 border-b border-rose-300 dark:border-rose-800 bg-rose-600 text-white flex items-center justify-between gap-3 text-xs font-semibold"
        >
          <div className="flex items-center gap-2">
            <AlertOctagon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Probe Disconnected / Open Circuit</span>
          </div>
          <span className="font-mono text-rose-100 whitespace-nowrap">Check INA219 &amp; probe</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="lg:col-span-4 px-5 py-4 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Probe Resistance &amp; Baseline R₀
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onStartCalibration}
                  disabled={!canCalibrate || isProbeDisconnected || isCalibrationActive}
                  title={calibrationDisableReason ?? '5-sample uncorroded baseline average'}
                  data-testid="calibrate-baseline-btn"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isCalibrationActive ? (
                    <Loader2 className="w-3.5 h-3.5 text-sky-500 animate-spin" aria-hidden="true" />
                  ) : (
                    <Crosshair className="w-3.5 h-3.5 text-sky-500" aria-hidden="true" />
                  )}
                  <span>
                    {isCalibrationSaving
                      ? 'Saving...'
                      : isCalibrationCollecting
                        ? `${calibrationProgress}/${BASELINE_SAMPLE_TARGET}`
                        : 'Calibrate Baseline'}
                  </span>
                </button>
                {isCalibrationCollecting && (
                  <button
                    type="button"
                    onClick={onCancelCalibration}
                    data-testid="cancel-calibration-btn"
                    aria-label="Cancel baseline calibration"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-200 dark:border-rose-800/70 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 text-xs font-medium text-rose-700 dark:text-rose-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                    <span>Cancel</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {!isProbeDisconnected && resistance !== null ? resistance.toFixed(3) : 'Unavailable'}
              </span>
              {!isProbeDisconnected && resistance !== null && (
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">Ω</span>
              )}
            </div>

            {isCalibrationActive ? (
              <div
                role="status"
                aria-live="polite"
                data-testid="calibrating-status"
                className="text-xs font-mono tabular-nums text-sky-600 dark:text-sky-400"
              >
                {calibrationMessage ??
                  `Calibrating: ${calibrationProgress}/${BASELINE_SAMPLE_TARGET}`}
              </div>
            ) : (
              <div className="space-y-1">
                <p
                  data-testid="baseline-readout"
                  className={`text-xs font-mono tabular-nums ${
                    activeBaseline === null
                      ? 'text-amber-600 dark:text-amber-400 font-medium'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {activeBaseline !== null
                    ? `R₀: ${activeBaseline.toFixed(4)} Ω${
                        deltaOhms !== null
                          ? ` · Δ ${(deltaOhms >= 0 ? '+' : '') + deltaOhms.toFixed(3)} Ω`
                          : ''
                      }`
                    : 'R₀: Not calibrated'}
                </p>
                {probeStartupFailed && (
                  <p className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>Startup check failed — run Probe Sweep</span>
                  </p>
                )}
                {calibrationNotice && (
                  <p
                    role={calibrationNotice.type === 'success' ? 'status' : 'alert'}
                    data-testid="calibration-inline-notice"
                    className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                      calibrationNotice.type === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {calibrationNotice.type === 'success' ? (
                      <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>{calibrationNotice.message}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Cumulative Corrosion Drift
              </span>
              {!isProbeDisconnected && activeBaseline !== null && status && (
                <span
                  title={status.description}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${statusBadgeClasses}`}
                >
                  {status.level === 'critical' && (
                    <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                  )}
                  {status.level === 'warning' && (
                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                  )}
                  {status.level === 'normal' && (
                    <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{status.label}</span>
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {driftPct !== null ? driftPct.toFixed(2) : '—'}
              </span>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">%</span>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isProbeDisconnected
                ? 'Measurements paused'
                : activeBaseline === null
                  ? 'Calibrate R₀ to compute drift'
                  : status
                    ? status.description
                    : 'Threshold: 5.00% critical'}
            </p>
          </div>
        </div>

        <div className="lg:col-span-8 p-4 bg-slate-50/50 dark:bg-[#0B0F17]/30">
          {chartData.length > 0 ? (
            <div className="w-full h-[215px]" data-testid="corrosion-chart-container">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="timeLabel"
                    stroke={tickColor}
                    tick={{ fill: tickColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickLine={false}
                    axisLine={{ stroke: gridStroke }}
                    minTickGap={24}
                  />
                  <YAxis
                    yAxisId="drift"
                    stroke={tickColor}
                    tick={{ fill: tickColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickLine={false}
                    axisLine={false}
                    unit="%"
                    domain={[0, (max: number) => Math.max(6, Math.ceil(max + 1))]}
                  />
                  <YAxis
                    yAxisId="resistance"
                    orientation="right"
                    stroke={tickColor}
                    tick={{ fill: tickColor, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickLine={false}
                    axisLine={false}
                    domain={[
                      (min: number) => Math.max(0, Number((min - 0.02).toFixed(2))),
                      (max: number) => Number((max + 0.02).toFixed(2)),
                    ]}
                    tickFormatter={(val: number) => `${val.toFixed(2)}Ω`}
                  />
                  <ReferenceLine
                    yAxisId="drift"
                    y={2}
                    stroke="#F59E0B"
                    strokeDasharray="4 4"
                    label={{
                      value: '2% Early-Mod',
                      position: 'insideTopLeft',
                      fill: '#F59E0B',
                      fontSize: 10,
                      fontFamily: 'JetBrains Mono',
                    }}
                  />
                  <ReferenceLine
                    yAxisId="drift"
                    y={5}
                    stroke="#EF4444"
                    strokeDasharray="4 4"
                    label={{
                      value: '5% Critical',
                      position: 'insideTopLeft',
                      fill: '#EF4444',
                      fontSize: 10,
                      fontFamily: 'JetBrains Mono',
                    }}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) {
                        return null;
                      }
                      const point = payload[0].payload as ChartPoint;
                      return (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 shadow-sm text-xs">
                          <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mb-1">
                            {point.fullTime}
                          </div>
                          <div className="flex items-center justify-between gap-4 font-mono tabular-nums text-sky-600 dark:text-sky-400">
                            <span>Corrosion Drift:</span>
                            <span>{point.corrosion_drift_pct.toFixed(2)}%</span>
                          </div>
                          <div className="flex items-center justify-between gap-4 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                            <span>Probe Resistance:</span>
                            <span>{point.resistance_ohms.toFixed(3)} Ω</span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Line
                    yAxisId="drift"
                    type="monotone"
                    dataKey="corrosion_drift_pct"
                    name="Corrosion Drift (%)"
                    stroke={driftStroke}
                    strokeWidth={2}
                    dot={{ r: 2, strokeWidth: 0, fill: driftStroke }}
                    activeDot={{ r: 4.5 }}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="resistance"
                    type="monotone"
                    dataKey="resistance_ohms"
                    name="Probe Resistance (Ω)"
                    stroke="#10B981"
                    strokeWidth={1.7}
                    strokeDasharray="4 3"
                    dot={false}
                    activeDot={{ r: 4 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[215px] flex flex-col items-center justify-center text-center p-4">
              <Activity className="w-6 h-6 text-slate-400 dark:text-slate-500 mb-2" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No corrosion telemetry plotted yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Resistance and drift curves will appear as valid readings arrive.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
});
