import { Camera, Activity, Flashlight, Loader2 } from 'lucide-react';
import type { DeviceControlState } from '../utils/telemetry';

interface RemoteControlPanelProps {
  control: DeviceControlState;
  isUpdatingFlash: boolean;
  onToggleFlash: () => void;
  onCaptureNow: () => void;
  onReadSensorNow: () => void;
}

export function RemoteControlPanel({
  control,
  isUpdatingFlash,
  onToggleFlash,
  onCaptureNow,
  onReadSensorNow,
}: RemoteControlPanelProps) {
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
            Bidirectional actuator and sensor triggers synced with /device_control
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800">
        {/* Control 1: Flash LED Toggle */}
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Flashlight className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
              <span>Flash LED</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Enclosure illumination:{' '}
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
            disabled={isUpdatingFlash}
            onClick={onToggleFlash}
            data-testid="flash-led-switch"
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:opacity-60 ${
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
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Camera className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
              <span>Manual Capture</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Request immediate ESP32-CAM frame
            </p>
          </div>

          <button
            type="button"
            onClick={onCaptureNow}
            disabled={control.capture_now}
            data-testid="capture-now-btn"
            className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
              control.capture_now
                ? 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70 cursor-wait'
                : 'bg-sky-600 hover:bg-sky-700 text-white border border-transparent cursor-pointer'
            }`}
          >
            {control.capture_now ? (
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
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Activity className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
              <span>Probe Sweep</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Sample copper ER resistance now
            </p>
          </div>

          <button
            type="button"
            onClick={onReadSensorNow}
            disabled={control.read_sensor_now}
            data-testid="read-sensor-btn"
            className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
              control.read_sensor_now
                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70 cursor-wait'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 cursor-pointer'
            }`}
          >
            {control.read_sensor_now ? (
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
      </div>
    </section>
  );
}
