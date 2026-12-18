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
  logs: EnclosureLog[];
  latestLog: EnclosureLog | null;
  liveStatus?: LiveStatusData | null;
  onLiveStatusUpdate?: (status: LiveStatusData | null) => void;
  onFirebaseError?: (message: string) => void;
  baselineOhms: number | null;
  calibrationStatus: CalibrationStatus;
  calibrationProgress: number;
  calibrationMessage?: string | null;
  calibrationNotice?: CalibrationNotice | null;
  canCalibrate?: boolean;
  calibrationDisableReason?: string | null;
  probeStartupFailed?: boolean;
  isHistoricalStale?: boolean;
  onStartCalibration: () => void;
  onCancelCalibration: () => void;
  connectionStatus: ConnectionStatus;
  isDark: boolean;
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
  logs,
  latestLog,
  liveStatus = null,
  onLiveStatusUpdate,
  onFirebaseError,
  baselineOhms,
  calibrationStatus,
  calibrationProgress,
  calibrationMessage = null,
  calibrationNotice = null,
  canCalibrate = true,
  calibrationDisableReason = null,
  probeStartupFailed = false,
  isHistoricalStale = false,
  onStartCalibration,
  onCancelCalibration,
  connectionStatus,
  isDark,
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
  const isCalibrationCollecting = calibrationStatus === 'collecting';
  const isCalibrationSaving = calibrationStatus === 'saving';
  const isCalibrationActive = isCalibrationCollecting || isCalibrationSaving;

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

  // Filter out invalid/open-circuit historical points so the chart never mixes errors with valid readings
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
      id="corrosion-section"
      aria-labelledby="corrosion-heading"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden flex flex-col"
    >
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="corrosion-heading"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Copper ER Corrosion Monitor
          </h2>
          <p
            data-testid="last-sensor-update"
            className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums"
          >
            {activeLiveStatus
              ? `Last Sensor Update: ${
                  liveUpdatedTime ? liveUpdatedTime.full : 'Awaiting timestamp'
                }${isHistoricalStale ? ' · Historical / Stale' : ''}${
                  connectionStatus === 'offline' ? ' · Heartbeat Stale (ESP32 Offline)' : ''
                }${activeLiveStatus.motion ? ' · Radar Motion Active' : ''}`
              : `Serpentine copper ER probe · Drift ((R − R₀) / R₀) × 100 · Last Update: ${
                  liveUpdatedTime ? liveUpdatedTime.full : 'Awaiting reading'
                }${isHistoricalStale && liveUpdatedTime ? ' · Historical / Stale' : ''}`}
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 shrink-0">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              className="w-3 h-0.5 inline-block"
              style={{ backgroundColor: driftStroke }}
              aria-hidden="true"
            />
            Drift (%)
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-3 h-0.5 bg-emerald-500 inline-block" aria-hidden="true" />
            Resistance (Ω)
          </span>
        </div>
      </div>

      {isProbeDisconnected && (
        <div
          role="alert"
          data-testid="probe-disconnected-badge"
          className="px-5 py-3 border-b border-rose-300 dark:border-rose-800 bg-rose-600 text-white flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
            <AlertOctagon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Probe Disconnected / Open Circuit</span>
          </div>
          <span className="text-xs font-mono text-rose-100 whitespace-nowrap">
            Check INA219 &amp; ER probe wiring
          </span>
        </div>
      )}

      <div className="flex-1 flex flex-col divide-y divide-slate-200 dark:divide-slate-800">
        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="p-5 flex flex-col justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Current Probe Resistance
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onStartCalibration}
                    disabled={!canCalibrate || isProbeDisconnected || isCalibrationActive}
                    title={calibrationDisableReason ?? undefined}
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
                        ? 'Saving Baseline...'
                        : isCalibrationCollecting
                          ? `Calibrating (${calibrationProgress}/${BASELINE_SAMPLE_TARGET})`
                          : 'Calibrate Baseline (5-Sample Avg)'}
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
              <div className="mt-2 flex items-baseline gap-1.5">
                <span
                  data-testid="kpi-resistance"
                  className="text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100"
                >
                  {!isProbeDisconnected && resistance !== null ? resistance.toFixed(3) : 'Unavailable'}
                </span>
                {!isProbeDisconnected && resistance !== null && (
                  <span className="text-sm font-mono text-slate-500 dark:text-slate-400">Ω</span>
                )}
              </div>
            </div>
            {isCalibrationActive ? (
              <div
                role="status"
                aria-live="polite"
                data-testid="calibrating-status"
                className="space-y-1"
              >
                <p className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums font-medium text-sky-600 dark:text-sky-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                  <span>
                    {isCalibrationSaving
                      ? `Saving ${calibrationProgress}/${BASELINE_SAMPLE_TARGET} readings to Firebase...`
                      : `Calibrating Baseline: ${calibrationProgress}/${BASELINE_SAMPLE_TARGET} readings`}
                  </span>
                </p>
                {calibrationMessage && (
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {calibrationMessage}
                  </p>
                )}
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
                    ? `Original Baseline R₀: ${activeBaseline.toFixed(4)} Ω${
                        deltaOhms !== null
                          ? ` · ΔR: ${(deltaOhms >= 0 ? '+' : '') + deltaOhms.toFixed(3)} Ω`
                          : ''
                      }`
                    : 'Original Baseline R₀: Not calibrated — confirm uncorroded probe before calibrating'}
                </p>
                {probeStartupFailed && (
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Startup corrosion sensor check did not pass — live Probe Sweep or 5 fresh valid current-session readings required.
                    </span>
                  </p>
                )}
                {calibrationNotice && (
                  <p
                    role={calibrationNotice.type === 'success' ? 'status' : 'alert'}
                    data-testid="calibration-inline-notice"
                    className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                      calibrationNotice.type === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {calibrationNotice.type === 'success' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{calibrationNotice.message}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Cumulative Corrosion Drift
              </span>
              {isProbeDisconnected ? (
                <span
                  data-testid="corrosion-alert-badge"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70"
                >
                  <AlertOctagon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open Circuit</span>
                </span>
              ) : activeBaseline === null ? (
                <span
                  data-testid="corrosion-alert-badge"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70"
                >
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Uncalibrated</span>
                </span>
              ) : (
                status && (
                  <span
                    data-testid="corrosion-alert-badge"
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${statusBadgeClasses}`}
                  >
                    {status.level === 'critical' && (
                      <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {status.level === 'warning' && (
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {status.level === 'normal' && (
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{status.label}</span>
                  </span>
                )
              )}
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span
                data-testid="kpi-drift"
                className="text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100"
              >
                {driftPct !== null ? driftPct.toFixed(2) : '—'}
              </span>
              <span className="text-sm font-mono text-slate-500 dark:text-slate-400">%</span>
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {isProbeDisconnected
                ? 'Probe disconnected — measurements suspended until circuit closes'
                : activeBaseline === null
                  ? driftPct !== null
                    ? 'Live /live_status drift · calibrate Baseline R₀ to establish reference'
                    : 'Baseline R₀ is required before corrosion drift can be computed'
                  : status
                    ? status.description
                    : 'Critical threshold triggers above 5.00% drift'}
            </p>
          </div>
        </div>

        <div className="flex-1 min-h-[290px] p-4 bg-slate-50/50 dark:bg-[#0B0F17]/30">
          {chartData.length > 0 ? (
            <div className="w-full h-[270px]" data-testid="corrosion-chart-container">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={chartData}
                  margin={{ top: 12, right: 12, left: -8, bottom: 4 }}
                >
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
                      value: '2% Early-Moderate',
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
                          <div className="mt-1 pt-1 border-t border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                            {point.trigger === 'manual'
                              ? 'Trigger: Manual Capture'
                              : point.trigger === 'probe_sweep'
                                ? 'Trigger: Probe Sweep'
                                : point.trigger === 'motion'
                                  ? 'Trigger: Motion Detected'
                                  : 'Trigger: Scheduled Check'}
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
                    strokeWidth={2.2}
                    dot={{ r: 2.5, strokeWidth: 0, fill: driftStroke }}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="resistance"
                    type="monotone"
                    dataKey="resistance_ohms"
                    name="Probe Resistance (Ω)"
                    stroke="#10B981"
                    strokeWidth={1.8}
                    strokeDasharray="4 3"
                    dot={false}
                    activeDot={{ r: 4 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[270px] flex flex-col items-center justify-center text-center p-6">
              <Activity className="w-7 h-7 text-slate-400 dark:text-slate-500 mb-2" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No valid corrosion telemetry plotted
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Valid positive resistance and drift curves will render as sensor readings arrive.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
});
