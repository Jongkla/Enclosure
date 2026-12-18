import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  type BrowserHandshakeState,
  type CameraDecodeStatus,
  type DecodedDiagnosticImage,
  type DeviceHealthData,
  type DiagnosticProgressInfo,
  type HardwareCapabilities,
  type HeartbeatFreshness,
} from '../utils/diagnostics';
import {
  type DiagnosticLogEntry,
  buildDiagnosticLogCsv,
} from '../utils/diagnosticLogs';
import { formatTimestamp } from '../utils/telemetry';
import { SystemDiagnosticsCard } from './SystemDiagnosticsCard';

interface DiagnosticsTabProps {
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
  diagnosticLogs: DiagnosticLogEntry[];
  onClearDiagnosticLogs: () => void;
}

type DiagnosticLogFilter = 'all' | 'error' | 'warning';

export function DiagnosticsTab({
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
  diagnosticLogs,
  onClearDiagnosticLogs,
}: DiagnosticsTabProps) {
  const [filter, setFilter] = useState<DiagnosticLogFilter>('all');

  const errorCount = useMemo(
    () => diagnosticLogs.filter((entry) => entry.severity === 'error').length,
    [diagnosticLogs]
  );
  const warningCount = useMemo(
    () => diagnosticLogs.filter((entry) => entry.severity === 'warning').length,
    [diagnosticLogs]
  );

  const filteredLogs = useMemo(() => {
    if (filter === 'error') {
      return diagnosticLogs.filter((entry) => entry.severity === 'error');
    }
    if (filter === 'warning') {
      return diagnosticLogs.filter((entry) => entry.severity === 'warning');
    }
    return diagnosticLogs;
  }, [diagnosticLogs, filter]);

  const handleExportCsv = () => {
    const csv = buildDiagnosticLogCsv(filteredLogs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'enclosureguard-diagnostic-errors.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6" data-testid="diagnostics-tab-view">
      <SystemDiagnosticsCard
        isFirebaseConfigured={isFirebaseConfigured}
        health={health}
        decodedImage={decodedImage}
        cameraDecodeStatus={cameraDecodeStatus}
        cameraDecodeError={cameraDecodeError}
        freshness={freshness}
        progress={progress}
        handshake={handshake}
        capabilities={capabilities}
        healthError={healthError}
        captureError={captureError}
        alwaysExpanded
      />

      {/* Diagnostic & System Error Log */}
      <section
        aria-labelledby="diagnostic-error-log-heading"
        data-testid="diagnostic-error-log-section"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2
              id="diagnostic-error-log-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Diagnostic Error &amp; Event Log
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Recorded hardware faults, link failures, and diagnostic state transitions ({diagnosticLogs.length} entries)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Filter diagnostic events"
              className="inline-flex items-center gap-0.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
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
                All ({diagnosticLogs.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('error')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === 'error'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Errors ({errorCount})
              </button>
              <button
                type="button"
                onClick={() => setFilter('warning')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === 'warning'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Warnings ({warningCount})
              </button>
            </div>

            <button
              type="button"
              onClick={onClearDiagnosticLogs}
              disabled={diagnosticLogs.length === 0}
              data-testid="clear-diagnostic-logs-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredLogs.length === 0}
              data-testid="export-diagnostic-logs-btn"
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
                    Severity
                  </th>
                  <th scope="col" className="py-3 px-4">
                    Component
                  </th>
                  <th scope="col" className="py-3 px-4">
                    Details
                  </th>
                  <th scope="col" className="py-3 px-5 text-right">
                    Session
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-sm">
                {filteredLogs.map((entry) => {
                  const formatted = formatTimestamp(entry.timestampMs);
                  return (
                    <tr
                      key={entry.id}
                      data-testid="diagnostic-log-row"
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-5 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatted.full}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium border ${
                            entry.severity === 'error'
                              ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70'
                              : entry.severity === 'warning'
                                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
                          }`}
                        >
                          {entry.severity === 'error' ? (
                            <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : entry.severity === 'warning' ? (
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {entry.severity === 'error'
                              ? 'Error'
                              : entry.severity === 'warning'
                                ? 'Warning'
                                : 'Healthy'}
                          </span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {entry.component}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {entry.message}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {entry.sessionId ?? '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="py-12 px-6 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {diagnosticLogs.length === 0
                  ? 'No diagnostic errors or events recorded yet'
                  : 'No entries match the selected severity filter'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {diagnosticLogs.length === 0
                  ? 'Hardware faults, heartbeat losses, and link issues will be logged here automatically.'
                  : 'Switch to All to view every recorded event.'}
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
