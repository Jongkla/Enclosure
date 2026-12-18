import { memo } from 'react';
import { Radio, Activity } from 'lucide-react';
import { type DeviceHealthData, type HeartbeatFreshness } from '../utils/diagnostics';
import { type LiveStatusData } from '../utils/telemetry';

interface RadarMonitorCardProps {
  health: DeviceHealthData | null;
  liveStatus: LiveStatusData | null;
  freshness: HeartbeatFreshness;
  isFirebaseConfigured: boolean;
}

export const RadarMonitorCard = memo(function RadarMonitorCard({
  health,
  liveStatus,
  freshness,
  isFirebaseConfigured,
}: RadarMonitorCardProps) {
  const isMotionActive =
    health !== null ? health.radar_out : liveStatus !== null ? liveStatus.motion : false;
  const hasReading = health !== null || liveStatus !== null;
  const risingEdges = health ? health.radar_rising_edges : null;
  const isStale = isFirebaseConfigured && !freshness.isFresh && health !== null;

  return (
    <section
      id="radar-section"
      aria-labelledby="radar-heading"
      data-testid="radar-monitor-card"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Radio className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h2
              id="radar-heading"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              RCWL-0516 Radar Status
            </h2>
          </div>
        </div>

        <span
          data-testid="side-radar-monitoring-badge"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 whitespace-nowrap shrink-0"
        >
          <Activity className="w-3 h-3" aria-hidden="true" />
          <span>{isStale ? 'Last Known' : 'Monitoring'}</span>
        </span>
      </div>

      <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-slate-800">
        <div className="px-5 py-5 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400">Digital Signal</span>
          <div className="flex items-center gap-2">
            <span
              data-testid="side-radar-signal-state"
              className={`text-lg font-mono font-bold tabular-nums ${
                !hasReading
                  ? 'text-slate-400 dark:text-slate-500'
                  : isMotionActive
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {!hasReading ? '—' : isMotionActive ? 'HIGH' : 'LOW'}
            </span>
            {hasReading && (
              <span
                className={`text-xs font-medium ${
                  isMotionActive
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {isMotionActive ? 'Motion' : 'Idle'}
              </span>
            )}
          </div>
        </div>

        <div className="px-5 py-5 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400">Rising Edges</span>
          <div className="flex items-baseline gap-1.5">
            <span
              data-testid="side-radar-rising-edges"
              className="text-lg font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400"
            >
              {risingEdges !== null ? risingEdges.toLocaleString() : '—'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">edges</span>
          </div>
        </div>
      </div>
    </section>
  );
});
