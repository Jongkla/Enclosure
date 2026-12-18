import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  ImageOff,
  Info,
  Loader2,
  RotateCcw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import {
  type CameraConfigOutcomeState,
  type CameraSettings,
  type GainCeiling,
  type TestCaptureTrialState,
  GAIN_CEILING_OPTIONS,
  areCameraSettingsEqual,
  formatPresetLabel,
  formatStabilizationSeconds,
  validateCameraSettings,
} from '../utils/cameraTuning';
import {
  type DeviceHealthData,
  type HardwareCapabilities,
  type HeartbeatFreshness,
  formatBytes,
} from '../utils/diagnostics';
import {
  type EnclosureLog,
  formatImageSrc,
  formatTimestamp,
} from '../utils/telemetry';

interface CameraConfigTabProps {
  isFirebaseConfigured: boolean;
  health: DeviceHealthData | null;
  freshness: HeartbeatFreshness;
  capabilities: HardwareCapabilities;
  draft: CameraSettings;
  hasUnsavedChanges: boolean;
  isApplyingConfig: boolean;
  configOutcome: CameraConfigOutcomeState;
  testCaptureTrial: TestCaptureTrialState | null;
  logs: EnclosureLog[];
  onSelectPreset: (preset: 'night' | 'normal') => void;
  onRestoreRecommendedNight: () => void;
  onChangeDraftField: (patch: Partial<Omit<CameraSettings, 'preset'>>) => void;
  onApplyAndSave: () => void;
  onTakeTestCapture: () => void;
  onPreviewLog: (log: EnclosureLog) => void;
}

function downloadRawCaptureJpeg(log: EnclosureLog) {
  const src = formatImageSrc(log.image);
  if (!src) return;
  const link = document.createElement('a');
  link.href = src;
  const nameSuffix = log.capture_id ? log.capture_id.replace(/[^a-zA-Z0-9_-]/g, '_') : log.id;
  link.download = `enclosureguard-${nameSuffix}.jpg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function formatSignedInt(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

export function CameraConfigTab({
  isFirebaseConfigured,
  health,
  freshness,
  capabilities,
  draft,
  hasUnsavedChanges,
  isApplyingConfig,
  configOutcome,
  testCaptureTrial,
  logs,
  onSelectPreset,
  onRestoreRecommendedNight,
  onChangeDraftField,
  onApplyAndSave,
  onTakeTestCapture,
  onPreviewLog,
}: CameraConfigTabProps) {
  const cameraConfig = health?.camera_config ?? null;
  const firmwareSettings = cameraConfig?.settings ?? null;
  const draftValidation = useMemo(() => validateCameraSettings(draft), [draft]);

  const legacyFirmwareOrUnsupported = Boolean(
    isFirebaseConfigured && health && !capabilities.supportsCameraTuning
  );
  const controlsDisabled = legacyFirmwareOrUnsupported;

  // Bounded image logs from /enclosure_logs (in memory only)
  const imageLogs = useMemo(
    () => logs.filter((entry) => Boolean(formatImageSrc(entry.image))),
    [logs]
  );

  const [compareLeftId, setCompareLeftId] = useState<string>('');
  const [compareRightId, setCompareRightId] = useState<string>('');

  useEffect(() => {
    if (imageLogs.length === 0) {
      setCompareLeftId('');
      setCompareRightId('');
      return;
    }
    setCompareLeftId((curr) =>
      curr && imageLogs.some((l) => l.id === curr) ? curr : imageLogs[0].id
    );
    setCompareRightId((curr) => {
      if (curr && imageLogs.some((l) => l.id === curr)) return curr;
      return imageLogs[1]?.id ?? imageLogs[0].id;
    });
  }, [imageLogs]);

  const compareLeftLog = useMemo(
    () => imageLogs.find((l) => l.id === compareLeftId) ?? null,
    [imageLogs, compareLeftId]
  );
  const compareRightLog = useMemo(
    () => imageLogs.find((l) => l.id === compareRightId) ?? null,
    [imageLogs, compareRightId]
  );

  const resolvedWidth = cameraConfig?.width && cameraConfig.width > 0 ? cameraConfig.width : null;
  const resolvedHeight = cameraConfig?.height && cameraConfig.height > 0 ? cameraConfig.height : null;
  const resolvedJpegQuality =
    cameraConfig && cameraConfig.schema_version === 1 ? cameraConfig.jpeg_quality : null;
  const resolvedXclkMhz =
    cameraConfig?.xclk_hz && cameraConfig.xclk_hz > 0
      ? Math.round((cameraConfig.xclk_hz / 1_000_000) * 10) / 10
      : null;

  const outcomeBadge = (() => {
    switch (configOutcome.kind) {
      case 'applied_saved':
        return {
          label: 'Applied & saved',
          classes:
            'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
        };
      case 'pending':
        return {
          label: 'Pending ESP32 confirmation',
          classes:
            'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70',
        };
      case 'rejected':
      case 'failed':
      case 'write_error':
        return {
          label: configOutcome.kind === 'rejected' ? 'Rejected' : 'Failed',
          classes:
            'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
        };
      case 'unconfirmed_timeout':
      case 'cancelled':
        return {
          label: configOutcome.kind === 'unconfirmed_timeout' ? 'Unconfirmed (Timeout)' : 'Unverified / Cancelled',
          classes:
            'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
        };
      default:
        return {
          label: 'Idle',
          classes:
            'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
        };
    }
  })();

  const isTestCaptureInFlight = Boolean(
    testCaptureTrial &&
      testCaptureTrial.active &&
      (testCaptureTrial.status === 'waiting_ack' ||
        testCaptureTrial.status === 'capturing_uploading' ||
        testCaptureTrial.status === 'decoding')
  );

  const renderToggleRow = (params: {
    id: string;
    label: string;
    description: string;
    checked: boolean;
    disabled?: boolean;
    onLabel: string;
    offLabel: string;
    onChange: (next: boolean) => void;
    testId: string;
  }) => (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <label
          htmlFor={params.id}
          className="text-sm font-medium text-slate-900 dark:text-slate-100 block"
        >
          {params.label}
        </label>
        <p className="text-xs text-slate-500 dark:text-slate-400">{params.description}</p>
      </div>
      <button
        id={params.id}
        type="button"
        role="switch"
        aria-checked={params.checked}
        disabled={params.disabled}
        onClick={() => params.onChange(!params.checked)}
        data-testid={params.testId}
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
          params.checked
            ? 'bg-sky-50 border-sky-300 text-sky-800 dark:bg-sky-950/50 dark:border-sky-700 dark:text-sky-300'
            : 'bg-slate-100 border-slate-300 text-slate-700 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
        }`}
      >
        <span
          aria-hidden="true"
          className={`w-2 h-2 rounded-full ${
            params.checked ? 'bg-sky-500' : 'bg-slate-400 dark:bg-slate-500'
          }`}
        />
        <span>{params.checked ? params.onLabel : params.offLabel}</span>
      </button>
    </div>
  );

  const renderSliderRow = (params: {
    id: string;
    label: string;
    helper?: string;
    value: number;
    displayValue: string;
    min: number;
    max: number;
    step: number;
    disabled?: boolean;
    error?: string;
    testId: string;
    onChange: (nextValue: number) => void;
  }) => (
    <div className="space-y-1.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <label
            htmlFor={params.id}
            className={`text-sm font-medium block ${
              params.disabled
                ? 'text-slate-400 dark:text-slate-500'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {params.label}
          </label>
          {params.helper && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{params.helper}</p>
          )}
        </div>
        <span
          data-testid={`${params.testId}-value`}
          className="font-mono tabular-nums text-xs font-semibold px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 shrink-0"
        >
          {params.displayValue}
        </span>
      </div>
      <input
        id={params.id}
        type="range"
        min={params.min}
        max={params.max}
        step={params.step}
        value={params.value}
        disabled={params.disabled}
        onChange={(e) => params.onChange(Number(e.target.value))}
        data-testid={params.testId}
        className="w-full accent-sky-600 dark:accent-sky-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
      />
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
        <span>{params.min}</span>
        <span>{params.max}</span>
      </div>
      {params.error && (
        <p className="text-xs text-rose-600 dark:text-rose-400">{params.error}</p>
      )}
    </div>
  );

  const renderCompareSlot = (slotLabel: string, log: EnclosureLog | null, slotKey: 'A' | 'B') => {
    const imgSrc = log ? formatImageSrc(log.image) : null;
    const settings = log?.camera_settings ?? null;
    const dims =
      log?.width && log?.height
        ? `${log.width} × ${log.height}`
        : '—';
    const bytesText =
      log?.jpeg_bytes !== undefined && log?.jpeg_bytes !== null
        ? formatBytes(log.jpeg_bytes)
        : '—';

    return (
      <div
        data-testid={`compare-slot-${slotKey.toLowerCase()}`}
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/60 overflow-hidden flex flex-col"
      >
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-[#111827]">
          <div className="min-w-0">
            <label
              htmlFor={`compare-select-${slotKey}`}
              className="text-xs font-semibold text-slate-900 dark:text-slate-100 block"
            >
              {slotLabel}
            </label>
          </div>
          <select
            id={`compare-select-${slotKey}`}
            value={log?.id ?? ''}
            onChange={(e) =>
              slotKey === 'A'
                ? setCompareLeftId(e.target.value)
                : setCompareRightId(e.target.value)
            }
            disabled={imageLogs.length === 0}
            className="max-w-[240px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-mono text-slate-800 dark:text-slate-200 disabled:opacity-50"
          >
            {imageLogs.length === 0 ? (
              <option value="">No captures available</option>
            ) : (
              imageLogs.map((entry) => {
                const t = formatTimestamp(entry.timestamp);
                const srcLabel = entry.capture_source ?? entry.trigger ?? 'capture';
                return (
                  <option key={entry.id} value={entry.id}>
                    {t.time} · {srcLabel} · {entry.capture_id ?? entry.id}
                  </option>
                );
              })
            )}
          </select>
        </div>

        <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
          <div className="aspect-[4/3] w-full rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B0F17] flex items-center justify-center">
            {log && imgSrc ? (
              <img
                src={imgSrc}
                alt={`${slotLabel} raw JPEG (${log.capture_id ?? log.id})`}
                referrerPolicy="no-referrer"
                onClick={() => onPreviewLog(log)}
                className="w-full h-full object-contain cursor-pointer"
              />
            ) : (
              <div className="text-center p-4 text-slate-400 dark:text-slate-500">
                <ImageOff className="w-6 h-6 mx-auto mb-1.5" aria-hidden="true" />
                <p className="text-xs">No JPEG image recorded</p>
              </div>
            )}
          </div>

          {log && (
            <>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Capture ID</dt>
                  <dd className="font-mono text-slate-900 dark:text-slate-100 truncate">
                    {log.capture_id ?? log.id}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Captured Time</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatTimestamp(log.timestamp).full}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Dimensions · Size</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {dims} · {bytesText}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Source · Applied Flag</dt>
                  <dd className="font-mono text-slate-900 dark:text-slate-100">
                    {log.capture_source ?? log.trigger ?? '—'} ·{' '}
                    {log.camera_settings_applied === undefined || log.camera_settings_applied === null
                      ? 'Not recorded'
                      : log.camera_settings_applied
                        ? 'Applied: true'
                        : 'Applied: false'}
                  </dd>
                </div>
                {settings ? (
                  <>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Tone</dt>
                      <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        B {formatSignedInt(settings.brightness)} · C {formatSignedInt(settings.contrast)} ·{' '}
                        {settings.grayscale ? 'Gray' : 'Color'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">AE / Gain / Settle</dt>
                      <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {settings.auto_exposure
                          ? `AE ${formatSignedInt(settings.ae_level)}`
                          : `Exp idx ${settings.manual_exposure}`}{' '}
                        ·{' '}
                        {settings.auto_gain
                          ? `<=${settings.gain_ceiling}x`
                          : `Gain idx ${settings.manual_gain}`}{' '}
                        · {formatStabilizationSeconds(settings.stabilization_ms)}
                      </dd>
                    </div>
                  </>
                ) : (
                  <div className="col-span-2">
                    <dt className="text-slate-500 dark:text-slate-400">Profile Metadata</dt>
                    <dd className="text-slate-600 dark:text-slate-300 font-medium">
                      Settings not recorded
                    </dd>
                  </div>
                )}
              </dl>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onPreviewLog(log)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <span>Full Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadRawCaptureJpeg(log)}
                  data-testid={`download-raw-jpeg-${slotKey.toLowerCase()}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-950/70 text-xs font-medium text-sky-700 dark:text-sky-300 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download Original JPEG</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5" data-testid="camera-config-view">
      {/* Unavailable / Legacy Firmware Notice */}
      {legacyFirmwareOrUnsupported && (
        <div
          role="alert"
          data-testid="camera-tuning-unavailable-banner"
          className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-5 py-4 text-sm text-amber-900 dark:text-amber-200 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <div>
            <p className="font-semibold">Camera tuning unavailable — install updated firmware</p>
            <p className="text-xs mt-1 text-amber-800 dark:text-amber-300">
              Reported firmware: <span className="font-mono">{health?.firmware_version ?? 'unknown'}</span>{' '}
              (requires <span className="font-mono">camera-tuning-1.2</span> with{' '}
              <span className="font-mono">/device_health/camera_config</span> <span className="font-mono">schema_version: 1</span>).
              Existing capture, diagnostics, radar, corrosion monitoring, and general controls remain operational.
            </p>
          </div>
        </div>
      )}

      {!isFirebaseConfigured && (
        <div
          role="status"
          data-testid="camera-tuning-demo-banner"
          className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/40 px-5 py-3.5 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-2.5"
        >
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <div>
            <span className="font-semibold">Demo Mode (No Firebase RTDB configured):</span> You can inspect
            the local camera configuration controls and compare raw images, while live Apply &amp; Save and ESP32
            hardware test captures require Firebase RTDB and <span className="font-mono">camera-tuning-1.2</span>.
          </div>
        </div>
      )}

      {/* Read-Only Sensor Hardware Summary & Live Profile Verification Strip */}
      <section
        aria-labelledby="camera-sensor-specs-heading"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
              <h2
                id="camera-sensor-specs-heading"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Camera Sensor &amp; Profile Status
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Fixed image acquisition parameters from /device_health/camera_config (read-only in camera-tuning-1.2)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="camera-connection-status-pill"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border ${
                capabilities.connectivityStatus === 'online' && capabilities.websiteLink.isVerified
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
                  : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
              }`}
            >
              <span>
                {capabilities.connectivityLabel} · {capabilities.websiteLink.label}
              </span>
            </span>

            <span
              data-testid="camera-command-outcome-badge"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border ${outcomeBadge.classes}`}
            >
              <span>Last Outcome: {outcomeBadge.label}</span>
            </span>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:gap-px bg-slate-200 dark:bg-slate-800 text-xs">
          <div className="px-4 py-3 bg-white dark:bg-[#111827]">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Resolution (Read-Only)
            </dt>
            <dd
              data-testid="camera-spec-resolution"
              className="mt-1 font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              {resolvedWidth && resolvedHeight ? `UXGA ${resolvedWidth} × ${resolvedHeight}` : '— (UXGA 1600 × 1200)'}
            </dd>
          </div>
          <div className="px-4 py-3 bg-white dark:bg-[#111827]">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              JPEG Quality (Read-Only)
            </dt>
            <dd
              data-testid="camera-spec-jpeg-quality"
              className="mt-1 font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              {resolvedJpegQuality !== null ? resolvedJpegQuality : '— (15)'}
            </dd>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Lower numeric quality = less compression
            </p>
          </div>
          <div className="px-4 py-3 bg-white dark:bg-[#111827]">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              XCLK (Read-Only)
            </dt>
            <dd
              data-testid="camera-spec-xclk"
              className="mt-1 font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              {resolvedXclkMhz !== null ? `${resolvedXclkMhz} MHz` : '— (8 MHz)'}
            </dd>
          </div>
          <div className="px-4 py-3 bg-white dark:bg-[#111827]">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Sensor Verification
            </dt>
            <dd
              data-testid="camera-sensor-applied-status"
              className={`mt-1 text-sm font-semibold ${
                !cameraConfig
                  ? 'text-slate-500 dark:text-slate-400'
                  : cameraConfig.sensor_applied
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {!cameraConfig
                ? 'Waiting for firmware'
                : cameraConfig.sensor_applied
                  ? 'Applied & Verified'
                  : 'Profile not verified'}
            </dd>
          </div>
          <div className="px-4 py-3 bg-white dark:bg-[#111827]">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Saved to Device (NVS)
            </dt>
            <dd
              data-testid="camera-persisted-status"
              className={`mt-1 text-sm font-semibold ${
                !cameraConfig
                  ? 'text-slate-500 dark:text-slate-400'
                  : cameraConfig.persisted
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {!cameraConfig
                ? 'Unknown'
                : cameraConfig.persisted
                  ? 'Saved in NVS'
                  : 'Built-in Default / Not Saved'}
            </dd>
          </div>
        </dl>

        <div className="px-5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/50 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
          <span>
            BPC, WPC, and lens correction are enabled in firmware (fixed in camera-tuning-1.2).
          </span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {configOutcome.message}
          </span>
        </div>
      </section>

      {/* Main Split Workspace: Current Firmware Profile vs Editable Local Draft */}
      <div className="grid grid-cols-1 xl:grid-cols-[360px_minmax(0,1fr)] gap-5 items-start">
        {/* Left: Current Device Profile (Acknowledged by Firmware ONLY) */}
        <section
          aria-labelledby="firmware-profile-heading"
          data-testid="current-device-profile-card"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h2
                id="firmware-profile-heading"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Current Device Profile
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Acknowledged by ESP32 (/device_health/camera_config)
              </p>
            </div>
            {health && !freshness.isFresh && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
                <Clock className="w-3 h-3" aria-hidden="true" />
                <span>Last Known</span>
              </span>
            )}
          </div>

          {cameraConfig && !cameraConfig.sensor_applied && (
            <div
              role="alert"
              data-testid="sensor-unverified-warning"
              className="px-5 py-3 border-b border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  Profile not verified / camera may be using driver defaults
                </p>
                <p className="mt-0.5 opacity-90">
                  Values shown below are the last selected firmware settings, not verified active sensor registers.
                </p>
              </div>
            </div>
          )}

          <div className="p-5 space-y-4">
            {cameraConfig && firmwareSettings ? (
              <>
                <dl className="space-y-2 text-xs">
                  <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                    <dt className="text-slate-500 dark:text-slate-400">
                      {cameraConfig.sensor_applied ? 'Active Preset' : 'Last Selected Preset'}
                    </dt>
                    <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {formatPresetLabel(firmwareSettings.preset)} ({firmwareSettings.preset})
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                    <dt className="text-slate-500 dark:text-slate-400">Sensor Mode</dt>
                    <dd className="font-mono text-slate-900 dark:text-slate-100">
                      {firmwareSettings.grayscale ? 'Grayscale (JPEG effect)' : 'Color'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                    <dt className="text-slate-500 dark:text-slate-400">White Balance (AWB + Gain)</dt>
                    <dd className="font-mono text-slate-900 dark:text-slate-100">
                      {firmwareSettings.white_balance ? 'Enabled' : 'Disabled'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                    <dt className="text-slate-500 dark:text-slate-400">Brightness / Contrast / Sat</dt>
                    <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatSignedInt(firmwareSettings.brightness)} /{' '}
                      {formatSignedInt(firmwareSettings.contrast)} /{' '}
                      {formatSignedInt(firmwareSettings.saturation)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                    <dt className="text-slate-500 dark:text-slate-400">Exposure</dt>
                    <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100 text-right">
                      {firmwareSettings.auto_exposure
                        ? `Auto · AEC2 ${firmwareSettings.aec2 ? 'ON' : 'OFF'} · AE ${formatSignedInt(
                            firmwareSettings.ae_level
                          )}`
                        : `Manual index ${firmwareSettings.manual_exposure}`}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                    <dt className="text-slate-500 dark:text-slate-400">Gain</dt>
                    <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100 text-right">
                      {firmwareSettings.auto_gain
                        ? `Auto · Ceiling <=${firmwareSettings.gain_ceiling}x`
                        : `Manual index ${firmwareSettings.manual_gain}`}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                    <dt className="text-slate-500 dark:text-slate-400">Settling Window</dt>
                    <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatStabilizationSeconds(firmwareSettings.stabilization_ms)} ({firmwareSettings.stabilization_ms} ms)
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80">
                    <dt className="text-slate-500 dark:text-slate-400">Firmware Request Status</dt>
                    <dd className="font-mono text-slate-900 dark:text-slate-100">
                      {cameraConfig.request_status}
                      {cameraConfig.request_id ? ` (${cameraConfig.request_id.slice(0, 8)}...)` : ''}
                    </dd>
                  </div>
                </dl>

                {cameraConfig.message && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono break-words">
                    {cameraConfig.message}
                  </p>
                )}
              </>
            ) : (
              <div className="py-6 text-center space-y-1.5">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  No firmware camera profile received yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  The browser never overwrites or fabricates device status before the ESP32 reports{' '}
                  <span className="font-mono">/device_health/camera_config</span>.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Right: Editable Settings (Local Draft) */}
        <section
          aria-labelledby="editable-draft-heading"
          data-testid="editable-camera-draft-card"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2
                id="editable-draft-heading"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Editable Settings (Local Draft)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Presets and slider adjustments edit the local draft only — no device write occurs until Apply &amp; Save
              </p>
            </div>

            <span
              data-testid="draft-sync-badge"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border ${
                firmwareSettings && areCameraSettingsEqual(draft, firmwareSettings) && !hasUnsavedChanges
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
                  : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
              }`}
            >
              <span>
                {firmwareSettings && !hasUnsavedChanges ? 'Matches Device Profile' : 'Local Draft (Unsaved)'}
              </span>
            </span>
          </div>

          {/* Preset Selector & Restore Recommended Night */}
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/50 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Camera presets">
                <button
                  type="button"
                  disabled={controlsDisabled}
                  onClick={() => onSelectPreset('night')}
                  data-testid="preset-night-btn"
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    draft.preset === 'night'
                      ? 'bg-sky-600 border-sky-600 text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  Night Vision
                </button>
                <button
                  type="button"
                  disabled={controlsDisabled}
                  onClick={() => onSelectPreset('normal')}
                  data-testid="preset-normal-btn"
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    draft.preset === 'normal'
                      ? 'bg-sky-600 border-sky-600 text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  Normal
                </button>
                <span
                  data-testid="draft-preset-indicator"
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
                    draft.preset === 'custom'
                      ? 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-300'
                      : 'bg-slate-100 border-slate-200 text-slate-500 dark:bg-slate-800/70 dark:border-slate-700 dark:text-slate-400'
                  }`}
                >
                  Custom {draft.preset === 'custom' ? '(Active)' : ''}
                </span>
              </div>

              <button
                type="button"
                disabled={controlsDisabled}
                onClick={onRestoreRecommendedNight}
                data-testid="restore-night-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Restore Recommended Night Settings</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Night Vision is the default on first installation before NVS persistence. Normal preset is a
              proposed color configuration, not an exact reconstruction of all original driver defaults.
            </p>
          </div>

          <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-4">
            {/* Column 1: Tone & Color */}
            <div className="space-y-1 divide-y divide-slate-100 dark:divide-slate-800/80">
              {renderToggleRow({
                id: 'cam-grayscale-toggle',
                label: 'Sensor Mode (Grayscale / Color)',
                description: 'Applies sensor JPEG special effect in firmware (no CSS filter)',
                checked: draft.grayscale,
                disabled: controlsDisabled,
                onLabel: 'Grayscale',
                offLabel: 'Color',
                onChange: (next) => onChangeDraftField({ grayscale: next }),
                testId: 'toggle-grayscale',
              })}

              {renderToggleRow({
                id: 'cam-wb-toggle',
                label: 'White Balance',
                description: 'Controls both automatic white balance (AWB) and AWB gain',
                checked: draft.white_balance,
                disabled: controlsDisabled,
                onLabel: 'Enabled',
                offLabel: 'Disabled',
                onChange: (next) => onChangeDraftField({ white_balance: next }),
                testId: 'toggle-white-balance',
              })}

              {renderSliderRow({
                id: 'cam-brightness-slider',
                label: 'Brightness',
                value: draft.brightness,
                displayValue: formatSignedInt(draft.brightness),
                min: -2,
                max: 2,
                step: 1,
                disabled: controlsDisabled,
                error: draftValidation.fieldErrors.brightness,
                testId: 'slider-brightness',
                onChange: (val) => onChangeDraftField({ brightness: val }),
              })}

              {renderSliderRow({
                id: 'cam-contrast-slider',
                label: 'Contrast',
                value: draft.contrast,
                displayValue: formatSignedInt(draft.contrast),
                min: -2,
                max: 2,
                step: 1,
                disabled: controlsDisabled,
                error: draftValidation.fieldErrors.contrast,
                testId: 'slider-contrast',
                onChange: (val) => onChangeDraftField({ contrast: val }),
              })}

              {renderSliderRow({
                id: 'cam-saturation-slider',
                label: 'Saturation',
                value: draft.saturation,
                displayValue: formatSignedInt(draft.saturation),
                min: -2,
                max: 2,
                step: 1,
                disabled: controlsDisabled,
                error: draftValidation.fieldErrors.saturation,
                testId: 'slider-saturation',
                onChange: (val) => onChangeDraftField({ saturation: val }),
              })}
            </div>

            {/* Column 2: Exposure, Gain, Settling */}
            <div className="space-y-1 divide-y divide-slate-100 dark:divide-slate-800/80">
              {renderToggleRow({
                id: 'cam-ae-toggle',
                label: 'Auto Exposure (AEC)',
                description: 'Disabling forces AEC2 OFF and unlocks Manual Exposure index',
                checked: draft.auto_exposure,
                disabled: controlsDisabled,
                onLabel: 'Auto',
                offLabel: 'Manual',
                onChange: (next) => onChangeDraftField({ auto_exposure: next }),
                testId: 'toggle-auto-exposure',
              })}

              {renderToggleRow({
                id: 'cam-aec2-toggle',
                label: 'AEC2 (Additional Auto-Exposure)',
                description: 'Secondary sensor AE algorithm (only active when Auto Exposure is ON)',
                checked: draft.auto_exposure ? draft.aec2 : false,
                disabled: controlsDisabled || !draft.auto_exposure,
                onLabel: 'Enabled',
                offLabel: 'Disabled',
                onChange: (next) => onChangeDraftField({ aec2: next }),
                testId: 'toggle-aec2',
              })}

              {renderSliderRow({
                id: 'cam-ae-level-slider',
                label: 'AE Compensation',
                helper: draft.auto_exposure
                  ? 'Target exposure bias (-2 to +2)'
                  : 'Disabled while Manual Exposure is active',
                value: draft.ae_level,
                displayValue: formatSignedInt(draft.ae_level),
                min: -2,
                max: 2,
                step: 1,
                disabled: controlsDisabled || !draft.auto_exposure,
                error: draftValidation.fieldErrors.ae_level,
                testId: 'slider-ae-level',
                onChange: (val) => onChangeDraftField({ ae_level: val }),
              })}

              {renderSliderRow({
                id: 'cam-manual-exposure-slider',
                label: 'Manual Exposure (Sensor Index)',
                helper: 'Raw driver sensor index (0–1200), NOT milliseconds (retained when Auto AE is ON)',
                value: draft.manual_exposure,
                displayValue: `index ${draft.manual_exposure}`,
                min: 0,
                max: 1200,
                step: 1,
                disabled: controlsDisabled || draft.auto_exposure,
                error: draftValidation.fieldErrors.manual_exposure,
                testId: 'slider-manual-exposure',
                onChange: (val) => onChangeDraftField({ manual_exposure: val }),
              })}

              {renderToggleRow({
                id: 'cam-agc-toggle',
                label: 'Auto Gain (AGC)',
                description: 'When enabled, cap amplification with Gain Ceiling; when disabled, use Manual Gain index',
                checked: draft.auto_gain,
                disabled: controlsDisabled,
                onLabel: 'Auto',
                offLabel: 'Manual',
                onChange: (next) => onChangeDraftField({ auto_gain: next }),
                testId: 'toggle-auto-gain',
              })}

              <div className="py-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span
                      className={`text-sm font-medium block ${
                        controlsDisabled || !draft.auto_gain
                          ? 'text-slate-400 dark:text-slate-500'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      Gain Ceiling (Upper Limit)
                    </span>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Upper limit only — not measured gain · 32x initial recommendation
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Gain ceiling limit">
                  {GAIN_CEILING_OPTIONS.map((ceil: GainCeiling) => (
                    <button
                      key={ceil}
                      type="button"
                      disabled={controlsDisabled || !draft.auto_gain}
                      onClick={() => onChangeDraftField({ gain_ceiling: ceil })}
                      data-testid={`gain-ceiling-${ceil}x-btn`}
                      className={`py-1.5 rounded-md border text-xs font-mono font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        draft.gain_ceiling === ceil
                          ? 'bg-sky-600 border-sky-600 text-white'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {ceil}x
                    </button>
                  ))}
                </div>
              </div>

              {renderSliderRow({
                id: 'cam-manual-gain-slider',
                label: 'Manual Gain (Sensor Index)',
                helper: 'Raw driver sensor index (0–30), NOT multiplier or dB (retained when Auto Gain is ON)',
                value: draft.manual_gain,
                displayValue: `index ${draft.manual_gain}`,
                min: 0,
                max: 30,
                step: 1,
                disabled: controlsDisabled || draft.auto_gain,
                error: draftValidation.fieldErrors.manual_gain,
                testId: 'slider-manual-gain',
                onChange: (val) => onChangeDraftField({ manual_gain: val }),
              })}

              {renderSliderRow({
                id: 'cam-stabilization-slider',
                label: 'Stabilization Window',
                helper:
                  'Minimum frame-acquisition settling window while discarding stale frames — NOT shutter speed or total upload time',
                value: draft.stabilization_ms,
                displayValue: `${formatStabilizationSeconds(draft.stabilization_ms)} (${draft.stabilization_ms} ms)`,
                min: 500,
                max: 5000,
                step: 500,
                disabled: controlsDisabled,
                error: draftValidation.fieldErrors.stabilization_ms,
                testId: 'slider-stabilization-ms',
                onChange: (val) => onChangeDraftField({ stabilization_ms: val }),
              })}
            </div>
          </div>

          {/* Concise Tuning Guidance + Experimental Checklist */}
          <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0B0F17]/40 grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                <Info className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
                <span>Sensor Behavior Notes</span>
              </div>
              <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc pl-4">
                <li>Larger gain can amplify sensor noise; 32x ceiling is the initial recommendation.</li>
                <li>Longer exposure can blur moving pests inside the enclosure.</li>
                <li>Brightness and grayscale cannot create missing infrared illumination.</li>
                <li>
                  External 4 IR LEDs are powered and switched manually; GPIO4 Flash LED is never turned on
                  automatically.
                </li>
              </ul>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                <ClipboardList className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                <span>Controlled IR Comparison Checklist</span>
              </div>
              <ol className="space-y-1 text-slate-600 dark:text-slate-300 list-decimal pl-4">
                <li>Turn on all 4 external IR LEDs manually and verify illumination is stable in dark conditions.</li>
                <li>Place paper target at ~8 inches (20 cm) in the same fixed position across all trials.</li>
                <li>
                  Keep Auto Exposure &amp; Auto Gain ON; test Gain Ceilings 8x, 16x, 32x, 64x, 128x at AE +2
                  and 2.0 s settle.
                </li>
                <li>
                  Select the ceiling giving readable detail with acceptable noise, then compare 2.0 s vs 4.0 s
                  settling (save Manual controls for separate trials).
                </li>
              </ol>
            </div>
          </div>

          {/* Command Outcome / Test Capture Status Banners */}
          {(configOutcome.kind !== 'idle' || testCaptureTrial) && (
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              {configOutcome.kind !== 'idle' && (
                <div
                  role={configOutcome.kind === 'applied_saved' ? 'status' : 'alert'}
                  data-testid="camera-config-outcome-banner"
                  className={`rounded-lg border px-3.5 py-2.5 flex items-start gap-2.5 ${
                    configOutcome.kind === 'applied_saved'
                      ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                      : configOutcome.kind === 'pending'
                        ? 'border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200'
                        : configOutcome.kind === 'unconfirmed_timeout' || configOutcome.kind === 'cancelled'
                          ? 'border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                          : 'border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  {configOutcome.kind === 'pending' ? (
                    <Loader2 className="w-4 h-4 shrink-0 mt-0.5 animate-spin" aria-hidden="true" />
                  ) : configOutcome.kind === 'applied_saved' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <span className="font-semibold">{outcomeBadge.label}: </span>
                    <span>{configOutcome.message}</span>
                  </div>
                </div>
              )}

              {testCaptureTrial && testCaptureTrial.message && (
                <div
                  role={testCaptureTrial.status === 'verified' ? 'status' : 'alert'}
                  data-testid="test-capture-trial-banner"
                  className={`rounded-lg border px-3.5 py-2.5 flex items-start gap-2.5 ${
                    testCaptureTrial.status === 'verified'
                      ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                      : isTestCaptureInFlight
                        ? 'border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200'
                        : testCaptureTrial.status === 'unverified_profile' || testCaptureTrial.status === 'timeout'
                          ? 'border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                          : 'border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  {isTestCaptureInFlight ? (
                    <Loader2 className="w-4 h-4 shrink-0 mt-0.5 animate-spin" aria-hidden="true" />
                  ) : testCaptureTrial.status === 'verified' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <span className="font-semibold">Test Capture Trial: </span>
                    <span>{testCaptureTrial.message}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Action Footer: Separate Apply & Save vs Take Test Capture */}
          <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
              {!draftValidation.valid ? (
                <p className="text-rose-600 dark:text-rose-400 font-medium">
                  {draftValidation.errors[0]}
                </p>
              ) : (
                <p>
                  Confirm external 4 IR LEDs are manually turned ON and stable before capturing. Flash LED
                  (GPIO4) is untouched.
                </p>
              )}
              {(capabilities.cameraConfigDisableReason || capabilities.testCaptureDisableReason) && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  {!capabilities.canApplyCameraConfig
                    ? capabilities.cameraConfigDisableReason
                    : capabilities.testCaptureDisableReason}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={isApplyingConfig || !capabilities.canApplyCameraConfig}
                title={capabilities.cameraConfigDisableReason ?? undefined}
                onClick={onApplyAndSave}
                data-testid="apply-save-camera-btn"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                {isApplyingConfig ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Applying...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Apply &amp; Save</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={isTestCaptureInFlight || !capabilities.canTakeTestCapture}
                title={capabilities.testCaptureDisableReason ?? undefined}
                onClick={onTakeTestCapture}
                data-testid="take-test-capture-btn"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                {isTestCaptureInFlight ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Capturing Trial...</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Take Test Capture</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Side-by-Side Raw JPEG Comparison & Download */}
      <section
        aria-labelledby="camera-compare-heading"
        data-testid="camera-compare-section"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="camera-compare-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Side-by-Side Test Capture Comparison
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Unmodified raw JPEGs from existing /enclosure_logs records — no CSS filters, synthetic scoring, or
              extra Firebase copies
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {imageLogs.length} image {imageLogs.length === 1 ? 'record' : 'records'} in buffer
          </span>
        </div>

        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
          {renderCompareSlot('Comparison Frame A', compareLeftLog, 'A')}
          {renderCompareSlot('Comparison Frame B', compareRightLog, 'B')}
        </div>
      </section>
    </div>
  );
}
