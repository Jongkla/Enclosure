import { memo } from 'react';
import {
  Camera,
  Cpu,
  Activity,
  Radio,
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  Loader2,
  Wifi,
  WifiOff,
  Clock,
  CheckCircle2,
  XCircle,
  ImageOff,
} from 'lucide-react';
import {
  type CameraDecodeStatus,
  type DecodedDiagnosticImage,
  type DeviceHealthData,
  type DiagnosticProgressInfo,
  type HardwareCapabilities,
  type HeartbeatFreshness,
  formatBytes,
  formatEpochMs,
} from '../utils/diagnostics';

interface SystemDiagnosticsCardProps {
  isFirebaseConfigured: boolean;
  health: DeviceHealthData | null;
  decodedImage: DecodedDiagnosticImage | null;
  cameraDecodeStatus: CameraDecodeStatus;
  cameraDecodeError: string | null;
  freshness: HeartbeatFreshness;
  progress: DiagnosticProgressInfo;
  capabilities: HardwareCapabilities;
  healthError: string | null;
  captureError: string | null;
}

export const SystemDiagnosticsCard = memo(function SystemDiagnosticsCard({
  isFirebaseConfigured,
  health,
  decodedImage,
  cameraDecodeStatus,
  cameraDecodeError,
  freshness,
  progress,
  capabilities,
  healthError,
  captureError,
}: SystemDiagnosticsCardProps) {
  if (!isFirebaseConfigured) {
    return null;
  }

  const { connectivityStatus, connectivityLabel, healthStatus, healthLabel } = capabilities;

  const connectivityBadge = (() => {
    if (connectivityStatus === 'online') {
      return {
        classes:
          'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
        icon: <Wifi className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
        label: connectivityLabel,
      };
    }
    if (connectivityStatus === 'unknown') {
      return {
        classes:
          'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
        icon: <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
        label: connectivityLabel,
      };
    }
    return {
      classes:
        'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
      icon: <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      label: connectivityLabel,
    };
  })();

  const healthBadge = (() => {
    switch (healthStatus) {
      case 'ready':
        return {
          classes:
            'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
          icon: <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
          label: healthLabel,
        };
      case 'degraded':
        return {
          classes:
            'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
          icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
          label: healthLabel,
        };
      case 'fault':
        return {
          classes:
            'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
          icon: <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
          label: healthLabel,
        };
      case 'checking':
      case 'waiting_verification':
        return {
          classes:
            'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70',
          icon: <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />,
          label: healthLabel,
        };
      default:
        return {
          classes:
            'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
          icon: <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
          label: healthLabel,
        };
    }
  })();

  const isCheckingPhase =
    freshness.isFresh && (healthStatus === 'checking' || healthStatus === 'waiting_verification');

  const elapsedSec = Math.floor(progress.elapsedMs / 1000);
  const durationSec = Math.round(progress.durationMs / 1000);
  const remainingSec = Math.ceil(progress.remainingMs / 1000);

  const cameraUploadFailedOrUnverified = Boolean(
    health && (health.camera_upload === 'fail' || health.camera_upload === 'unverified')
  );

  const cameraBadge = (() => {
    if (!health) return { text: 'Pending', tone: 'pending' as const };
    if (health.camera_local === 'pass' && cameraUploadFailedOrUnverified) {
      return {
        text: health.camera_upload === 'fail' ? 'Upload Failed' : 'Upload Unverified',
        tone: 'warn' as const,
      };
    }
    if (health.camera_local === 'fail' || health.camera === 'fail' || cameraDecodeStatus === 'failed') {
      return { text: 'Failed', tone: 'fail' as const };
    }
    if (
      health.camera === 'pass' &&
      health.camera_local === 'pass' &&
      health.camera_upload === 'pass' &&
      cameraDecodeStatus === 'verified'
    ) {
      return { text: 'Passed', tone: 'pass' as const };
    }
    if (cameraDecodeStatus === 'decoding') {
      return { text: 'Decoding JPEG...', tone: 'pending' as const };
    }
    return { text: 'Pending', tone: 'pending' as const };
  })();

  const inaBadge = (() => {
    if (!health) return { text: 'Pending', tone: 'pending' as const };
    if (health.ina219 === 'pass') return { text: 'Passed', tone: 'pass' as const };
    if (health.ina219 === 'fail') return { text: 'Failed', tone: 'fail' as const };
    return { text: 'Pending', tone: 'pending' as const };
  })();

  const probeBadge = (() => {
    if (!health) return { text: 'Pending', tone: 'pending' as const };
    if (health.probe === 'pass') return { text: 'Passed', tone: 'pass' as const };
    if (health.probe === 'fail') return { text: 'Failed', tone: 'fail' as const };
    return { text: 'Pending', tone: 'pending' as const };
  })();

  const radarBadge = (() => {
    if (!health) return { text: 'Pending', tone: 'pending' as const };
    if (health.radar === 'pass') return { text: 'Passed', tone: 'pass' as const };
    if (health.radar === 'unverified') return { text: 'Unverified', tone: 'warn' as const };
    return { text: 'Pending', tone: 'pending' as const };
  })();

  const renderCheckPill = (
    text: string,
    tone: 'pending' | 'pass' | 'fail' | 'warn'
  ) => {
    const classes =
      tone === 'pass'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
        : tone === 'fail'
          ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70'
          : tone === 'warn'
            ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
            : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${classes}`}
      >
        {tone === 'pass' ? (
          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        ) : tone === 'fail' ? (
          <XCircle className="w-3 h-3" aria-hidden="true" />
        ) : tone === 'warn' ? (
          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
        ) : (
          <Clock className="w-3 h-3" aria-hidden="true" />
        )}
        <span>{text}</span>
      </span>
    );
  };

  return (
    <section
      id="diagnostics-section"
      aria-labelledby="diagnostics-heading"
      data-testid="system-diagnostics-card"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
    >
      {/* Header with Two Independent Indicators */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="diagnostics-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              System Diagnostics
            </h2>
            {health && (
              <span
                data-testid="diagnostics-session-id"
                className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300"
              >
                Session {health.session_id}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            Last Heartbeat:{' '}
            {health && health.heartbeat_at > 0
              ? `${formatEpochMs(health.heartbeat_at)}${
                  freshness.ageMs !== null && freshness.isFresh
                    ? ` (${Math.floor(freshness.ageMs / 1000)}s ago)`
                    : freshness.isFutureInvalid
                      ? ' (Invalid future timestamp)'
                      : ' (Stale)'
                }`
              : 'Awaiting /device_health heartbeat'}
            {health ? ` · NTP Clock: ${health.clock_synced ? 'Synced' : 'Unsynced'}` : ''}
            {health ? ` · Controls Ready: ${health.controls_ready ? 'Yes' : 'No'}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            role="status"
            aria-live="polite"
            data-testid="diagnostics-connectivity-badge"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${connectivityBadge.classes}`}
          >
            {connectivityBadge.icon}
            <span>{connectivityBadge.label}</span>
          </span>

          <span
            role="status"
            aria-live="polite"
            data-testid="diagnostics-status-badge"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${healthBadge.classes}`}
          >
            {healthBadge.icon}
            <span>{healthBadge.label}</span>
          </span>
        </div>
      </div>

      {/* Connectivity / Permission / Controls-Reset / Degraded Notices */}
      {(healthError || captureError) && (
        <div
          role="alert"
          data-testid="diagnostics-permission-error"
          className="px-5 py-2.5 border-b border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-300 flex items-start gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            {healthError && <p>/device_health error: {healthError}</p>}
            {captureError && <p>/device_diagnostic_capture error: {captureError}</p>}
          </div>
        </div>
      )}

      {!capabilities.firebaseConnected ? (
        <div
          role="alert"
          data-testid="diagnostics-connectivity-banner"
          className="px-5 py-2.5 border-b border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-xs font-medium text-rose-800 dark:text-rose-300 flex items-center gap-2"
        >
          <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Browser Firebase disconnected — current device status is unknown (not proof of a hardware
            failure). Hardware controls disabled.
          </span>
        </div>
      ) : !freshness.isFresh ? (
        <div
          role="alert"
          data-testid="diagnostics-connectivity-banner"
          className="px-5 py-2.5 border-b border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-xs font-medium text-rose-800 dark:text-rose-300 flex items-center gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            {freshness.reason ?? 'Device offline / waiting for fresh heartbeat'} — showing last known
            diagnostic results while hardware commands remain disabled.
          </span>
        </div>
      ) : capabilities.diagnosticsComplete && !capabilities.controlsReady ? (
        <div
          role="status"
          data-testid="diagnostics-controls-reset-banner"
          className="px-5 py-2.5 border-b border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-xs font-medium text-amber-800 dark:text-amber-300 flex items-center gap-2"
        >
          <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Diagnostics finished, waiting for ESP32 to clear obsolete commands (controls_ready:
            false). Controls remain disabled while health reports continue updating.
          </span>
        </div>
      ) : null}

      {capabilities.warnings.length > 0 && capabilities.diagnosticsComplete && (
        <div
          role="status"
          data-testid="diagnostics-warnings-banner"
          className={`px-5 py-2.5 border-b text-xs flex items-start gap-2 ${
            capabilities.isSystemFault
              ? 'border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
              : 'border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
          }`}
        >
          {capabilities.isSystemFault ? (
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <div className="space-y-0.5">
            {capabilities.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        </div>
      )}

      {/* Progress & Firmware Message */}
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0B0F17]/40 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span
            data-testid="diagnostics-progress-text"
            className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-200"
          >
            {!health
              ? 'No diagnostic session active — waiting for ESP32 boot or reconnect'
              : !freshness.isFresh &&
                  (healthStatus === 'checking' || healthStatus === 'waiting_verification')
                ? `Last session interrupted while checking (${progress.percent}% · ${elapsedSec}s elapsed) — awaiting fresh heartbeat`
                : healthStatus === 'waiting_verification'
                  ? `Waiting for verification (${progress.percent}% · ${elapsedSec}s elapsed)`
                  : progress.overtime
                    ? `Still in progress (${elapsedSec}s / ${durationSec}s target) — waiting for firmware completion`
                    : isCheckingPhase
                      ? `Checking hardware (${progress.percent}% · ${remainingSec}s remaining)`
                      : `Completed in ${elapsedSec}s (${durationSec}s window) — automatic diagnostics run on Wi-Fi reconnect or recovery`}
          </span>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {health ? `${elapsedSec}s / ${durationSec}s` : '0s / 30s'}
          </span>
        </div>

        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div
            data-testid="diagnostics-progress-bar"
            className={`h-full transition-all duration-300 ${
              healthStatus === 'ready'
                ? 'bg-emerald-500'
                : healthStatus === 'degraded'
                  ? 'bg-amber-500'
                  : healthStatus === 'fault'
                    ? 'bg-rose-500'
                    : 'bg-sky-500'
            }`}
            style={{ width: `${health ? progress.percent : 0}%` }}
          />
        </div>

        {health?.message && (
          <p
            data-testid="diagnostics-firmware-message"
            className="text-xs text-slate-600 dark:text-slate-300"
          >
            Firmware status: <span className="font-medium">{health.message}</span>
          </p>
        )}
      </div>

      {/* Four Hardware Checks Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        {/* 1. ESP32-CAM */}
        <div className="p-4 flex flex-col justify-between gap-3" data-testid="diag-check-camera">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Camera className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
              <span>ESP32-CAM</span>
            </div>
            {renderCheckPill(cameraBadge.text, cameraBadge.tone)}
          </div>

          <div className="flex items-center gap-3">
            <div className="w-20 h-15 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#0B0F17] overflow-hidden shrink-0 flex items-center justify-center">
              {decodedImage ? (
                <img
                  src={decodedImage.dataUrl}
                  alt={`Diagnostic test capture (${decodedImage.naturalWidth}×${decodedImage.naturalHeight})`}
                  data-testid="diagnostic-thumbnail"
                  className="w-full h-full object-cover"
                />
              ) : (
                <ImageOff className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 text-xs space-y-1">
              {decodedImage ? (
                <>
                  <p className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                    {decodedImage.naturalWidth} × {decodedImage.naturalHeight} px
                  </p>
                  <p className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatBytes(decodedImage.jpegBytes)} JPEG decoded
                  </p>
                </>
              ) : health?.camera_local === 'pass' && cameraUploadFailedOrUnverified ? (
                <p className="text-amber-700 dark:text-amber-300 leading-snug font-medium">
                  Camera capture passed — Firebase image upload failed/not verified
                </p>
              ) : cameraDecodeError ? (
                <p className="text-rose-600 dark:text-rose-400 leading-snug">
                  {cameraDecodeError}
                </p>
              ) : (
                <p className="text-slate-500 dark:text-slate-400 leading-snug">
                  {health?.camera === 'pass' || health?.camera_upload === 'pass'
                    ? 'Camera verification pending — awaiting matching session JPEG'
                    : 'Awaiting fresh current-session JPEG capture'}
                </p>
              )}
              {health && (
                <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                  Local: {health.camera_local} · Upload: {health.camera_upload}
                </p>
              )}
            </div>
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            Flash LED control is independent once controls_ready is true.
          </p>
        </div>

        {/* 2. INA219 Sensor */}
        <div className="p-4 flex flex-col justify-between gap-3" data-testid="diag-check-ina219">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Cpu className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
              <span>INA219 I2C</span>
            </div>
            {renderCheckPill(inaBadge.text, inaBadge.tone)}
          </div>

          <div className="space-y-1">
            <p className="text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {health ? health.ina_samples : 0}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                {' '}
                / 5 checks
              </span>
            </p>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Attempts: {health ? health.attempts : 0} / 5
            </p>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {health?.ina219 === 'fail'
              ? 'I2C register communication failed on SDA 14 / SCL 15.'
              : 'Verifies I2C bus register response independently of probe connection.'}
          </p>
        </div>

        {/* 3. Copper Corrosion Probe */}
        <div className="p-4 flex flex-col justify-between gap-3" data-testid="diag-check-probe">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Activity className="w-4 h-4 text-indigo-500 shrink-0" aria-hidden="true" />
              <span>ER Copper Probe</span>
            </div>
            {renderCheckPill(probeBadge.text, probeBadge.tone)}
          </div>

          <div className="space-y-1">
            <p className="text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {health ? health.probe_samples : 0}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                {' '}
                / 5 valid readings
              </span>
            </p>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Attempts: {health ? health.attempts : 0} / 5
            </p>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {health?.probe === 'fail'
              ? 'Probe reading unavailable during startup; check wiring before calibrating.'
              : 'Checks electrical resistance availability, not calibrated accuracy.'}
          </p>
        </div>

        {/* 4. RCWL-0516 Radar */}
        <div className="p-4 flex flex-col justify-between gap-3" data-testid="diag-check-radar">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Radio className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
              <span>RCWL-0516 Radar</span>
            </div>
            {renderCheckPill(radarBadge.text, radarBadge.tone)}
          </div>

          <div className="space-y-1 text-xs font-mono tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Digital OUT:</span>
              <span
                data-testid="radar-out-state"
                className={`font-semibold ${
                  health?.radar_out
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                {health ? (health.radar_out ? 'HIGH' : 'LOW') : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Rising edges:</span>
              <span
                data-testid="radar-rising-edges"
                className="font-semibold text-slate-900 dark:text-slate-100"
              >
                {health ? health.radar_rising_edges : 0}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            {health?.radar === 'unverified'
              ? 'Unverified / no test motion detected (not proof that the radar is defective).'
              : health?.radar === 'pass'
                ? 'Test rising edge detected (verifies response, not full range).'
                : 'Move in front of the RCWL-0516 sensor and wait for OUT to return LOW before trying again.'}
          </p>
        </div>
      </div>
    </section>
  );
});
