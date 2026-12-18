import { memo, useState, useEffect } from 'react';
import { Camera, CameraOff, Maximize2, ShieldAlert, CheckCircle2, Clock } from 'lucide-react';
import {
  type EnclosureLog,
  formatImageSrc,
  formatTimestamp,
  getCorrosionStatus,
  getLogTrigger,
  isLogProbeValid,
} from '../utils/telemetry';

interface LatestCaptureCardProps {
  latestLog: EnclosureLog | null;
  isHistoricalStale?: boolean;
  onExpandImage: (log: EnclosureLog) => void;
}

export const LatestCaptureCard = memo(function LatestCaptureCard({
  latestLog,
  isHistoricalStale = false,
  onExpandImage,
}: LatestCaptureCardProps) {
  const [imageFailed, setImageFailed] = useState(false);

  const imageSrc = latestLog ? formatImageSrc(latestLog.image) : null;

  useEffect(() => {
    setImageFailed(false);
  }, [imageSrc]);

  const formattedTime = latestLog ? formatTimestamp(latestLog.timestamp) : null;
  const trigger = latestLog ? getLogTrigger(latestLog) : null;
  const hasValidResistance = latestLog ? isLogProbeValid(latestLog) : false;
  const corrosion =
    latestLog && hasValidResistance ? getCorrosionStatus(latestLog.corrosion_drift_pct) : null;
  const showImage = Boolean(imageSrc && !imageFailed);

  return (
    <section
      id="capture-section"
      aria-labelledby="capture-heading"
      className="h-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden flex flex-col"
    >
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="capture-heading"
            className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
          >
            Latest Visual Capture
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            ESP32-CAM · RCWL-0516
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
          {latestLog && trigger ? (
            <span
              data-testid="latest-motion-badge"
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${
                trigger === 'manual'
                  ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70'
                  : trigger === 'motion'
                    ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
              }`}
            >
              {trigger === 'manual' ? (
                <Camera className="w-3 h-3" aria-hidden="true" />
              ) : trigger === 'motion' ? (
                <ShieldAlert className="w-3 h-3" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              )}
              <span>
                {trigger === 'manual'
                  ? 'Manual Capture'
                  : trigger === 'motion'
                    ? 'Motion Detected'
                    : 'Scheduled Check'}
              </span>
            </span>
          ) : (
            <span
              data-testid="latest-motion-badge"
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0"
            >
              <Clock className="w-3 h-3" aria-hidden="true" />
              <span>Standby</span>
            </span>
          )}
        </div>
      </div>

      <div className="px-3.5 py-3 flex-1 flex flex-col justify-between gap-2">
        <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B0F17]">
          {showImage && imageSrc ? (
            <>
              <img
                key={latestLog?.id ?? imageSrc}
                src={imageSrc}
                alt={
                  latestLog?.motion
                    ? 'Interior enclosure capture showing motion-triggered pest inspection frame'
                    : 'Interior enclosure capture during scheduled diagnostic check'
                }
                referrerPolicy="no-referrer"
                onError={() => setImageFailed(true)}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 via-black/30 to-transparent pointer-events-none" />
              <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                <div className="text-[11px] font-mono tabular-nums text-white/95">
                  {formattedTime?.full}
                </div>
                {latestLog && (
                  <button
                    type="button"
                    onClick={() => onExpandImage(latestLog)}
                    aria-label="Expand latest visual capture"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900/80 hover:bg-slate-900 text-white text-xs font-medium border border-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
                  >
                    <Maximize2 className="w-3 h-3" aria-hidden="true" />
                    <span>Inspect Frame</span>
                  </button>
                )}
              </div>
            </>
          ) : (
            <div
              data-testid="capture-fallback-placeholder"
              className="w-full h-full flex flex-col items-center justify-center p-5 text-center"
            >
              <div className="w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 flex items-center justify-center text-slate-400 dark:text-slate-500 mb-2.5">
                <CameraOff className="w-5 h-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No visual capture available yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                {latestLog
                  ? 'Latest telemetry entry contains probe measurements without an attached JPEG frame.'
                  : 'Waiting for incoming JPEG frames or image URLs on /enclosure_logs.'}
              </p>
            </div>
          )}
        </div>

        <dl className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px]">
          <div className="min-w-0">
            <dt className="text-slate-500 dark:text-slate-400">Capture Time</dt>
            <dd
              data-testid="latest-timestamp"
              className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap"
            >
              {formattedTime ? formattedTime.full : 'Awaiting log'}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-slate-500 dark:text-slate-400">Trigger</dt>
            <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
              {trigger === 'manual'
                ? 'Manual Capture'
                : trigger === 'motion'
                  ? 'RCWL-0516 Radar'
                  : trigger === 'scheduled'
                    ? 'Scheduled Check'
                    : '—'}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-slate-500 dark:text-slate-400">Probe State</dt>
            <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
              {latestLog && hasValidResistance && corrosion
                ? `${latestLog.resistance_ohms.toFixed(3)} Ω · ${
                    corrosion.level === 'critical'
                      ? 'Critical'
                      : corrosion.level === 'warning'
                        ? 'Warning'
                        : 'Normal'
                  }`
                : latestLog
                  ? 'Unavailable'
                  : '—'}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
});
