import {
  Camera,
  Activity,
  Flashlight,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Eye,
} from 'lucide-react';
import {
  type DeviceControlState,
  type EnclosureLog,
  type RemoteCommandKey,
} from '../utils/telemetry';
import type { HardwareCapabilities } from '../utils/diagnostics';

export interface CommandFeedback {
  type: 'acknowledged' | 'timeout' | 'error';
  message: string;
  stuckCommand?: RemoteCommandKey;
  previewLogId?: string;
}

interface RemoteControlPanelProps {
  control: DeviceControlState;
  capabilities: HardwareCapabilities;
  isUpdatingFlash: boolean;
  timedOutCommand: RemoteCommandKey | null;
  commandFeedback: CommandFeedback | null;
  previewLog?: EnclosureLog | null;
  onToggleFlash: () => void;
  onCaptureNow: () => void;
  onReadSensorNow: () => void;
  onPreviewCapture?: (log: EnclosureLog) => void;
  onResetStuckCommand: (command: RemoteCommandKey) => void;
}

export function RemoteControlPanel({
  control,
  capabilities,
  isUpdatingFlash,
  timedOutCommand,
  commandFeedback,
  previewLog = null,
  onToggleFlash,
  onCaptureNow,
  onReadSensorNow,
  onPreviewCapture,
  onResetStuckCommand,
}: RemoteControlPanelProps) {
  const isCaptureWaiting = control.capture_now && timedOutCommand !== 'capture_now';
  const isReadWaiting = control.read_sensor_now && timedOutCommand !== 'read_sensor_now';

  const canFlash = capabilities.canFlash;
  const canManualCapture = capabilities.canManualCapture;
  const canProbeSweep = capabilities.canProbeSweep;

  return (
    <section
      id="controls-section"
      aria-labelledby="controls-heading"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h2
            id="controls-heading"
            className="text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            Hardware Controls
          </h2>
          {capabilities.lockReason && (
            <span
              data-testid="controls-lock-badge"
              className="text-xs text-slate-500 dark:text-slate-400"
            >
              {capabilities.lockReason}
            </span>
          )}
        </div>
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

      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800">
        {/* Control 1: Flash LED Toggle */}
        <div className="px-4 py-6 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Flashlight className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
              <span className="truncate">Flash LED</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              State:{' '}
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

        {/* Control 2: Capture Image Now */}
        <div className="px-3.5 py-6 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Camera className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
              <span className="truncate">Manual Capture</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              ESP32-CAM frame
            </p>
          </div>

          <button
            type="button"
            onClick={onCaptureNow}
            disabled={isCaptureWaiting || !canManualCapture}
            title={capabilities.captureDisableReason ?? undefined}
            data-testid="capture-now-btn"
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:opacity-45 disabled:cursor-not-allowed ${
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
                <span>Capture Now</span>
              </>
            )}
          </button>
        </div>

        {/* Control 3: Read Corrosion Sensor */}
        <div className="px-3.5 py-6 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Activity className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
              <span className="truncate">Probe Sweep</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              Sample INA219
            </p>
          </div>

          <button
            type="button"
            onClick={onReadSensorNow}
            disabled={isReadWaiting || !canProbeSweep}
            title={capabilities.probeSweepDisableReason ?? undefined}
            data-testid="read-sensor-btn"
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:opacity-45 disabled:cursor-not-allowed ${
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
                <span>Read Sensor</span>
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
