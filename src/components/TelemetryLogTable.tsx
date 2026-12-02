import { useMemo, useState } from 'react';
import { Eye, Download, ShieldAlert, CheckCircle2, ImageOff } from 'lucide-react';
import {
  type EnclosureLog,
  type MotionFilter,
  filterEnclosureLogs,
  formatTimestamp,
  getCorrosionStatus,
  formatImageSrc,
  buildTelemetryCsv,
  normalizeUnixTimestampMs,
} from '../utils/telemetry';

interface TelemetryLogTableProps {
  logs: EnclosureLog[];
  onPreviewLog: (log: EnclosureLog) => void;
}

export function TelemetryLogTable({ logs, onPreviewLog }: TelemetryLogTableProps) {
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

  const motionCount = useMemo(() => logs.filter((l) => l.motion).length, [logs]);
  const scheduledCount = logs.length - motionCount;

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
            Motion Intrusion &amp; Telemetry Log
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Latest {logs.length} synchronized entries from /enclosure_logs (newest first)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Filter telemetry logs"
            className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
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
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#0F1623] border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <tr>
                <th scope="col" className="py-3 px-5">
                  Timestamp
                </th>
                <th scope="col" className="py-3 px-4">
                  Motion Trigger (RCWL-0516)
                </th>
                <th scope="col" className="py-3 px-4 text-right">
                  Resistance (Ω)
                </th>
                <th scope="col" className="py-3 px-4 text-right">
                  Corrosion Drift (%)
                </th>
                <th scope="col" className="py-3 px-5 text-right">
                  Capture
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-sm">
              {filteredLogs.map((log) => {
                const time = formatTimestamp(log.timestamp);
                const driftStatus = getCorrosionStatus(log.corrosion_drift_pct);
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
                          log.motion
                            ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
                            : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {log.motion ? (
                          <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                        )}
                        <span>{log.motion ? 'Motion Detected' : 'Scheduled Check'}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {log.resistance_ohms.toFixed(3)} Ω
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap">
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
}
