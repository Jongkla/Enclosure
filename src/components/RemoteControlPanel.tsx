import {
  Camera,
  Activity,
  Flashlight,
  Crosshair,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  X,
  Eye,
} from 'lucide-react';
import {
  BASELINE_SAMPLE_TARGET,
  type CalibrationStatus,
  type ConnectionStatus,
  type DeviceControlState,
  type EnclosureLog,
  type RemoteCommandKey,
} from '../utils/telemetry';
import type { CalibrationNotice } from './CorrosionMonitor';
import type { HardwareCapabilities } from '../utils/diagnostics';

export interface CommandFeedback {
  type: 'acknowledged' | 'timeout' | 'error';
  message: string;
  stuckCommand?: RemoteCommandKey;
  previewLogId?: string;
}

interface RemoteControlPanelProps {
  control: DeviceControlState;
  connectionStatus: ConnectionStatus;
  capabilities: HardwareCapabilities;
  isUpdatingFlash: boolean;
  isProbeDisconnected: boolean;
  timedOutCommand: RemoteCommandKey | null;
  commandFeedback: CommandFeedback | null;
  previewLog?: EnclosureLog | null;
  calibrationStatus: CalibrationStatus;
  calibrationProgress: number;
  calibrationNotice: CalibrationNotice | null;
  onToggleFlash: () => void;
  onCaptureNow: () => void;
  onReadSensorNow: () => void;
  onCalibrateBaseline: () => void;
  onCancelCalibration: () => void;
  onPreviewCapture?: (log: EnclosureLog) => void;
  onResetStuckCommand: (command: RemoteCommandKey) => void;
}

export function RemoteControlPanel({
  control,
  connectionStatus,
  capabilities,
  isUpdatingFlash,
  isProbeDisconnected,
  timedOutCommand,
  commandFeedback,
  previewLog = null,
  calibrationStatus,
  calibrationProgress,
  calibrationNotice,
  onToggleFlash,
  onCaptureNow,
  onReadSensorNow,
  onCalibrateBaseline,
  onCancelCalibration,
  onPreviewCapture,
  onResetStuckCommand,
}: RemoteControlPanelProps) {
  const isCaptureWaiting = control.capture_now && timedOutCommand !== 'capture_now';
  const isReadWaiting = control.read_sensor_now && timedOutCommand !== 'read_sensor_now';
  const isCalibrationCollecting = calibrationStatus === 'collecting';
  const isCalibrationSaving = calibrationStatus === 'saving';
  const isCalibrationActive = isCalibrationCollecting || isCalibrationSaving;

  const canFlash = capabilities.canFlash;
  const canManualCapture = capabilities.canManualCapture;
  const canProbeSweep = capabilities.canProbeSweep;
  const canCalibrate = capabilities.canCalibrate && !isProbeDisconnected;

  return (
    <section
      id="controls-section"
      aria-labelledby="controls-heading"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="controls-heading"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Remote Hardware Control
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            ESP32 actuator &amp; sensor triggers synced with /device_control · 5-reading website calibration
          </p>
        </div>

        {capabilities.lockReason ? (
          <span
            data-testid="controls-lock-badge"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border ${
              capabilities.status === 'checking' || capabilities.status === 'waiting_verification'
                ? 'border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                : capabilities.diagnosticsComplete && !capabilities.controlsReady
                  ? 'border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                  : 'border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{capabilities.lockReason}</span>
          </span>
        ) : connectionStatus === 'offline' ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Device offline / waiting for fresh heartbeat</span>
          </span>
        ) : null}
      </div>

      {commandFeedback && (
        <div
          role={commandFeedback.type === 'acknowledged' ? 'status' : 'alert'}
          data-testid="command-feedback-banner"
          className={`px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 text-xs ${
            commandFeedback.type === 'acknowledged'
              ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
              : 'border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {commandFeedback.type === 'acknowledged' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{commandFeedback.message}</span>
          </div>

          <div className="flex items-center gap-2">
            {previewLog && onPreviewCapture && (
              <button
                type="button"
                onClick={() => onPreviewCapture(previewLog)}
                data-testid="preview-manual-capture-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 font-medium cursor-pointer whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Preview Capture</span>
              </button>
            )}

            {commandFeedback.stuckCommand && capabilities.firebaseConnected && capabilities.heartbeatFresh && (
              <button
                type="button"
                onClick={() => onResetStuckCommand(commandFeedback.stuckCommand!)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/60 font-medium cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset Stuck Command</span>
              </button>
            )}
          </div>
        </div>
      )}

      {calibrationNotice && (
        <div
          role={calibrationNotice.type === 'success' ? 'status' : 'alert'}
          data-testid="calibration-feedback-banner"
          className={`px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 text-xs ${
            calibrationNotice.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
              : 'border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {calibrationNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{calibrationNotice.message}</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        {/* Control 1: Flash LED Toggle */}
        <div className="p-5 flex flex-col justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Flashlight className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
              <span>Flash LED</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              GPIO 4 illumination:{' '}
              <span
                data-testid="flash-state-label"
                className={`font-mono font-semibold ${
                  control.flash
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {control.flash ? 'ON' : 'OFF'}
              </span>
            </p>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-slate-400 dark:text-slate-500">
              {canFlash ? 'Toggle output' : 'Locked until controls_ready'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={control.flash}
              aria-label="Toggle Flash LED"
              disabled={isUpdatingFlash || !canFlash}
              title={capabilities.lockReason ?? undefined}
              onClick={onToggleFlash}
              data-testid="flash-led-switch"
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                control.flash
                  ? 'bg-amber-500 border-amber-600 dark:bg-amber-500 dark:border-amber-400'
                  : 'bg-slate-200 border-slate-300 dark:bg-slate-700 dark:border-slate-600'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                  control.flash ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Control 2: Capture Image Now */}
        <div className="p-5 flex flex-col justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Camera className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
              <span>Manual Capture</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {capabilities.captureDisableReason ?? 'Request immediate ESP32-CAM frame'}
            </p>
          </div>

          <button
            type="button"
            onClick={onCaptureNow}
            disabled={isCaptureWaiting || !canManualCapture}
            title={capabilities.captureDisableReason ?? undefined}
            data-testid="capture-now-btn"
            className={`w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:opacity-45 disabled:cursor-not-allowed ${
              isCaptureWaiting
                ? 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70 cursor-wait'
                : 'bg-sky-600 hover:bg-sky-700 text-white border border-transparent cursor-pointer'
            }`}
          >
            {isCaptureWaiting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Capturing...</span>
              </>
            ) : (
              <>
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Capture Image Now</span>
              </>
            )}
          </button>
        </div>

        {/* Control 3: Read Corrosion Sensor */}
        <div className="p-5 flex flex-col justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Activity className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
              <span>Probe Sweep</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {capabilities.probeSweepDisableReason ??
                'Sample INA219 copper corrosion sensor now (also retries startup check)'}
            </p>
          </div>

          <button
            type="button"
            onClick={onReadSensorNow}
            disabled={isReadWaiting || !canProbeSweep}
            title={capabilities.probeSweepDisableReason ?? undefined}
            data-testid="read-sensor-btn"
            className={`w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:opacity-45 disabled:cursor-not-allowed ${
              isReadWaiting
                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70 cursor-wait'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 cursor-pointer'
            }`}
          >
            {isReadWaiting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Reading...</span>
              </>
            ) : (
              <>
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Read Corrosion Sensor</span>
              </>
            )}
          </button>
        </div>

        {/* Control 4: Calibrate Baseline (Website-Managed 5-Reading Average) */}
        <div className="p-5 flex flex-col justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Crosshair className="w-4 h-4 text-indigo-500 shrink-0" aria-hidden="true" />
              <span>Baseline Calibration</span>
            </div>
            <p
              data-testid="remote-calibration-progress"
              className={`text-xs mt-1 font-mono tabular-nums ${
                isCalibrationActive
                  ? 'text-sky-600 dark:text-sky-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isCalibrationSaving
                ? `Saving ${BASELINE_SAMPLE_TARGET}/${BASELINE_SAMPLE_TARGET} readings...`
                : isCalibrationCollecting
                  ? `Collecting ${calibrationProgress}/${BASELINE_SAMPLE_TARGET} readings`
                  : '5-sample uncorroded R₀'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCalibrateBaseline}
              disabled={isCalibrationActive || !canCalibrate}
              title={capabilities.calibrationDisableReason ?? undefined}
              data-testid="calibrate-control-btn"
              className={`flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:opacity-45 disabled:cursor-not-allowed ${
                isCalibrationActive
                  ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70 cursor-wait'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 cursor-pointer'
              }`}
            >
              {isCalibrationActive ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>
                    {isCalibrationSaving
                      ? 'Saving...'
                      : `Calibrating (${calibrationProgress}/${BASELINE_SAMPLE_TARGET})`}
                  </span>
                </>
              ) : (
                <>
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Calibrate Baseline</span>
                </>
              )}
            </button>
            {isCalibrationCollecting && (
              <button
                type="button"
                onClick={onCancelCalibration}
                data-testid="remote-cancel-calibration-btn"
                aria-label="Cancel baseline calibration"
                className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-medium border border-rose-200 dark:border-rose-800/70 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 text-rose-700 dark:text-rose-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cancel</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
