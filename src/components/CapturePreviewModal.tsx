import { useEffect, useState } from 'react';
import { X, Camera, CameraOff, ShieldAlert, CheckCircle2, Activity } from 'lucide-react';
import {
  type EnclosureLog,
  formatImageSrc,
  formatTimestamp,
  getCorrosionStatus,
  getLogTrigger,
  isLogProbeValid,
} from '../utils/telemetry';

interface CapturePreviewModalProps {
  log: EnclosureLog | null;
  onClose: () => void;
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
        className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h3
              id="modal-capture-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Enclosure Capture Inspection
            </h3>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
              {time.full} · Entry {log.id}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close capture preview"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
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
                className="w-full h-full object-cover"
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
        </div>
      </div>
    </div>
  );
}
