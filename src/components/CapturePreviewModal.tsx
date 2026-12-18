import { useEffect, useState } from 'react';
import { X, Camera, CameraOff, ShieldAlert, CheckCircle2, Activity, Download } from 'lucide-react';
import {
  type EnclosureLog,
  formatImageSrc,
  formatTimestamp,
  getCorrosionStatus,
  getLogTrigger,
  isLogProbeValid,
} from '../utils/telemetry';
import { formatPresetLabel, formatStabilizationSeconds } from '../utils/cameraTuning';
import { formatBytes } from '../utils/diagnostics';

interface CapturePreviewModalProps {
  log: EnclosureLog | null;
  onClose: () => void;
}

function formatSigned(val: number): string {
  return val > 0 ? `+${val}` : String(val);
}

export function CapturePreviewModal({ log, onClose }: CapturePreviewModalProps) {
  useEffect(() => {
    if (!log) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [log, onClose]);

  const [imageFailed, setImageFailed] = useState(false);
  const imageSrc = log ? formatImageSrc(log.image) : null;

  useEffect(() => {
    setImageFailed(false);
  }, [imageSrc]);

  if (!log) {
    return null;
  }

  const time = formatTimestamp(log.timestamp);
  const trigger = getLogTrigger(log);
  const validProbe = isLogProbeValid(log);
  const corrosion = validProbe ? getCorrosionStatus(log.corrosion_drift_pct) : null;
  const showImage = Boolean(imageSrc && !imageFailed);
  const settings = log.camera_settings ?? null;

  const handleDownloadOriginalJpeg = () => {
    if (!imageSrc) return;
    const link = document.createElement('a');
    link.href = imageSrc;
    const fileId = (log.capture_id ?? log.id).replace(/[^a-zA-Z0-9_-]/g, '_');
    link.download = `enclosureguard-${fileId}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-capture-title"
      data-testid="capture-preview-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3
              id="modal-capture-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Enclosure Capture Inspection
            </h3>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {time.full} · Entry {log.capture_id ?? log.id}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {showImage && (
              <button
                type="button"
                onClick={handleDownloadOriginalJpeg}
                data-testid="modal-download-original-jpeg-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-950/70 text-xs font-medium text-sky-700 dark:text-sky-300 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download Original JPEG</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close capture preview"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="aspect-[4/3] w-full rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B0F17] flex items-center justify-center">
            {showImage && imageSrc ? (
              <img
                key={log.id}
                src={imageSrc}
                alt={`Captured frame at ${time.full}`}
                referrerPolicy="no-referrer"
                onError={() => setImageFailed(true)}
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-center p-6">
                <CameraOff className="w-8 h-8 text-slate-400 mx-auto mb-2" aria-hidden="true" />
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {imageFailed
                    ? 'Unable to load capture image from storage URL'
                    : 'No image payload stored for this entry'}
                </p>
              </div>
            )}
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Capture Trigger</dt>
              <dd className="mt-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md font-medium border ${
                    trigger === 'manual'
                      ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70'
                      : trigger === 'probe_sweep'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
                        : trigger === 'motion'
                          ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
                  }`}
                >
                  {trigger === 'manual' ? (
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : trigger === 'probe_sweep' ? (
                    <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : trigger === 'motion' ? (
                    <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {trigger === 'manual'
                      ? 'Manual Capture'
                      : trigger === 'probe_sweep'
                        ? 'Probe Sweep'
                        : trigger === 'motion'
                          ? 'Motion Detected'
                          : 'Scheduled Check'}
                  </span>
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Probe Resistance</dt>
              <dd className="mt-1.5 text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {validProbe ? `${log.resistance_ohms.toFixed(3)} Ω` : 'Unavailable'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Corrosion Drift (ΔR / R₀)</dt>
              <dd className="mt-1.5 text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {validProbe && corrosion
                  ? `${log.corrosion_drift_pct.toFixed(2)}% · ${corrosion.label}`
                  : '—'}
              </dd>
            </div>
          </dl>

          {/* Camera Profile & Image Metadata */}
          <div
            data-testid="modal-camera-metadata"
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/60 p-3.5 text-xs space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Camera Profile &amp; JPEG Metadata
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {log.width && log.height ? `${log.width} × ${log.height}` : 'Dimensions not recorded'}
                {log.jpeg_bytes !== undefined && log.jpeg_bytes !== null
                  ? ` · ${formatBytes(log.jpeg_bytes)}`
                  : ''}
                {log.camera_settings_applied !== undefined && log.camera_settings_applied !== null
                  ? ` · Applied: ${log.camera_settings_applied ? 'true' : 'false'}`
                  : ''}
              </span>
            </div>

            {settings ? (
              <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 font-mono tabular-nums">
                <div>
                  <dt className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Preset &amp; Mode</dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {formatPresetLabel(settings.preset)} · {settings.grayscale ? 'Grayscale' : 'Color'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    Bright / Contrast / Sat
                  </dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {formatSigned(settings.brightness)} / {formatSigned(settings.contrast)} /{' '}
                    {formatSigned(settings.saturation)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-sans text-slate-500 dark:text-slate-400">White Balance</dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {settings.white_balance ? 'Enabled' : 'Disabled'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Exposure</dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {settings.auto_exposure
                      ? `Auto · AEC2 ${settings.aec2 ? 'ON' : 'OFF'} · AE ${formatSigned(settings.ae_level)}`
                      : `Manual idx ${settings.manual_exposure}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Gain</dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {settings.auto_gain
                      ? `Auto <=${settings.gain_ceiling}x`
                      : `Manual idx ${settings.manual_gain}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    Stabilization Window
                  </dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {formatStabilizationSeconds(settings.stabilization_ms)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-slate-500 dark:text-slate-400 font-medium">
                Settings not recorded
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
