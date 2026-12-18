import { memo, useMemo, useState } from 'react';
import {
  Camera,
  Activity,
  Eye,
  Download,
  ShieldAlert,
  CheckCircle2,
  ImageOff,
} from 'lucide-react';
import {
  type EnclosureLog,
  type MotionFilter,
  filterEnclosureLogs,
  formatTimestamp,
  getCorrosionStatus,
  getLogTrigger,
  formatImageSrc,
  buildTelemetryCsv,
  normalizeUnixTimestampMs,
  isLogProbeValid,
} from '../utils/telemetry';
import { formatPresetLabel, formatStabilizationSeconds } from '../utils/cameraTuning';

interface TelemetryLogTableProps {
  logs: EnclosureLog[];
  isHistoricalStale?: boolean;
  onPreviewLog: (log: EnclosureLog) => void;
}

export const TelemetryLogTable = memo(function TelemetryLogTable({
  logs,
  isHistoricalStale = false,
  onPreviewLog,
}: TelemetryLogTableProps) {
  const [filter, setFilter] = useState<MotionFilter>('all');

  const orderedDescending = useMemo(
    () =>
      [...logs].sort(
        (a, b) => normalizeUnixTimestampMs(b.timestamp) - normalizeUnixTimestampMs(a.timestamp)
      ),
    [logs]
  );
  const filteredLogs = useMemo(
    () => filterEnclosureLogs(orderedDescending, filter),
    [orderedDescending, filter]
  );

  const motionCount = useMemo(
    () => logs.filter((l) => getLogTrigger(l) === 'motion').length,
    [logs]
  );
  const manualCount = useMemo(
    () => logs.filter((l) => getLogTrigger(l) === 'manual').length,
    [logs]
  );
  const probeSweepCount = useMemo(
    () => logs.filter((l) => getLogTrigger(l) === 'probe_sweep').length,
    [logs]
  );
  const scheduledCount = logs.length - motionCount - manualCount - probeSweepCount;

  const handleExportCsv = () => {
    const csv = buildTelemetryCsv(filteredLogs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'enclosure-telemetry-logs.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <section
      id="telemetry-section"
      aria-labelledby="telemetry-heading"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2
            id="telemetry-heading"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Telemetry Log
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Latest {logs.length} entries from /enclosure_logs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Filter telemetry logs"
            className="inline-flex flex-wrap items-center gap-0.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              All ({logs.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('motion')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === 'motion'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Motion ({motionCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('manual')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === 'manual'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Manual ({manualCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('probe_sweep')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === 'probe_sweep'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Probe Sweep ({probeSweepCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('scheduled')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === 'scheduled'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Scheduled ({scheduledCount})
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      <div className="max-h-[440px] overflow-auto">
        {filteredLogs.length > 0 ? (
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#0F1623] border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <tr>
                <th scope="col" className="py-3 px-5">
                  Timestamp
                </th>
                <th scope="col" className="py-3 px-4">
                  Event / Trigger
                </th>
                <th scope="col" className="py-3 px-4 text-right">
                  Resistance (Ω)
                </th>
                <th scope="col" className="py-3 px-4 text-right">
                  Corrosion Drift (%)
                </th>
                <th scope="col" className="py-3 px-4">
                  Camera Profile
                </th>
                <th scope="col" className="py-3 px-5 text-right">
                  Capture
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-sm">
              {filteredLogs.map((log) => {
                const time = formatTimestamp(log.timestamp);
                const trigger = getLogTrigger(log);
                const validResistance = isLogProbeValid(log);
                const driftStatus = validResistance
                  ? getCorrosionStatus(log.corrosion_drift_pct)
                  : null;
                const hasImage = Boolean(formatImageSrc(log.image));

                return (
                  <tr
                    key={log.id}
                    data-testid="telemetry-log-row"
                    className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-5 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {time.full}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium border ${
                          trigger === 'manual'
                            ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70'
                            : trigger === 'probe_sweep'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
                              : trigger === 'motion'
                                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
                                : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {trigger === 'manual' ? (
                          <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : trigger === 'probe_sweep' ? (
                          <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : trigger === 'motion' ? (
                          <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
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
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {validResistance ? (
                        `${log.resistance_ohms.toFixed(3)} Ω`
                      ) : (
                        <span className="text-rose-600 dark:text-rose-400">Unavailable</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      {validResistance && driftStatus ? (
                        <>
                          <span
                            className={`font-semibold ${
                              driftStatus.level === 'critical'
                                ? 'text-rose-600 dark:text-rose-400'
                                : driftStatus.level === 'warning'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {log.corrosion_drift_pct.toFixed(2)}%
                          </span>
                          <span className="ml-1.5 text-slate-400 dark:text-slate-500">
                            · {driftStatus.label}
                          </span>
                        </>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      {log.camera_settings ? (
                        <div className="font-mono tabular-nums space-y-0.5">
                          <div className="text-slate-800 dark:text-slate-200 font-medium">
                            {formatPresetLabel(log.camera_settings.preset)} ·{' '}
                            {log.camera_settings.grayscale ? 'Gray' : 'Color'} ·{' '}
                            {log.camera_settings.auto_exposure
                              ? `AE ${log.camera_settings.ae_level >= 0 ? `+${log.camera_settings.ae_level}` : log.camera_settings.ae_level}`
                              : `Exp ${log.camera_settings.manual_exposure}`}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {log.camera_settings.auto_gain
                              ? `<=${log.camera_settings.gain_ceiling}x`
                              : `Gain ${log.camera_settings.manual_gain}`}{' '}
                            · {formatStabilizationSeconds(log.camera_settings.stabilization_ms)}
                            {log.width && log.height ? ` · ${log.width}×${log.height}` : ''}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">
                          {hasImage ? 'Settings not recorded' : '—'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      {hasImage ? (
                        <button
                          type="button"
                          onClick={() => onPreviewLog(log)}
                          aria-label={`Preview capture from ${time.full}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/40 hover:border-sky-300 dark:hover:border-sky-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Preview</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-slate-400 dark:text-slate-500">
                          <ImageOff className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>No Image</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="py-14 px-6 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              No telemetry entries recorded
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {logs.length === 0
                ? 'Listening for incoming sensor payloads on /enclosure_logs.'
                : 'Try switching the trigger filter to view all logged intervals.'}
            </p>
          </div>
        )}
      </div>
    </section>
  );
});
