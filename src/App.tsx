import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RotateCcw, PowerOff } from 'lucide-react';
import {
  database,
  isFirebaseConfigured,
  ref,
  onValue,
  query,
  limitToLast,
  set,
  update,
} from './firebase.js';
import {
  type EnclosureLog,
  type ConnectionStatus,
  type DeviceControlState,
  type LiveStatusData,
  DEFAULT_DEVICE_CONTROL,
  BASELINE_SAMPLE_TARGET,
  parseEnclosureSnapshot,
  parseBaselineOhms,
  parseDeviceControl,
  isValidCalibrationReading,
  computeAverageResistance,
  applyBaselineToLogs,
  createSampleLogs,
  createSimulatedEntry,
} from './utils/telemetry';
import { TopNav } from './components/TopNav';
import { LatestCaptureCard } from './components/LatestCaptureCard';
import { CorrosionMonitor } from './components/CorrosionMonitor';
import { RemoteControlPanel } from './components/RemoteControlPanel';
import { TelemetryLogTable } from './components/TelemetryLogTable';
import { CapturePreviewModal } from './components/CapturePreviewModal';

export default function App() {
  const [isDark, setIsDark] = useState(true);
  const [rawLogs, setRawLogs] = useState<EnclosureLog[]>(() =>
    isFirebaseConfigured ? [] : createSampleLogs()
  );
  const [baselineOhms, setBaselineOhms] = useState<number | null>(() =>
    isFirebaseConfigured ? null : 1.0
  );
  const [baselineLoaded, setBaselineLoaded] = useState(!isFirebaseConfigured);
  const [isSavingBaseline, setIsSavingBaseline] = useState(false);
  const [calibrationSamples, setCalibrationSamples] = useState<number[]>([]);
  const [isManualCalibrating, setIsManualCalibrating] = useState(false);

  const [deviceControl, setDeviceControl] = useState<DeviceControlState>({
    ...DEFAULT_DEVICE_CONTROL,
  });
  const [liveStatus, setLiveStatus] = useState<LiveStatusData | null>(null);
  const [isUpdatingFlash, setIsUpdatingFlash] = useState(false);

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('waiting');
  const [firebaseError, setFirebaseError] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<EnclosureLog | null>(null);

  const calibrationSamplesRef = useRef<number[]>([]);
  const isManualCalibratingRef = useRef(false);
  const isAutoCalibratingRef = useRef(false);
  const savingBaselineRef = useRef(false);

  const isAutoCalibrating = isFirebaseConfigured && baselineLoaded && baselineOhms === null;
  const isCalibrating = isManualCalibrating || isAutoCalibrating;

  isAutoCalibratingRef.current = isAutoCalibrating;

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  // Listen to /enclosure_logs, /device_config/baseline_ohms, and /device_control
  // (/live_status is listened to directly inside CorrosionMonitor via onValue)
  useEffect(() => {
    if (!isFirebaseConfigured || !database) {
      setConnectionStatus('waiting');
      return;
    }

    const logsQuery = query(ref(database, 'enclosure_logs'), limitToLast(20));
    const unsubscribeLogs = onValue(
      logsQuery,
      (snapshot) => {
        const rawVal = snapshot.val() as Record<string, unknown> | null;
        const parsed = parseEnclosureSnapshot(rawVal, 20);
        setRawLogs(parsed);
        if (parsed.length > 0) {
          setConnectionStatus('online');
        }
        setFirebaseError(null);
      },
      (error) => {
        setConnectionStatus('waiting');
        setFirebaseError(error.message || 'Unable to read /enclosure_logs from Firebase RTDB.');
      }
    );

    const baselineRef = ref(database, 'device_config/baseline_ohms');
    const unsubscribeBaseline = onValue(
      baselineRef,
      (snapshot) => {
        const parsedBaseline = parseBaselineOhms(snapshot.val());
        setBaselineOhms(parsedBaseline);
        setBaselineLoaded(true);
      },
      (error) => {
        setFirebaseError(
          error.message || 'Unable to read /device_config/baseline_ohms from Firebase RTDB.'
        );
      }
    );

    const controlRef = ref(database, 'device_control');
    const unsubscribeControl = onValue(
      controlRef,
      (snapshot) => {
        setDeviceControl(parseDeviceControl(snapshot.val()));
      },
      (error) => {
        setFirebaseError(error.message || 'Unable to read /device_control from Firebase RTDB.');
      }
    );

    return () => {
      unsubscribeLogs();
      unsubscribeBaseline();
      unsubscribeControl();
    };
  }, []);

  const handleLiveStatusUpdate = useCallback((parsedLive: LiveStatusData | null) => {
    setLiveStatus(parsedLive);
    if (parsedLive !== null) {
      setConnectionStatus('online');
    }
  }, []);

  const handleCorrosionFirebaseError = useCallback((message: string) => {
    setFirebaseError(message);
  }, []);

  const persistCalibratedBaseline = async (averageOhms: number) => {
    if (!isFirebaseConfigured || !database) {
      setBaselineOhms(averageOhms);
      isManualCalibratingRef.current = false;
      setIsManualCalibrating(false);
      calibrationSamplesRef.current = [];
      setCalibrationSamples([]);
      return;
    }

    savingBaselineRef.current = true;
    setIsSavingBaseline(true);
    setFirebaseError(null);
    try {
      await set(ref(database, 'device_config/baseline_ohms'), averageOhms);
      setBaselineOhms(averageOhms);
      isManualCalibratingRef.current = false;
      setIsManualCalibrating(false);
      calibrationSamplesRef.current = [];
      setCalibrationSamples([]);
    } catch (error) {
      setFirebaseError(
        error instanceof Error ? error.message : 'Failed to save calibrated baseline resistance.'
      );
    } finally {
      savingBaselineRef.current = false;
      setIsSavingBaseline(false);
    }
  };

  // Collect 5 valid /live_status readings whenever auto-calibrating or manual calibration is active
  useEffect(() => {
    if (!isFirebaseConfigured || !database || savingBaselineRef.current) {
      return;
    }
    if (!isAutoCalibratingRef.current && !isManualCalibratingRef.current) {
      return;
    }
    if (!isValidCalibrationReading(liveStatus)) {
      return;
    }

    const nextSamples = [...calibrationSamplesRef.current, liveStatus!.resistance_ohms];
    calibrationSamplesRef.current = nextSamples;
    setCalibrationSamples(nextSamples);

    if (nextSamples.length >= BASELINE_SAMPLE_TARGET) {
      const averageOhms = computeAverageResistance(
        nextSamples.slice(0, BASELINE_SAMPLE_TARGET)
      );
      if (averageOhms !== null) {
        void persistCalibratedBaseline(averageOhms);
      }
    }
  }, [liveStatus]);

  const logs = useMemo(
    () => applyBaselineToLogs(rawLogs, baselineOhms),
    [rawLogs, baselineOhms]
  );

  const latestLog = logs.length > 0 ? logs[0] : null;

  const handleStartCalibration = () => {
    if (isCalibrating || isSavingBaseline) return;

    if (!isFirebaseConfigured || !database) {
      const recentFive = rawLogs
        .slice(0, BASELINE_SAMPLE_TARGET)
        .map((entry) => entry.resistance_ohms);
      const averageOhms = computeAverageResistance(recentFive);
      if (averageOhms !== null) {
        setBaselineOhms(averageOhms);
      }
      return;
    }

    const seedSamples = isValidCalibrationReading(liveStatus)
      ? [liveStatus!.resistance_ohms]
      : [];
    calibrationSamplesRef.current = seedSamples;
    setCalibrationSamples(seedSamples);
    isManualCalibratingRef.current = true;
    setIsManualCalibrating(true);
  };

  const handleToggleFlash = async () => {
    const nextFlash = !deviceControl.flash;
    if (!isFirebaseConfigured || !database) {
      setDeviceControl((prev) => ({ ...prev, flash: nextFlash }));
      return;
    }

    setIsUpdatingFlash(true);
    setFirebaseError(null);
    try {
      await update(ref(database, 'device_control'), { flash: nextFlash });
    } catch (error) {
      setFirebaseError(
        error instanceof Error ? error.message : 'Failed to toggle Flash LED state.'
      );
    } finally {
      setIsUpdatingFlash(false);
    }
  };

  const handleCaptureNow = async () => {
    if (deviceControl.capture_now) return;
    if (!isFirebaseConfigured || !database) {
      setDeviceControl((prev) => ({ ...prev, capture_now: true }));
      return;
    }

    setFirebaseError(null);
    try {
      await update(ref(database, 'device_control'), { capture_now: true });
    } catch (error) {
      setFirebaseError(
        error instanceof Error ? error.message : 'Failed to send capture_now command.'
      );
    }
  };

  const handleReadSensorNow = async () => {
    if (deviceControl.read_sensor_now) return;
    if (!isFirebaseConfigured || !database) {
      setDeviceControl((prev) => ({ ...prev, read_sensor_now: true }));
      return;
    }

    setFirebaseError(null);
    try {
      await update(ref(database, 'device_control'), { read_sensor_now: true });
    } catch (error) {
      setFirebaseError(
        error instanceof Error ? error.message : 'Failed to send read_sensor_now command.'
      );
    }
  };

  const handleSimulateEntry = (motion: boolean) => {
    setRawLogs((prev) => {
      const next = createSimulatedEntry(prev, motion);
      const updated = [next, ...prev];
      return updated.length > 20 ? updated.slice(0, 20) : updated;
    });
  };

  const handleClearToStandby = () => {
    setRawLogs([]);
    setSelectedLog(null);
  };

  const handleLoadSampleDataset = () => {
    setRawLogs(createSampleLogs());
    setBaselineOhms(1.0);
  };

  return (
    <div
      id="top"
      className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 transition-colors"
    >
      <TopNav
        connectionStatus={connectionStatus}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      />

      <main className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-3xl">
            <p className="text-xs font-medium text-sky-600 dark:text-sky-400">
              Industrial Enclosure Telemetry Console
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 text-balance leading-snug">
              Image-Based Pest Detection and Degradation Monitoring for Industrial Enclosures
            </h1>
          </div>

          {!isFirebaseConfigured && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleSimulateEntry(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Simulate Motion</span>
              </button>
              <button
                type="button"
                onClick={() => handleSimulateEntry(false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Simulate Check</span>
              </button>
              {logs.length > 0 ? (
                <button
                  type="button"
                  onClick={handleClearToStandby}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PowerOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Standby View</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleLoadSampleDataset}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Load Sample Data</span>
                </button>
              )}
            </div>
          )}
        </div>

        {firebaseError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300"
          >
            Firebase listener error: {firebaseError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-5 flex flex-col">
            <LatestCaptureCard
              latestLog={latestLog}
              onExpandImage={(log) => setSelectedLog(log)}
            />
          </div>
          <div className="lg:col-span-7 flex flex-col">
            <CorrosionMonitor
              logs={logs}
              latestLog={latestLog}
              liveStatus={liveStatus}
              onLiveStatusUpdate={handleLiveStatusUpdate}
              onFirebaseError={handleCorrosionFirebaseError}
              baselineOhms={baselineOhms}
              isCalibrating={isCalibrating}
              calibrationCount={Math.min(calibrationSamples.length, BASELINE_SAMPLE_TARGET)}
              calibrationTarget={BASELINE_SAMPLE_TARGET}
              onStartCalibration={handleStartCalibration}
              isSavingBaseline={isSavingBaseline}
              isDark={isDark}
            />
          </div>
        </div>

        <RemoteControlPanel
          control={deviceControl}
          isUpdatingFlash={isUpdatingFlash}
          onToggleFlash={handleToggleFlash}
          onCaptureNow={handleCaptureNow}
          onReadSensorNow={handleReadSensorNow}
        />

        <TelemetryLogTable
          logs={logs}
          onPreviewLog={(log) => setSelectedLog(log)}
        />
      </main>

      <CapturePreviewModal
        log={selectedLog}
        onClose={() => setSelectedLog(null)}
      />
    </div>
  );
}
