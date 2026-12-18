import { memo, useState } from 'react';
import {
  Camera,
  Activity,
  Radio,
  Globe,
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  Loader2,
  WifiOff,
  Clock,
  CheckCircle2,
  XCircle,
  ImageOff,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  type BrowserHandshakeState,
  type CameraDecodeStatus,
  type DecodedDiagnosticImage,
  type DeviceHealthData,
  type DiagnosticProgressInfo,
  type HardwareCapabilities,
  type HeartbeatFreshness,
  EXPECTED_FIRMWARE_VERSION,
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
  handshake: BrowserHandshakeState;
  capabilities: HardwareCapabilities;
  healthError: string | null;
  captureError: string | null;
  alwaysExpanded?: boolean;
}

export const SystemDiagnosticsCard = memo(function SystemDiagnosticsCard({
  isFirebaseConfigured,
  health,
  decodedImage,
  cameraDecodeStatus,
  cameraDecodeError,
  freshness,
  progress,
  handshake,
  capabilities,
  healthError,
  captureError,
  alwaysExpanded = false,
}: SystemDiagnosticsCardProps) {
  const [isExpandedState, setIsExpanded] = useState(false);
  const isExpanded = alwaysExpanded || isExpandedState;

  if (!isFirebaseConfigured) {
    return null;
  }

  const { healthStatus, healthLabel, websiteLink } = capabilities;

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
    if (!health.isOptimizedFirmware) return { text: 'Unavailable', tone: 'warn' as const };
    if (health.camera_local === 'pass' && cameraUploadFailedOrUnverified) {
      return {
        text: health.camera_upload === 'fail' ? 'Transfer Failed' : 'Unverified',
        tone: 'warn' as const,
      };
    }
    if (health.camera_local === 'fail' || health.camera === 'fail' || cameraDecodeStatus === 'failed') {
      return { text: 'Failed', tone: 'fail' as const };
    }
    if (
      health.camera_local === 'pass' &&
      health.camera_upload === 'pass' &&
      health.camera === 'pass' &&
      cameraDecodeStatus === 'verified' &&
      health.camera_received
    ) {
      return { text: 'Verified', tone: 'pass' as const };
    }
    if (cameraDecodeStatus === 'verified' && !health.camera_received) {
      return { text: 'Awaiting Ack', tone: 'pending' as const };
    }
    if (cameraDecodeStatus === 'decoding') {
      return { text: 'Decoding...', tone: 'pending' as const };
    }
    return { text: 'Pending', tone: 'pending' as const };
  })();

  const corrosionStartupBadge = (() => {
    if (!health) return { text: 'Pending', tone: 'pending' as const };
    if (!health.isOptimizedFirmware) return { text: 'Unavailable', tone: 'warn' as const };
    if (health.corrosion_sensor === 'pass') return { text: 'Passed', tone: 'pass' as const };
    if (health.corrosion_sensor === 'fail') return { text: 'Failed', tone: 'fail' as const };
    if (health.corrosion_sensor === 'unverified') return { text: 'Unverified', tone: 'warn' as const };
    return { text: 'Pending', tone: 'pending' as const };
  })();

  const corrosionLiveBadge = (() => {
    if (!health) return { text: 'Pending', tone: 'pending' as const };
    if (!health.isOptimizedFirmware) return { text: 'Unavailable', tone: 'warn' as const };
    if (health.corrosion_live === 'pass') return { text: 'Valid', tone: 'pass' as const };
    if (health.corrosion_live === 'fail') return { text: 'Invalid', tone: 'fail' as const };
    return { text: 'Pending', tone: 'pending' as const };
  })();

  const websiteBadge = (() => {
    if (!capabilities.firebaseConnected) return { text: 'Disconnected', tone: 'fail' as const };
    if (!health) return { text: 'Waiting', tone: 'pending' as const };
    if (!health.isOptimizedFirmware) return { text: 'Unavailable', tone: 'warn' as const };
    if (websiteLink.isVerified) return { text: 'Connected', tone: 'pass' as const };
    if (websiteLink.state === 'stale') return { text: 'Stale', tone: 'warn' as const };
    return { text: 'Unverified', tone: 'warn' as const };
  })();

  const healthToneClasses = (() => {
    switch (healthStatus) {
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

  const renderToneText = (
    label: string,
    value: string,
    tone: 'pending' | 'pass' | 'fail' | 'warn' | 'info'
  ) => {
    const colorClass =
      tone === 'pass'
        ? 'text-emerald-600 dark:text-emerald-400'
        : tone === 'fail'
          ? 'text-rose-600 dark:text-rose-400'
          : tone === 'warn'
            ? 'text-amber-600 dark:text-amber-400'
            : tone === 'info'
              ? 'text-sky-600 dark:text-sky-400'
              : 'text-slate-500 dark:text-slate-400';

    return (
      <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap">
        <span className="text-slate-500 dark:text-slate-400">{label}:</span>
        <span className={`font-medium ${colorClass}`}>{value}</span>
      </span>
    );
  };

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

  const lastHeartbeatSummary =
    health && health.heartbeat_at > 0
      ? `${formatEpochMs(health.heartbeat_at)}${
          freshness.ageMs !== null && freshness.isFresh
            ? ` (${Math.floor(freshness.ageMs / 1000)}s ago)`
            : freshness.isDelayed && freshness.ageMs !== null
              ? ` (${Math.floor(freshness.ageMs / 1000)}s ago · Delayed)`
              : freshness.isFutureInvalid
                ? ' (Future timestamp)'
                : ' (Offline)'
        }`
      : 'Awaiting heartbeat';

  return (
    <section
      id="diagnostics-section"
      aria-labelledby="diagnostics-heading"
      data-testid="system-diagnostics-card"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
    >
      {/* Compact Summary Strip (Default View) */}
      <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 min-w-0">
          <h2
            id="diagnostics-heading"
            className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap"
          >
            System Diagnostics
          </h2>
          <span
            role="status"
            aria-live="polite"
            data-testid="diagnostics-status-badge"
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${healthToneClasses}`}
          >
            {healthStatus === 'ready' ? (
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : healthStatus === 'checking' || healthStatus === 'waiting_verification' ? (
              <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />
            ) : healthStatus === 'fault' ? (
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{healthLabel}</span>
          </span>

          <div className="hidden md:flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400 dark:text-slate-600">
            {renderToneText('CAM', cameraBadge.text, cameraBadge.tone)}
            <span aria-hidden="true">·</span>
            {renderToneText('Probe', corrosionStartupBadge.text, corrosionStartupBadge.tone)}
            <span aria-hidden="true">·</span>
            {renderToneText('Radar', health?.radar_out ? 'Motion' : 'Monitoring', 'info')}
            <span aria-hidden="true">·</span>
            {renderToneText('Link', websiteBadge.text, websiteBadge.tone)}
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {(healthError || captureError) && (
            <span
              className="hidden xl:inline-block max-w-[320px] truncate text-xs text-rose-600 dark:text-rose-400"
              title={healthError || captureError || undefined}
            >
              {healthError || captureError}
            </span>
          )}

          {!alwaysExpanded && (
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              aria-expanded={isExpanded}
              data-testid="toggle-diagnostics-details-btn"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{isExpanded ? 'Hide Details' : 'Details'}</span>
              {isExpanded ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Inline startup progress bar when actively running diagnostics */}
      {isCheckingPhase && !isExpanded && (
        <div className="px-4 sm:px-5 pb-3 pt-0.5 space-y-1.5 border-t border-slate-100 dark:border-slate-800/70">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 pt-2">
            <span data-testid="diagnostics-progress-text">
              {healthStatus === 'waiting_verification'
                ? `Verifying diagnostic capture (${progress.percent}% · ${elapsedSec}s)`
                : `Startup check (${progress.percent}% · ${remainingSec}s remaining)`}
            </span>
            <span>{elapsedSec}s / {durationSec}s</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              data-testid="diagnostics-progress-bar"
              className="h-full bg-sky-500 transition-all duration-300"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* Expandable Full Subsystem Diagnostics */}
      {isExpanded && (
        <div className="border-t border-slate-200 dark:border-slate-800">
          {/* Metadata & Connectivity Sub-header */}
          <div className="px-5 py-2.5 bg-slate-50/60 dark:bg-[#0B0F17]/40 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {health && (
                <span data-testid="diagnostics-session-id">Session {health.session_id}</span>
              )}
              {health?.firmware_version && (
                <>
                  <span aria-hidden="true">·</span>
                  <span data-testid="diagnostics-firmware-version">FW {health.firmware_version}</span>
                </>
              )}
              {health && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>NTP: {health.clock_synced ? 'Synced' : 'Unsynced'}</span>
                  <span aria-hidden="true">·</span>
                  <span>Controls Ready: {health.controls_ready ? 'Yes' : 'No'}</span>
                </>
              )}
            </div>
            <span>Heartbeat: {lastHeartbeatSummary}</span>
          </div>

          {/* Alerts / Permission / Firmware / Degraded Notices */}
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
              <span>Browser Firebase disconnected — current device status is unknown. Hardware controls disabled.</span>
            </div>
          ) : freshness.isDelayed ? (
            <div
              role="status"
              data-testid="diagnostics-connectivity-banner"
              className="px-5 py-2.5 border-b border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-xs font-medium text-amber-800 dark:text-amber-300 flex items-center gap-2"
            >
              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Heartbeat delayed ({Math.floor((freshness.ageMs ?? 0) / 1000)}s ago). Remote commands disabled until fresh heartbeat arrives.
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
                {freshness.reason ?? 'Device offline / waiting for fresh heartbeat'} — showing last known diagnostics while commands remain disabled.
              </span>
            </div>
          ) : health && !health.isOptimizedFirmware ? (
            <div
              role="alert"
              data-testid="diagnostics-legacy-firmware-banner"
              className="px-5 py-2.5 border-b border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-xs font-medium text-amber-800 dark:text-amber-300 flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Expected firmware &ldquo;camera-tuning-1.2&rdquo; (or &ldquo;{EXPECTED_FIRMWARE_VERSION}&rdquo;) — update firmware to enable full diagnostic checks.
              </span>
            </div>
          ) : capabilities.diagnosticsComplete && !capabilities.controlsReady ? (
            <div
              role="status"
              data-testid="diagnostics-controls-reset-banner"
              className="px-5 py-2.5 border-b border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-xs font-medium text-amber-800 dark:text-amber-300 flex items-center gap-2"
            >
              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Waiting for ESP32 to clear obsolete commands (controls_ready: false).</span>
            </div>
          ) : null}

          {capabilities.warnings.length > 0 &&
            freshness.isFresh &&
            health?.isOptimizedFirmware &&
            capabilities.diagnosticsComplete && (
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

          {/* Startup Progress & Firmware Status */}
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span
                data-testid="diagnostics-progress-text"
                className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-200"
              >
                {!health
                  ? 'Waiting for ESP32 diagnostic session'
                  : !freshness.isFresh &&
                      (healthStatus === 'checking' || healthStatus === 'waiting_verification')
                    ? `Session interrupted while checking (${progress.percent}% · ${elapsedSec}s elapsed)`
                    : healthStatus === 'waiting_verification'
                      ? `Verifying diagnostic JPEG reception (${progress.percent}% · ${elapsedSec}s elapsed)`
                      : progress.overtime
                        ? `Still in progress (${elapsedSec}s / ${durationSec}s window)`
                        : isCheckingPhase
                          ? `Checking hardware (${progress.percent}% · ${remainingSec}s remaining)`
                          : `Startup check completed in ${elapsedSec}s (${durationSec}s window)`}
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
                    : healthStatus === 'degraded' || healthStatus === 'delayed' || healthStatus === 'legacy_firmware'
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
                className="text-xs text-slate-500 dark:text-slate-400"
              >
                Firmware note: <span className="text-slate-700 dark:text-slate-300">{health.message}</span>
              </p>
            )}
          </div>

          {/* Four Subsystems Grid */}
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
                        {formatBytes(decodedImage.jpegBytes)} ·{' '}
                        {health?.camera_received ? 'Acked' : 'Awaiting ack'}
                      </p>
                    </>
                  ) : health?.camera_local === 'pass' && cameraUploadFailedOrUnverified ? (
                    <p className="text-amber-700 dark:text-amber-300 leading-snug font-medium">
                      Local capture passed; upload unverified or failed
                    </p>
                  ) : cameraDecodeError ? (
                    <p className="text-rose-600 dark:text-rose-400 leading-snug">
                      {cameraDecodeError}
                    </p>
                  ) : (
                    <p className="text-slate-500 dark:text-slate-400 leading-snug">
                      {health?.camera_upload === 'pass'
                        ? 'Awaiting matching diagnostic JPEG'
                        : 'Awaiting UXGA local capture'}
                    </p>
                  )}
                  {health && (
                    <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                      Local: {health.camera_local} · Upload: {health.camera_upload}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* 2. Copper Corrosion Sensor */}
            <div className="p-4 flex flex-col justify-between gap-3" data-testid="diag-check-corrosion">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                  <Activity className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                  <span>Copper Corrosion Sensor</span>
                </div>
                {renderCheckPill(corrosionStartupBadge.text, corrosionStartupBadge.tone)}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {health ? health.probe_samples : 0}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                      {' '}
                      / 5 valid
                    </span>
                  </p>
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Attempts: {health ? health.attempts : 0}/5
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-500 dark:text-slate-400">Live Reading:</span>
                  {renderCheckPill(corrosionLiveBadge.text, corrosionLiveBadge.tone)}
                </div>
              </div>
            </div>

            {/* 3. RCWL-0516 Radar */}
            <div className="p-4 flex flex-col justify-between gap-3" data-testid="diag-check-radar">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                  <Radio className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
                  <span>RCWL-0516 Radar</span>
                </div>
                <span
                  data-testid="radar-monitoring-badge"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70"
                >
                  Monitoring enabled
                </span>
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
                    {health
                      ? `${health.radar_out ? 'HIGH (Motion)' : 'LOW (Idle)'}${
                          !freshness.isFresh ? ' · Stale' : ''
                        }`
                      : '—'}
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
            </div>

            {/* 4. Website Link */}
            <div className="p-4 flex flex-col justify-between gap-3" data-testid="diag-check-website">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                  <Globe className="w-4 h-4 text-indigo-500 shrink-0" aria-hidden="true" />
                  <span>Website Link</span>
                </div>
                {renderCheckPill(websiteBadge.text, websiteBadge.tone)}
              </div>

              <div className="space-y-1 text-xs font-mono tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Latency (RTT):</span>
                  <span
                    data-testid="website-link-rtt"
                    className="font-semibold text-slate-900 dark:text-slate-100"
                  >
                    {websiteLink.rttMs !== null ? `${websiteLink.rttMs} ms` : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Link State:</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {health ? health.website_state : 'waiting'}
                    {handshake.isLeaderTab ? ' · Active' : ' · Observer'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
});
