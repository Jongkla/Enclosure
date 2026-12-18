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
  push,
  serverTimestamp,
} from './firebase.js';
import {
  type EnclosureLog,
  type ConnectionStatus,
  type DeviceControlState,
  type LiveStatusData,
  type RemoteCommandKey,
  type CalibrationStatus,
  type CalibrationCollectorState,
  BASELINE_SAMPLE_TARGET,
  COMMAND_TIMEOUT_MS,
  DEFAULT_DEVICE_CONTROL,
  parseEnclosureSnapshot,
  parseBaselineOhms,
  parseDeviceControl,
  formatTimestamp,
  formatImageSrc,
  createSampleLogs,
  createSimulatedEntry,
  createCalibrationCollector,
  tryCollectCalibrationSample,
  getLogTrigger,
  findManualCaptureMatch,
  buildCommandLogPayload,
} from './utils/telemetry';
import {
  type CameraConfigTrackerState,
  type CameraSettings,
  type TestCaptureTrialState,
  NIGHT_VISION_PRESET,
  TEST_CAPTURE_TIMEOUT_MS,
  applyCameraDraftChange,
  areCameraSettingsEqual,
  beginCameraConfigRequest,
  buildCameraConfigCommand,
  cloneCameraSettings,
  createInitialCameraConfigTrackerState,
  findTestCaptureTrialMatch,
  getPresetSettings,
  reconcileCameraConfigTracker,
  validateCameraSettings,
  verifyTestCaptureTrialSettings,
} from './utils/cameraTuning';
import { useDeviceDiagnostics } from './hooks/useDeviceDiagnostics';
import {
  type DiagnosticLogEntry,
  appendDiagnosticLogEntries,
  extractDiagnosticEvents,
} from './utils/diagnosticLogs';
import { TopNav, type AppTab } from './components/TopNav';
import { LatestCaptureCard } from './components/LatestCaptureCard';
import { RadarMonitorCard } from './components/RadarMonitorCard';
import { CorrosionMonitor, CorrosionExpandedPanel, type CalibrationNotice } from './components/CorrosionMonitor';
import { RemoteControlPanel, type CommandFeedback } from './components/RemoteControlPanel';
import { TelemetryLogTable } from './components/TelemetryLogTable';
import { CapturePreviewModal } from './components/CapturePreviewModal';
import { SerialMonitorTab } from './components/SerialMonitorTab';
import { DiagnosticsTab } from './components/DiagnosticsTab';
import { CameraConfigTab } from './components/CameraConfigTab';

const COMMAND_LABELS: Record<RemoteCommandKey, string> = {
  capture_now: 'Manual Capture',
  read_sensor_now: 'Probe Sweep',
};

const MANUAL_CAPTURE_STORAGE_KEY = 'enclosureguard_manual_capture_ids';
const PROBE_SWEEP_STORAGE_KEY = 'enclosureguard_probe_sweep_ids';
const MANUAL_CAPTURE_SYNC_GRACE_MS = 12000;
const PROBE_SWEEP_SYNC_DELAY_MS = 350;

function loadStoredIds(storageKey: string): string[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(-100);
  } catch {
    return [];
  }
}

export default function App() {
  const [isDark, setIsDark] = useState(true);
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [rawLogs, setRawLogs] = useState<EnclosureLog[]>(() =>
    isFirebaseConfigured ? [] : createSampleLogs()
  );
  const [baselineOhms, setBaselineOhms] = useState<number | null>(() =>
    isFirebaseConfigured ? null : 1.0
  );

  const [deviceControl, setDeviceControl] = useState<DeviceControlState>({
    ...DEFAULT_DEVICE_CONTROL,
  });
  const [liveStatus, setLiveStatus] = useState<LiveStatusData | null>(null);
  const [isUpdatingFlash, setIsUpdatingFlash] = useState(false);
  const [commandFeedback, setCommandFeedback] = useState<CommandFeedback | null>(null);
  const [timedOutCommand, setTimedOutCommand] = useState<RemoteCommandKey | null>(null);

  const [calibrationStatus, setCalibrationStatus] = useState<CalibrationStatus>('idle');
  const [calibrationProgress, setCalibrationProgress] = useState(0);
  const [calibrationMessage, setCalibrationMessage] = useState<string | null>(null);
  const [calibrationNotice, setCalibrationNotice] = useState<CalibrationNotice | null>(null);

  const [firebaseError, setFirebaseError] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<EnclosureLog | null>(null);
  const [manualCaptureIds, setManualCaptureIds] = useState<string[]>(() =>
    loadStoredIds(MANUAL_CAPTURE_STORAGE_KEY)
  );
  const [probeSweepIds, setProbeSweepIds] = useState<string[]>(() =>
    loadStoredIds(PROBE_SWEEP_STORAGE_KEY)
  );
  const [diagnosticLogs, setDiagnosticLogs] = useState<DiagnosticLogEntry[]>([]);
  const activeDiagnosticFingerprintsRef = useRef<Set<string>>(new Set());

  const [cameraDraft, setCameraDraft] = useState<CameraSettings>(() =>
    cloneCameraSettings(NIGHT_VISION_PRESET)
  );
  const [isCameraDraftDirty, setIsCameraDraftDirty] = useState(false);
  const hasInitializedCameraDraftRef = useRef(false);
  const isCameraDraftDirtyRef = useRef(false);
  isCameraDraftDirtyRef.current = isCameraDraftDirty;

  const [cameraConfigTracker, setCameraConfigTracker] = useState<CameraConfigTrackerState>(() =>
    createInitialCameraConfigTrackerState()
  );
  const cameraConfigTrackerRef = useRef<CameraConfigTrackerState>(cameraConfigTracker);
  cameraConfigTrackerRef.current = cameraConfigTracker;

  const [testCaptureTrial, setTestCaptureTrial] = useState<TestCaptureTrialState | null>(null);
  const testCaptureTrialRef = useRef<TestCaptureTrialState | null>(testCaptureTrial);
  testCaptureTrialRef.current = testCaptureTrial;
  const diagnosticHealthRef = useRef<ReturnType<typeof useDeviceDiagnostics>['health']>(null);

  const prevControlRef = useRef<DeviceControlState>({ ...DEFAULT_DEVICE_CONTROL });
  const pendingSinceRef = useRef<Partial<Record<RemoteCommandKey, number>>>({});
  const manualResetKeysRef = useRef<Set<RemoteCommandKey>>(new Set());
  const rawLogsRef = useRef<EnclosureLog[]>(rawLogs);
  const liveStatusRef = useRef<LiveStatusData | null>(liveStatus);
  const baselineOhmsRef = useRef<number | null>(baselineOhms);
  const manualCaptureGraceTimerRef = useRef<number | null>(null);
  const probeSweepDelayTimerRef = useRef<number | null>(null);
  const manualCaptureWindowRef = useRef<{
    active: boolean;
    baselineIds: Set<string>;
    startedAtSec: number;
    sessionId: string | null;
    baselineLastCaptureId: string | null;
    matchedLogId: string | null;
    acknowledgedAtMs: number | null;
    ackTimeLabel: string | null;
  }>({
    active: false,
    baselineIds: new Set(),
    startedAtSec: 0,
    sessionId: null,
    baselineLastCaptureId: null,
    matchedLogId: null,
    acknowledgedAtMs: null,
    ackTimeLabel: null,
  });
  const probeSweepWindowRef = useRef<{
    active: boolean;
    baselineSeq: number | null;
    sessionId: string | null;
    acknowledgedAtMs: number | null;
    ackTimeLabel: string | null;
  }>({
    active: false,
    baselineSeq: null,
    sessionId: null,
    acknowledgedAtMs: null,
    ackTimeLabel: null,
  });
  const collectorRef = useRef<CalibrationCollectorState>(createCalibrationCollector(0));
  const calibrationActiveRef = useRef(false);

  const manualCaptureIdSet = useMemo(() => new Set(manualCaptureIds), [manualCaptureIds]);
  const probeSweepIdSet = useMemo(() => new Set(probeSweepIds), [probeSweepIds]);

  const recordManualCaptureId = useCallback((logId: string) => {
    if (!logId) return;
    setManualCaptureIds((prev) => {
      if (prev.includes(logId)) {
        return prev;
      }
      const next = [...prev, logId].slice(-100);
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(MANUAL_CAPTURE_STORAGE_KEY, JSON.stringify(next));
        }
      } catch {
        // Ignore storage quota/privacy-mode errors
      }
      return next;
    });
  }, []);

  const recordProbeSweepId = useCallback((logId: string) => {
    if (!logId) return;
    setProbeSweepIds((prev) => {
      if (prev.includes(logId)) {
        return prev;
      }
      const next = [...prev, logId].slice(-100);
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(PROBE_SWEEP_STORAGE_KEY, JSON.stringify(next));
        }
      } catch {
        // Ignore storage quota/privacy-mode errors
      }
      return next;
    });
  }, []);

  const persistTriggerTag = useCallback((logId: string, trigger: 'manual' | 'probe_sweep') => {
    if (!isFirebaseConfigured || !database || !logId) {
      return;
    }
    void update(ref(database, `enclosure_logs/${logId}`), { trigger }).catch(() => {
      // Ignore if strict RTDB rules forbid post-creation child updates; localStorage still tracks ID
    });
  }, []);

  const clearManualCaptureGraceTimer = useCallback(() => {
    if (manualCaptureGraceTimerRef.current !== null) {
      window.clearTimeout(manualCaptureGraceTimerRef.current);
      manualCaptureGraceTimerRef.current = null;
    }
  }, []);

  const clearProbeSweepDelayTimer = useCallback(() => {
    if (probeSweepDelayTimerRef.current !== null) {
      window.clearTimeout(probeSweepDelayTimerRef.current);
      probeSweepDelayTimerRef.current = null;
    }
  }, []);

  const handleDiagnosticSessionChange = useCallback(
    (newSessionId: string) => {
      const wasCalibrating = calibrationActiveRef.current;
      calibrationActiveRef.current = false;
      collectorRef.current = createCalibrationCollector(0, newSessionId);

      if (wasCalibrating) {
        setCalibrationStatus('idle');
        setCalibrationProgress(0);
        setCalibrationMessage(null);
        setCalibrationNotice({
          type: 'error',
          message:
            'Calibration interrupted: ESP32 started a new diagnostic session — pending samples cleared.',
        });
      }

      clearManualCaptureGraceTimer();
      clearProbeSweepDelayTimer();
      manualCaptureWindowRef.current.active = false;
      probeSweepWindowRef.current.active = false;
      pendingSinceRef.current = {};
      setTimedOutCommand(null);

      // Cancel any in-flight camera_config or test capture trial on session change
      const currentTracker = cameraConfigTrackerRef.current;
      if (currentTracker.pending || currentTracker.unconfirmedTimeoutRequest) {
        const reconciled = reconcileCameraConfigTracker({
          tracker: currentTracker,
          sessionId: newSessionId,
          heartbeatFresh: true,
          firebaseConnected: true,
          cameraConfig: null,
          nowMs: Date.now(),
        });
        cameraConfigTrackerRef.current = reconciled;
        setCameraConfigTracker(reconciled);
      }

      const activeTrial = testCaptureTrialRef.current;
      if (activeTrial && activeTrial.active && activeTrial.sessionId !== newSessionId) {
        const cancelledTrial: TestCaptureTrialState = {
          ...activeTrial,
          active: false,
          status: 'failed',
          message: `Test capture trial cancelled: ESP32 started new session (${newSessionId}).`,
        };
        testCaptureTrialRef.current = cancelledTrial;
        setTestCaptureTrial(cancelledTrial);
      }
    },
    [clearManualCaptureGraceTimer, clearProbeSweepDelayTimer]
  );

  const cameraDraftValidation = useMemo(() => validateCameraSettings(cameraDraft), [cameraDraft]);
  const lastKnownFirmwareSettings = diagnosticHealthRef.current?.camera_config?.settings ?? null;
  const computedHasUnsavedCameraDraft =
    isCameraDraftDirty ||
    (lastKnownFirmwareSettings !== null &&
      !areCameraSettingsEqual(cameraDraft, lastKnownFirmwareSettings));

  const diagnostics = useDeviceDiagnostics({
    liveStatus,
    onSessionChange: handleDiagnosticSessionChange,
    hasPendingManualCapture: deviceControl.capture_now,
    hasPendingCameraConfig: cameraConfigTracker.pending !== null,
    hasUnsavedCameraDraft: computedHasUnsavedCameraDraft,
    cameraDraftValid: cameraDraftValidation.valid,
  });
  const {
    capabilities,
    health: diagnosticHealth,
    freshness: diagnosticFreshness,
  } = diagnostics;

  diagnosticHealthRef.current = diagnosticHealth;
  const hasFirebaseConnectedRef = useRef(false);

  const firmwareCameraSettings = diagnosticHealth?.camera_config?.settings ?? null;
  const hasUnsavedCameraDraft = useMemo(() => {
    if (firmwareCameraSettings) {
      return !areCameraSettingsEqual(cameraDraft, firmwareCameraSettings);
    }
    return isCameraDraftDirty;
  }, [cameraDraft, firmwareCameraSettings, isCameraDraftDirty]);

  // Populate editable draft from firmware only on initial load or when user has not edited draft
  useEffect(() => {
    if (!firmwareCameraSettings) {
      return;
    }
    if (!hasInitializedCameraDraftRef.current && !isCameraDraftDirtyRef.current) {
      hasInitializedCameraDraftRef.current = true;
      setCameraDraft(cloneCameraSettings(firmwareCameraSettings));
    }
  }, [firmwareCameraSettings]);

  // Reconcile pending or timed-out camera_config requests from /device_health/camera_config
  useEffect(() => {
    const current = cameraConfigTrackerRef.current;
    if (!current.pending && !current.unconfirmedTimeoutRequest) {
      return;
    }
    const next = reconcileCameraConfigTracker({
      tracker: current,
      sessionId: diagnosticHealth?.session_id ?? null,
      heartbeatFresh: diagnosticFreshness.isFresh,
      firebaseConnected: capabilities.firebaseConnected,
      cameraConfig: diagnosticHealth?.camera_config ?? null,
      nowMs: Date.now(),
    });
    if (next !== current) {
      cameraConfigTrackerRef.current = next;
      setCameraConfigTracker(next);
      if (next.outcome.kind === 'applied_saved' && diagnosticHealth?.camera_config?.settings) {
        isCameraDraftDirtyRef.current = false;
        setIsCameraDraftDirty(false);
        setCameraDraft(cloneCameraSettings(diagnosticHealth.camera_config.settings));
      }
    }
  }, [
    diagnosticHealth,
    diagnosticFreshness.isFresh,
    capabilities.firebaseConnected,
  ]);

  // 1s watchdog for 45s camera_config unconfirmed timeout
  useEffect(() => {
    if (!cameraConfigTracker.pending) {
      return;
    }
    const timer = window.setInterval(() => {
      const current = cameraConfigTrackerRef.current;
      if (!current.pending) return;
      const next = reconcileCameraConfigTracker({
        tracker: current,
        sessionId: diagnosticHealthRef.current?.session_id ?? null,
        heartbeatFresh: diagnosticFreshness.isFresh,
        firebaseConnected: capabilities.firebaseConnected,
        cameraConfig: diagnosticHealthRef.current?.camera_config ?? null,
        nowMs: Date.now(),
      });
      if (next !== current) {
        cameraConfigTrackerRef.current = next;
        setCameraConfigTracker(next);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    cameraConfigTracker.pending,
    diagnosticFreshness.isFresh,
    capabilities.firebaseConnected,
  ]);

  // Track Test Capture Trial lifecycle (capture_now ack -> /enclosure_logs JPEG upload -> browser Image decode -> strict 14-field verification)
  useEffect(() => {
    const trial = testCaptureTrialRef.current;
    if (!trial || !trial.active) {
      return;
    }

    if (
      diagnosticHealth?.session_id &&
      diagnosticHealth.session_id !== trial.sessionId
    ) {
      const cancelled: TestCaptureTrialState = {
        ...trial,
        active: false,
        status: 'failed',
        message: `Test capture trial cancelled: ESP32 started new session (${diagnosticHealth.session_id}).`,
      };
      testCaptureTrialRef.current = cancelled;
      setTestCaptureTrial(cancelled);
      return;
    }

    if (
      diagnosticHealth?.last_capture_source === 'Manual' &&
      diagnosticHealth.last_capture_status === 'fail' &&
      diagnosticHealth.last_capture_id &&
      !trial.baselineCaptureIds.has(diagnosticHealth.last_capture_id) &&
      trial.status !== 'decoding'
    ) {
      const failedTrial: TestCaptureTrialState = {
        ...trial,
        active: false,
        status: 'failed',
        matchedCaptureId: diagnosticHealth.last_capture_id,
        message: `ESP32 reported capture/upload failed (${diagnosticHealth.last_capture_id}).`,
      };
      testCaptureTrialRef.current = failedTrial;
      setTestCaptureTrial(failedTrial);
      return;
    }

    if (trial.status === 'waiting_ack' && !deviceControl.capture_now && Date.now() - trial.startedAtMs > 500) {
      const capturing: TestCaptureTrialState = {
        ...trial,
        status: 'capturing_uploading',
        message: 'ESP32 acknowledged capture_now — waiting for JPEG frame on /enclosure_logs...',
      };
      testCaptureTrialRef.current = capturing;
      setTestCaptureTrial(capturing);
      return;
    }

    if (trial.status === 'decoding') {
      return;
    }

    const matched = findTestCaptureTrialMatch(rawLogs, trial, (img) => Boolean(formatImageSrc(img)));
    if (!matched) {
      return;
    }

    const imgSrc = formatImageSrc(matched.image);
    if (!imgSrc) {
      return;
    }

    const decodingTrial: TestCaptureTrialState = {
      ...trial,
      status: 'decoding',
      matchedLogId: matched.id,
      matchedCaptureId: matched.capture_id ?? null,
      message: 'Capture arrived — verifying JPEG decode in browser...',
    };
    testCaptureTrialRef.current = decodingTrial;
    setTestCaptureTrial(decodingTrial);

    let cancelled = false;
    const probeImg = new Image();
    probeImg.referrerPolicy = 'no-referrer';
    probeImg.onload = () => {
      if (cancelled) return;
      if (probeImg.naturalWidth <= 0 || probeImg.naturalHeight <= 0) {
        const badDims: TestCaptureTrialState = {
          ...decodingTrial,
          active: false,
          status: 'failed',
          message: 'Test capture image decoded with empty dimensions.',
        };
        testCaptureTrialRef.current = badDims;
        setTestCaptureTrial(badDims);
        return;
      }
      const verification = verifyTestCaptureTrialSettings(matched, trial.expectedSettings);
      const finished: TestCaptureTrialState = {
        ...decodingTrial,
        active: false,
        status: verification.verified ? 'verified' : 'unverified_profile',
        message: verification.reason,
      };
      testCaptureTrialRef.current = finished;
      setTestCaptureTrial(finished);
    };
    probeImg.onerror = () => {
      if (cancelled) return;
      const errTrial: TestCaptureTrialState = {
        ...decodingTrial,
        active: false,
        status: 'failed',
        message: 'Test capture payload failed browser JPEG decoding.',
      };
      testCaptureTrialRef.current = errTrial;
      setTestCaptureTrial(errTrial);
    };
    probeImg.src = imgSrc;

    return () => {
      cancelled = true;
    };
  }, [rawLogs, diagnosticHealth, deviceControl.capture_now]);

  // 60s timeout watchdog for active Test Capture Trial
  useEffect(() => {
    if (!testCaptureTrial || !testCaptureTrial.active) {
      return;
    }
    const timer = window.setInterval(() => {
      const current = testCaptureTrialRef.current;
      if (!current || !current.active) return;
      if (Date.now() - current.startedAtMs >= TEST_CAPTURE_TIMEOUT_MS) {
        const timedOut: TestCaptureTrialState = {
          ...current,
          active: false,
          status: 'timeout',
          message: 'Timed out after 60s waiting for test capture JPEG upload & browser verification.',
        };
        testCaptureTrialRef.current = timedOut;
        setTestCaptureTrial(timedOut);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [testCaptureTrial]);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      return;
    }

    if (capabilities.firebaseConnected) {
      hasFirebaseConnectedRef.current = true;
    }

    const candidates = extractDiagnosticEvents({
      health: diagnosticHealth,
      freshness: diagnosticFreshness,
      capabilities,
      cameraDecodeStatus: diagnostics.cameraDecodeStatus,
      cameraDecodeError: diagnostics.cameraDecodeError,
      healthError: diagnostics.healthError,
      captureError: diagnostics.captureError,
      liveStatus,
    }).filter((event) => {
      if (event.component === 'Firebase Connection' && !hasFirebaseConnectedRef.current) {
        return false;
      }
      return true;
    });

    if (firebaseError) {
      candidates.push({
        component: 'Firebase RTDB',
        severity: 'error',
        message: firebaseError,
        sessionId: diagnosticHealth?.session_id ?? null,
        bootId: diagnosticHealth?.boot_id ?? null,
      });
    }

    if (commandFeedback && (commandFeedback.type === 'error' || commandFeedback.type === 'timeout')) {
      candidates.push({
        component: 'Hardware Controls',
        severity: 'error',
        message: commandFeedback.message,
        sessionId: diagnosticHealth?.session_id ?? null,
        bootId: diagnosticHealth?.boot_id ?? null,
      });
    }

    setDiagnosticLogs((prev) => {
      const { entries, nextActiveFingerprints } = appendDiagnosticLogEntries(
        prev,
        candidates,
        activeDiagnosticFingerprintsRef.current,
        Date.now()
      );
      activeDiagnosticFingerprintsRef.current = nextActiveFingerprints;
      return entries;
    });
  }, [
    diagnosticHealth,
    diagnosticFreshness,
    capabilities,
    diagnostics.cameraDecodeStatus,
    diagnostics.cameraDecodeError,
    diagnostics.healthError,
    diagnostics.captureError,
    liveStatus,
    firebaseError,
    commandFeedback,
  ]);

  const handleClearDiagnosticLogs = useCallback(() => {
    activeDiagnosticFingerprintsRef.current = new Set();
    setDiagnosticLogs([]);
  }, []);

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
      return;
    }

    const db = database;
    const logsQuery = query(ref(db, 'enclosure_logs'), limitToLast(20));
    const unsubscribeLogs = onValue(
      logsQuery,
      (snapshot) => {
        const rawVal = snapshot.val() as Record<string, unknown> | null;
        const parsed = parseEnclosureSnapshot(rawVal, 20);
        rawLogsRef.current = parsed;
        setRawLogs(parsed);
        setFirebaseError(null);

        const win = manualCaptureWindowRef.current;
        if (win.active) {
          if (
            win.acknowledgedAtMs !== null &&
            Date.now() - win.acknowledgedAtMs > MANUAL_CAPTURE_SYNC_GRACE_MS
          ) {
            win.active = false;
            clearManualCaptureGraceTimer();
          } else if (!win.matchedLogId) {
            const currentHealth = diagnosticHealthRef.current;
            const expectedCaptureId =
              currentHealth?.last_capture_source === 'Manual' &&
              currentHealth.last_capture_id &&
              currentHealth.last_capture_id !== win.baselineLastCaptureId
                ? currentHealth.last_capture_id
                : null;
            const matchedEntry = findManualCaptureMatch(
              parsed,
              win.baselineIds,
              win.startedAtSec,
              {
                activeSessionId: win.sessionId ?? currentHealth?.session_id ?? null,
                expectedCaptureId,
              }
            );
            if (matchedEntry) {
              win.matchedLogId = matchedEntry.id;
              recordManualCaptureId(matchedEntry.id);
              persistTriggerTag(matchedEntry.id, 'manual');
              clearManualCaptureGraceTimer();
              if (win.acknowledgedAtMs !== null) {
                win.active = false;
                const hasImage = Boolean(formatImageSrc(matchedEntry.image));
                const captureFailed =
                  currentHealth?.last_capture_source === 'Manual' &&
                  currentHealth.last_capture_id === expectedCaptureId &&
                  currentHealth.last_capture_status === 'fail';
                setCommandFeedback({
                  type: captureFailed || !hasImage ? 'error' : 'acknowledged',
                  previewLogId: matchedEntry.id,
                  message:
                    captureFailed || !hasImage
                      ? `ESP32 cleared Manual Capture at ${
                          win.ackTimeLabel ?? formatTimestamp(matchedEntry.timestamp).time
                        }, but image capture/upload failed.`
                      : `ESP32 acknowledged Manual Capture at ${
                          win.ackTimeLabel ?? formatTimestamp(matchedEntry.timestamp).time
                        } — logged in Telemetry Log.`,
                });
              }
            }
          }
        }
      },
      (error) => {
        setFirebaseError(error.message || 'Unable to read /enclosure_logs from Firebase RTDB.');
      }
    );

    const baselineRef = ref(db, 'device_config/baseline_ohms');
    const unsubscribeBaseline = onValue(
      baselineRef,
      (snapshot) => {
        const parsedBaseline = parseBaselineOhms(snapshot.val());
        baselineOhmsRef.current = parsedBaseline;
        setBaselineOhms(parsedBaseline);
      },
      (error) => {
        setFirebaseError(
          error.message || 'Unable to read /device_config/baseline_ohms from Firebase RTDB.'
        );
      }
    );

    const controlRef = ref(db, 'device_control');
    const unsubscribeControl = onValue(
      controlRef,
      (snapshot) => {
        const nextControl = parseDeviceControl(snapshot.val());
        const prevControl = prevControlRef.current;
        const nowMs = Date.now();
        const nowUnixSec = Math.floor(nowMs / 1000);

        const keys: RemoteCommandKey[] = ['capture_now', 'read_sensor_now'];
        for (const key of keys) {
          if (nextControl[key] && !prevControl[key]) {
            pendingSinceRef.current[key] = nowMs;
            manualResetKeysRef.current.delete(key);
            if (key === 'capture_now' && !manualCaptureWindowRef.current.active) {
              clearManualCaptureGraceTimer();
              const curHealth = diagnosticHealthRef.current;
              manualCaptureWindowRef.current = {
                active: true,
                baselineIds: new Set(rawLogsRef.current.map((l) => l.id)),
                startedAtSec: nowUnixSec,
                sessionId: curHealth?.session_id ?? null,
                baselineLastCaptureId: curHealth?.last_capture_id ?? null,
                matchedLogId: null,
                acknowledgedAtMs: null,
                ackTimeLabel: null,
              };
            }
            if (key === 'read_sensor_now' && !probeSweepWindowRef.current.active) {
              clearProbeSweepDelayTimer();
              probeSweepWindowRef.current = {
                active: true,
                baselineSeq: liveStatusRef.current?.sample_seq ?? null,
                sessionId: diagnosticHealthRef.current?.session_id ?? null,
                acknowledgedAtMs: null,
                ackTimeLabel: null,
              };
            }
          } else if (nextControl[key] && pendingSinceRef.current[key] === undefined) {
            pendingSinceRef.current[key] = nowMs;
            if (key === 'capture_now' && !manualCaptureWindowRef.current.active) {
              clearManualCaptureGraceTimer();
              const curHealth = diagnosticHealthRef.current;
              manualCaptureWindowRef.current = {
                active: true,
                baselineIds: new Set(rawLogsRef.current.map((l) => l.id)),
                startedAtSec: nowUnixSec,
                sessionId: curHealth?.session_id ?? null,
                baselineLastCaptureId: curHealth?.last_capture_id ?? null,
                matchedLogId: null,
                acknowledgedAtMs: null,
                ackTimeLabel: null,
              };
            }
            if (key === 'read_sensor_now' && !probeSweepWindowRef.current.active) {
              clearProbeSweepDelayTimer();
              probeSweepWindowRef.current = {
                active: true,
                baselineSeq: liveStatusRef.current?.sample_seq ?? null,
                sessionId: diagnosticHealthRef.current?.session_id ?? null,
                acknowledgedAtMs: null,
                ackTimeLabel: null,
              };
            }
          } else if (!nextControl[key] && prevControl[key]) {
            delete pendingSinceRef.current[key];
            setTimedOutCommand((curr) => (curr === key ? null : curr));

            if (manualResetKeysRef.current.has(key)) {
              manualResetKeysRef.current.delete(key);
              if (key === 'capture_now') {
                clearManualCaptureGraceTimer();
                manualCaptureWindowRef.current.active = false;
              }
              if (key === 'read_sensor_now') {
                clearProbeSweepDelayTimer();
                probeSweepWindowRef.current.active = false;
              }
            } else {
              const ackTime = formatTimestamp(nowUnixSec).time;
              if (key === 'capture_now') {
                const win = manualCaptureWindowRef.current;
                const curHealth = diagnosticHealthRef.current;
                const expectedCaptureId =
                  curHealth?.last_capture_source === 'Manual' &&
                  curHealth.last_capture_id &&
                  curHealth.last_capture_id !== win.baselineLastCaptureId
                    ? curHealth.last_capture_id
                    : null;

                if (
                  curHealth?.last_capture_source === 'Manual' &&
                  curHealth.last_capture_id === expectedCaptureId &&
                  curHealth.last_capture_status === 'fail'
                ) {
                  clearManualCaptureGraceTimer();
                  win.active = false;
                  setCommandFeedback({
                    type: 'error',
                    message: `ESP32 cleared Manual Capture at ${ackTime}, but capture/upload failed (last_capture_status: fail).`,
                  });
                } else {
                  let matchedEntry = win.matchedLogId
                    ? rawLogsRef.current.find((l) => l.id === win.matchedLogId) ?? null
                    : null;
                  if (!matchedEntry) {
                    matchedEntry = findManualCaptureMatch(
                      rawLogsRef.current,
                      win.baselineIds,
                      win.startedAtSec,
                      {
                        activeSessionId: win.sessionId ?? curHealth?.session_id ?? null,
                        expectedCaptureId,
                      }
                    );
                    if (matchedEntry) {
                      recordManualCaptureId(matchedEntry.id);
                      persistTriggerTag(matchedEntry.id, 'manual');
                    }
                  }
                  if (matchedEntry) {
                    clearManualCaptureGraceTimer();
                    win.active = false;
                    const hasImage = Boolean(formatImageSrc(matchedEntry.image));
                    setCommandFeedback({
                      type: hasImage ? 'acknowledged' : 'error',
                      previewLogId: matchedEntry.id,
                      message: hasImage
                        ? `ESP32 acknowledged Manual Capture at ${ackTime} — logged in Telemetry Log.`
                        : `Manual Capture at ${ackTime} logged without an image frame.`,
                    });
                  } else {
                    win.acknowledgedAtMs = nowMs;
                    win.ackTimeLabel = ackTime;
                    setCommandFeedback({
                      type: 'acknowledged',
                      message: `ESP32 acknowledged Manual Capture at ${ackTime} — awaiting capture upload & Telemetry Log sync...`,
                    });
                    clearManualCaptureGraceTimer();
                    manualCaptureGraceTimerRef.current = window.setTimeout(() => {
                      manualCaptureGraceTimerRef.current = null;
                      const activeWin = manualCaptureWindowRef.current;
                      if (!activeWin.active || activeWin.matchedLogId) {
                        return;
                      }
                      activeWin.active = false;
                      const latestHealth = diagnosticHealthRef.current;
                      if (
                        latestHealth?.last_capture_source === 'Manual' &&
                        latestHealth.last_capture_status === 'fail'
                      ) {
                        setCommandFeedback({
                          type: 'error',
                          message: `Manual Capture at ${ackTime} failed on ESP32 (no image uploaded).`,
                        });
                        return;
                      }
                      setCommandFeedback({
                        type: 'error',
                        message: `Manual Capture acknowledged at ${ackTime}, but no camera frame arrived on /enclosure_logs.`,
                      });
                    }, MANUAL_CAPTURE_SYNC_GRACE_MS);
                  }
                }
              } else if (key === 'read_sensor_now') {
                clearProbeSweepDelayTimer();
                const sweepWin = probeSweepWindowRef.current;
                sweepWin.acknowledgedAtMs = nowMs;
                sweepWin.ackTimeLabel = ackTime;
                const currentLive = liveStatusRef.current;
                const seqAdvanced =
                  currentLive !== null &&
                  currentLive.sample_seq !== null &&
                  (sweepWin.baselineSeq === null ||
                    currentLive.sample_seq > sweepWin.baselineSeq);

                if (seqAdvanced && currentLive) {
                  sweepWin.active = false;
                  const probeValid =
                    currentLive.probe_connected &&
                    currentLive.resistance_ohms !== null &&
                    currentLive.resistance_ohms > 0;
                  const payload = buildCommandLogPayload(
                    'probe_sweep',
                    currentLive,
                    baselineOhmsRef.current,
                    Math.floor(Date.now() / 1000)
                  );
                  void (async () => {
                    try {
                      const pushed = await push(ref(db, 'enclosure_logs'), payload);
                      if (pushed.key) {
                        recordProbeSweepId(pushed.key);
                      }
                      setCommandFeedback({
                        type: probeValid ? 'acknowledged' : 'error',
                        message: probeValid
                          ? `ESP32 Probe Sweep (#${currentLive.sample_seq}) completed at ${ackTime} — ${currentLive.resistance_ohms?.toFixed(4)} Ω logged.`
                          : `ESP32 Probe Sweep completed at ${ackTime}, but copper probe is disconnected / reading unavailable.`,
                      });
                    } catch (error) {
                      const msg =
                        error instanceof Error
                          ? error.message
                          : 'Failed to log Probe Sweep entry to /enclosure_logs.';
                      setFirebaseError(msg);
                    }
                  })();
                } else {
                  setCommandFeedback({
                    type: 'acknowledged',
                    message: `ESP32 cleared Probe Sweep at ${ackTime} — waiting for fresh /live_status sample_seq...`,
                  });
                  probeSweepDelayTimerRef.current = window.setTimeout(() => {
                    probeSweepDelayTimerRef.current = null;
                    const activeSweep = probeSweepWindowRef.current;
                    if (!activeSweep.active) return;
                    activeSweep.active = false;
                    setCommandFeedback({
                      type: 'error',
                      message: `Probe Sweep command cleared at ${ackTime}, but no updated /live_status sample_seq arrived.`,
                    });
                  }, 6000);
                }
              }
            }
          }
        }

        prevControlRef.current = nextControl;
        setDeviceControl(nextControl);
      },
      (error) => {
        setFirebaseError(error.message || 'Unable to read /device_control from Firebase RTDB.');
      }
    );

    return () => {
      unsubscribeLogs();
      unsubscribeBaseline();
      unsubscribeControl();
      clearManualCaptureGraceTimer();
      clearProbeSweepDelayTimer();
    };
  }, [
    recordManualCaptureId,
    recordProbeSweepId,
    persistTriggerTag,
    clearManualCaptureGraceTimer,
    clearProbeSweepDelayTimer,
  ]);

  // Monitor pending commands for ESP32 non-response timeout so buttons never stay permanently stuck
  useEffect(() => {
    const hasPending = deviceControl.capture_now || deviceControl.read_sensor_now;

    if (!hasPending) {
      return;
    }

    const timer = window.setInterval(() => {
      const nowMs = Date.now();
      const keys: RemoteCommandKey[] = ['capture_now', 'read_sensor_now'];
      for (const key of keys) {
        if (!deviceControl[key]) continue;
        const startedAt = pendingSinceRef.current[key] ?? nowMs;
        if (nowMs - startedAt >= COMMAND_TIMEOUT_MS) {
          setTimedOutCommand(key);
          setCommandFeedback({
            type: 'timeout',
            message: `ESP32 did not acknowledge ${COMMAND_LABELS[key]} within ${
              COMMAND_TIMEOUT_MS / 1000
            }s. Verify device power, Wi-Fi, or reset the command.`,
            stuckCommand: key,
          });
          break;
        }
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [deviceControl]);

  const connectionStatus: ConnectionStatus = useMemo(() => {
    if (!isFirebaseConfigured) {
      return 'waiting';
    }
    if (capabilities.connectivityStatus === 'online') {
      return 'online';
    }
    if (!diagnosticHealth && capabilities.firebaseConnected) {
      return 'waiting';
    }
    return 'offline';
  }, [capabilities.connectivityStatus, capabilities.firebaseConnected, diagnosticHealth]);

  const handleLiveStatusUpdate = useCallback(
    (parsedLive: LiveStatusData | null) => {
      liveStatusRef.current = parsedLive;
      setLiveStatus(parsedLive);

      const sweepWin = probeSweepWindowRef.current;
      if (
        sweepWin.active &&
        sweepWin.acknowledgedAtMs !== null &&
        parsedLive &&
        parsedLive.sample_seq !== null &&
        (!sweepWin.sessionId || parsedLive.session_id === sweepWin.sessionId) &&
        (sweepWin.baselineSeq === null || parsedLive.sample_seq > sweepWin.baselineSeq)
      ) {
        sweepWin.active = false;
        clearProbeSweepDelayTimer();
        const ackTime = sweepWin.ackTimeLabel ?? formatTimestamp(Math.floor(Date.now() / 1000)).time;
        const probeValid =
          parsedLive.probe_connected &&
          parsedLive.resistance_ohms !== null &&
          parsedLive.resistance_ohms > 0;

        if (isFirebaseConfigured && database) {
          const db = database;
          const payload = buildCommandLogPayload(
            'probe_sweep',
            parsedLive,
            baselineOhmsRef.current,
            Math.floor(Date.now() / 1000)
          );
          void (async () => {
            try {
              const pushed = await push(ref(db, 'enclosure_logs'), payload);
              if (pushed.key) {
                recordProbeSweepId(pushed.key);
              }
              setCommandFeedback({
                type: probeValid ? 'acknowledged' : 'error',
                message: probeValid
                  ? `ESP32 Probe Sweep (#${parsedLive.sample_seq}) completed at ${ackTime} — ${parsedLive.resistance_ohms?.toFixed(4)} Ω logged.`
                  : `ESP32 Probe Sweep completed at ${ackTime}, but copper probe is disconnected / reading unavailable.`,
              });
            } catch (error) {
              const msg =
                error instanceof Error
                  ? error.message
                  : 'Failed to log Probe Sweep entry to /enclosure_logs.';
              setFirebaseError(msg);
            }
          })();
        }
      }
    },
    [clearProbeSweepDelayTimer, recordProbeSweepId]
  );

  const handleCorrosionFirebaseError = useCallback((message: string) => {
    setFirebaseError(message);
  }, []);

  // Preserve ESP32-published corrosion_drift_pct values and annotate manual captures & probe sweeps
  const logs = useMemo(
    () =>
      rawLogs.map((entry) => ({
        ...entry,
        trigger: getLogTrigger(entry, manualCaptureIdSet, probeSweepIdSet),
      })),
    [rawLogs, manualCaptureIdSet, probeSweepIdSet]
  );

  const latestLog = logs.length > 0 ? logs[0] : null;
  const latestVisualLog = useMemo(
    () => logs.find((entry) => Boolean(formatImageSrc(entry.image))) ?? latestLog,
    [logs, latestLog]
  );
  const feedbackPreviewLog = useMemo(
    () =>
      commandFeedback?.previewLogId
        ? logs.find((entry) => entry.id === commandFeedback.previewLogId) ?? null
        : null,
    [commandFeedback?.previewLogId, logs]
  );

  const dispatchCommand = useCallback(
    async (key: RemoteCommandKey) => {
      if (deviceControl[key] && timedOutCommand !== key) {
        return;
      }

      if (!isFirebaseConfigured || !database) {
        if (key === 'capture_now') {
          const entry = createSimulatedEntry(rawLogsRef.current, false, 'manual');
          rawLogsRef.current = [entry, ...rawLogsRef.current].slice(0, 20);
          setRawLogs(rawLogsRef.current);
          recordManualCaptureId(entry.id);
          setCommandFeedback({
            type: 'acknowledged',
            previewLogId: entry.id,
            message: `Manual Capture logged at ${formatTimestamp(entry.timestamp).time}.`,
          });
          return;
        }
        if (key === 'read_sensor_now') {
          const entry = createSimulatedEntry(rawLogsRef.current, false, 'probe_sweep');
          rawLogsRef.current = [entry, ...rawLogsRef.current].slice(0, 20);
          setRawLogs(rawLogsRef.current);
          recordProbeSweepId(entry.id);
          setCommandFeedback({
            type: 'acknowledged',
            message: `Probe Sweep logged to Telemetry Log at ${formatTimestamp(entry.timestamp).time}.`,
          });
          return;
        }
        setDeviceControl((prev) => ({ ...prev, [key]: true }));
        return;
      }

      if (
        !capabilities.firebaseConnected ||
        !capabilities.heartbeatFresh ||
        !capabilities.diagnosticsComplete ||
        !capabilities.websiteLink.isVerified ||
        !capabilities.controlsReady
      ) {
        setCommandFeedback({
          type: 'error',
          message:
            capabilities.lockReason ??
            'Hardware controls are locked until diagnostics, website handshake, and controls_ready pass.',
        });
        return;
      }

      if (key === 'capture_now' && !capabilities.canManualCapture) {
        setCommandFeedback({
          type: 'error',
          message:
            capabilities.captureDisableReason ??
            'Manual Capture is disabled until camera diagnostic image verification passes.',
        });
        return;
      }

      if (key === 'read_sensor_now' && !capabilities.canProbeSweep) {
        setCommandFeedback({
          type: 'error',
          message:
            capabilities.probeSweepDisableReason ??
            'Probe Sweep is currently locked.',
        });
        return;
      }

      setFirebaseError(null);
      setTimedOutCommand(null);
      setCommandFeedback(null);
      pendingSinceRef.current[key] = Date.now();
      manualResetKeysRef.current.delete(key);

      if (key === 'capture_now') {
        clearManualCaptureGraceTimer();
        manualCaptureWindowRef.current = {
          active: true,
          baselineIds: new Set(rawLogsRef.current.map((l) => l.id)),
          startedAtSec: Math.floor(Date.now() / 1000),
          sessionId: diagnosticHealth?.session_id ?? null,
          baselineLastCaptureId: diagnosticHealth?.last_capture_id ?? null,
          matchedLogId: null,
          acknowledgedAtMs: null,
          ackTimeLabel: null,
        };
      }

      if (key === 'read_sensor_now') {
        clearProbeSweepDelayTimer();
        probeSweepWindowRef.current = {
          active: true,
          baselineSeq: liveStatusRef.current?.sample_seq ?? null,
          sessionId: diagnosticHealth?.session_id ?? null,
          acknowledgedAtMs: null,
          ackTimeLabel: null,
        };
      }

      try {
        await update(ref(database, 'device_control'), { [key]: true });
      } catch (error) {
        delete pendingSinceRef.current[key];
        if (key === 'capture_now') {
          clearManualCaptureGraceTimer();
          manualCaptureWindowRef.current.active = false;
        }
        if (key === 'read_sensor_now') {
          clearProbeSweepDelayTimer();
          probeSweepWindowRef.current.active = false;
        }
        const msg =
          error instanceof Error ? error.message : `Failed to send ${key} command to Firebase.`;
        setFirebaseError(msg);
        setCommandFeedback({
          type: 'error',
          message: `Failed to send ${COMMAND_LABELS[key]}: ${msg}`,
        });
      }
    },
    [
      deviceControl,
      timedOutCommand,
      capabilities,
      recordManualCaptureId,
      recordProbeSweepId,
      clearManualCaptureGraceTimer,
    ]
  );

  const handleToggleFlash = useCallback(async () => {
    const nextFlash = !deviceControl.flash;
    if (!isFirebaseConfigured || !database) {
      setDeviceControl((prev) => ({ ...prev, flash: nextFlash }));
      return;
    }

    if (!capabilities.canFlash) {
      setCommandFeedback({
        type: 'error',
        message:
          capabilities.lockReason ??
          'Flash LED control is locked until system diagnostics complete.',
      });
      return;
    }

    setIsUpdatingFlash(true);
    setFirebaseError(null);
    try {
      await update(ref(database, 'device_control'), { flash: nextFlash });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to toggle Flash LED state.';
      setFirebaseError(msg);
      setCommandFeedback({ type: 'error', message: msg });
    } finally {
      setIsUpdatingFlash(false);
    }
  }, [deviceControl.flash, capabilities.canFlash, capabilities.lockReason]);

  const handleCaptureNow = useCallback(() => {
    void dispatchCommand('capture_now');
  }, [dispatchCommand]);

  const handleReadSensorNow = useCallback(() => {
    void dispatchCommand('read_sensor_now');
  }, [dispatchCommand]);

  const handleStartCalibration = useCallback(() => {
    if (
      calibrationActiveRef.current ||
      calibrationStatus === 'collecting' ||
      calibrationStatus === 'saving'
    ) {
      return;
    }

    if (!isFirebaseConfigured || !database) {
      setCalibrationStatus('error');
      setCalibrationProgress(0);
      setCalibrationMessage(null);
      setCalibrationNotice({
        type: 'error',
        message: 'Cannot calibrate baseline: Firebase Realtime Database is not configured.',
      });
      return;
    }

    if (!capabilities.canCalibrate || !diagnosticHealth) {
      setCalibrationStatus('error');
      setCalibrationProgress(0);
      setCalibrationMessage(null);
      setCalibrationNotice({
        type: 'error',
        message:
          capabilities.calibrationDisableReason ??
          'Cannot calibrate baseline until diagnostics complete and a valid current-session reading arrives.',
      });
      return;
    }

    collectorRef.current = createCalibrationCollector(
      liveStatus?.timestamp ?? 0,
      diagnosticHealth.session_id,
      diagnostics.serverNowMs
    );
    calibrationActiveRef.current = true;
    setCalibrationStatus('collecting');
    setCalibrationProgress(0);
    setCalibrationNotice(null);
    setCalibrationMessage(`Waiting for 5 distinct valid readings (0/${BASELINE_SAMPLE_TARGET})...`);
  }, [
    calibrationStatus,
    capabilities.canCalibrate,
    capabilities.calibrationDisableReason,
    diagnosticHealth,
    diagnostics.serverNowMs,
    liveStatus?.timestamp,
  ]);

  const handleCancelCalibration = useCallback(() => {
    calibrationActiveRef.current = false;
    collectorRef.current = createCalibrationCollector(0, diagnosticHealth?.session_id ?? null);
    setCalibrationStatus('idle');
    setCalibrationProgress(0);
    setCalibrationMessage(null);
    setCalibrationNotice(null);
  }, [diagnosticHealth?.session_id]);

  // Collect 5 valid, current-session /live_status samples on the website and save average to /device_config/baseline_ohms
  useEffect(() => {
    if (calibrationStatus !== 'collecting' || !calibrationActiveRef.current) {
      return;
    }

    if (
      !capabilities.firebaseConnected ||
      !capabilities.heartbeatFresh ||
      !capabilities.diagnosticsComplete ||
      !capabilities.websiteLink.isVerified ||
      !capabilities.controlsReady ||
      !diagnosticHealth
    ) {
      calibrationActiveRef.current = false;
      collectorRef.current = createCalibrationCollector(0, diagnosticHealth?.session_id ?? null);
      setCalibrationStatus('idle');
      setCalibrationProgress(0);
      setCalibrationMessage(null);
      setCalibrationNotice({
        type: 'error',
        message:
          'Calibration cleared: Firebase connection, device heartbeat, website link, or controls_ready was interrupted.',
      });
      return;
    }

    if (
      collectorRef.current.sessionId &&
      collectorRef.current.sessionId !== diagnosticHealth.session_id
    ) {
      calibrationActiveRef.current = false;
      collectorRef.current = createCalibrationCollector(0, diagnosticHealth.session_id);
      setCalibrationStatus('idle');
      setCalibrationProgress(0);
      setCalibrationMessage(null);
      setCalibrationNotice({
        type: 'error',
        message: 'Calibration cleared: diagnostic session changed — pending samples discarded.',
      });
      return;
    }

    if (!liveStatus) {
      return;
    }

    const { next, outcome, averageOhms } = tryCollectCalibrationSample(
      collectorRef.current,
      liveStatus,
      BASELINE_SAMPLE_TARGET,
      {
        activeSessionId: diagnosticHealth.session_id,
        serverNowMs: diagnostics.serverNowMs,
      }
    );

    if (outcome === 'ignored_stale_or_wrong_session') {
      setCalibrationMessage(
        `Waiting for fresh current-session reading (${collectorRef.current.samples.length}/${BASELINE_SAMPLE_TARGET})...`
      );
      return;
    }

    if (outcome === 'ignored_invalid') {
      collectorRef.current = next;
      setCalibrationProgress(0);
      if (!liveStatus.probe_connected) {
        setCalibrationMessage(
          `Probe disconnected — partial samples cleared (0/${BASELINE_SAMPLE_TARGET}).`
        );
      } else {
        setCalibrationMessage(
          `Invalid resistance reading — partial samples cleared (0/${BASELINE_SAMPLE_TARGET}).`
        );
      }
      return;
    }

    if (outcome === 'ignored_duplicate' || outcome === 'already_full') {
      return;
    }

    collectorRef.current = next;
    setCalibrationProgress(next.samples.length);

    if (outcome === 'collected') {
      const sampleVal = liveStatus.resistance_ohms?.toFixed(4) ?? '—';
      setCalibrationMessage(
        `Sample ${next.samples.length}/${BASELINE_SAMPLE_TARGET}: ${sampleVal} Ω`
      );
      return;
    }

    // 5 distinct valid readings collected -> save numeric arithmetic average to Firebase
    calibrationActiveRef.current = false;

    if (averageOhms === null || !Number.isFinite(averageOhms) || averageOhms <= 0) {
      collectorRef.current = createCalibrationCollector(0, diagnosticHealth.session_id);
      setCalibrationProgress(0);
      setCalibrationStatus('error');
      setCalibrationMessage(null);
      setCalibrationNotice({
        type: 'error',
        message: 'Calibration aborted: unable to compute a valid positive resistance average.',
      });
      return;
    }

    const numericBaseline = Number(averageOhms);
    setCalibrationStatus('saving');
    setCalibrationMessage(
      `Saving ${numericBaseline.toFixed(4)} Ω average to /device_config/baseline_ohms...`
    );

    void (async () => {
      try {
        if (!database) {
          throw new Error('Firebase Realtime Database is not initialized.');
        }
        await set(ref(database, 'device_config/baseline_ohms'), numericBaseline);
        collectorRef.current = createCalibrationCollector(0, diagnosticHealth.session_id);
        setCalibrationProgress(0);
        setCalibrationStatus('success');
        setCalibrationMessage(null);
        setCalibrationNotice({
          type: 'success',
          baselineOhms: numericBaseline,
          message: `Baseline calibrated and saved: ${numericBaseline.toFixed(4)} Ω (5-reading average).`,
        });
      } catch (error) {
        collectorRef.current = createCalibrationCollector(0, diagnosticHealth.session_id);
        setCalibrationProgress(0);
        setCalibrationStatus('error');
        setCalibrationMessage(null);
        const msg =
          error instanceof Error
            ? error.message
            : 'Failed to save /device_config/baseline_ohms in Firebase.';
        setCalibrationNotice({
          type: 'error',
          message: `Calibration save failed (previous baseline preserved): ${msg}`,
        });
      }
    })();
  }, [
    calibrationStatus,
    liveStatus,
    capabilities.firebaseConnected,
    capabilities.heartbeatFresh,
    capabilities.diagnosticsComplete,
    capabilities.websiteLink.isVerified,
    capabilities.controlsReady,
    diagnosticHealth,
    diagnostics.serverNowMs,
  ]);

  const handleResetStuckCommand = useCallback(async (key: RemoteCommandKey) => {
    if (!isFirebaseConfigured || !database) {
      setDeviceControl((prev) => ({ ...prev, [key]: false }));
      setTimedOutCommand(null);
      setCommandFeedback(null);
      return;
    }

    if (!capabilities.firebaseConnected || !capabilities.heartbeatFresh) {
      return;
    }

    manualResetKeysRef.current.add(key);
    delete pendingSinceRef.current[key];
    if (key === 'capture_now') {
      clearManualCaptureGraceTimer();
      manualCaptureWindowRef.current.active = false;
    }
    try {
      await update(ref(database, 'device_control'), { [key]: false });
      setTimedOutCommand(null);
      setCommandFeedback(null);
    } catch (error) {
      manualResetKeysRef.current.delete(key);
      setFirebaseError(
        error instanceof Error ? error.message : `Failed to reset ${key} flag in Firebase.`
      );
    }
  }, [clearManualCaptureGraceTimer, capabilities.firebaseConnected, capabilities.heartbeatFresh]);

  const handleExpandLog = useCallback((log: EnclosureLog) => {
    setSelectedLog(log);
  }, []);

  const handleCloseModal = useCallback(() => {
    setSelectedLog(null);
  }, []);

  const handleSelectCameraPreset = useCallback((preset: 'night' | 'normal') => {
    isCameraDraftDirtyRef.current = true;
    setIsCameraDraftDirty(true);
    setCameraDraft(getPresetSettings(preset));
  }, []);

  const handleRestoreRecommendedNight = useCallback(() => {
    isCameraDraftDirtyRef.current = true;
    setIsCameraDraftDirty(true);
    setCameraDraft(getPresetSettings('night'));
  }, []);

  const handleChangeCameraDraftField = useCallback(
    (patch: Partial<Omit<CameraSettings, 'preset'>>) => {
      isCameraDraftDirtyRef.current = true;
      setIsCameraDraftDirty(true);
      setCameraDraft((prev) => applyCameraDraftChange(prev, patch));
    },
    []
  );

  const handleApplyCameraConfig = useCallback(async () => {
    if (cameraConfigTrackerRef.current.pending !== null) {
      return;
    }

    if (!isFirebaseConfigured || !database) {
      return;
    }

    if (!capabilities.canApplyCameraConfig || !diagnosticHealth) {
      const rejectedTracker: CameraConfigTrackerState = {
        pending: null,
        unconfirmedTimeoutRequest: null,
        outcome: {
          kind: 'write_error',
          requestId: null,
          sessionId: diagnosticHealth?.session_id ?? null,
          message:
            capabilities.cameraConfigDisableReason ??
            'Cannot apply camera settings until device diagnostics, handshake, and controls_ready pass.',
          updatedAtMs: Date.now(),
        },
      };
      cameraConfigTrackerRef.current = rejectedTracker;
      setCameraConfigTracker(rejectedTracker);
      return;
    }

    const requestId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cam-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

    let commandPayload;
    try {
      commandPayload = buildCameraConfigCommand({
        requestId,
        sessionId: diagnosticHealth.session_id,
        settings: cameraDraft,
        sentAt: serverTimestamp(),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Invalid camera settings draft.';
      const invalidTracker: CameraConfigTrackerState = {
        pending: null,
        unconfirmedTimeoutRequest: null,
        outcome: {
          kind: 'rejected',
          requestId,
          sessionId: diagnosticHealth.session_id,
          message: msg,
          updatedAtMs: Date.now(),
        },
      };
      cameraConfigTrackerRef.current = invalidTracker;
      setCameraConfigTracker(invalidTracker);
      return;
    }

    const nextTracker = beginCameraConfigRequest({
      id: requestId,
      sessionId: diagnosticHealth.session_id,
      settings: commandPayload.settings,
      submittedAtMs: Date.now(),
    });
    cameraConfigTrackerRef.current = nextTracker;
    setCameraConfigTracker(nextTracker);
    setFirebaseError(null);

    try {
      await update(ref(database, 'device_control'), {
        camera_config: commandPayload,
      });
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Failed to write /device_control/camera_config.';
      const failedTracker: CameraConfigTrackerState = {
        pending: null,
        unconfirmedTimeoutRequest: null,
        outcome: {
          kind: 'write_error',
          requestId,
          sessionId: diagnosticHealth.session_id,
          message: `Firebase write error: ${msg}`,
          updatedAtMs: Date.now(),
        },
      };
      cameraConfigTrackerRef.current = failedTracker;
      setCameraConfigTracker(failedTracker);
      setFirebaseError(msg);
    }
  }, [
    capabilities.canApplyCameraConfig,
    capabilities.cameraConfigDisableReason,
    diagnosticHealth,
    cameraDraft,
  ]);

  const handleTakeTestCapture = useCallback(async () => {
    if (!isFirebaseConfigured || !database) {
      return;
    }
    if (
      !capabilities.canTakeTestCapture ||
      !diagnosticHealth ||
      !diagnosticHealth.camera_config?.settings ||
      !diagnosticHealth.camera_config.sensor_applied
    ) {
      setTestCaptureTrial({
        active: false,
        sessionId: diagnosticHealth?.session_id ?? '',
        expectedSettings: cameraDraft,
        baselineLogIds: new Set(),
        baselineCaptureIds: new Set(),
        startedAtMs: Date.now(),
        status: 'failed',
        matchedLogId: null,
        matchedCaptureId: null,
        message:
          capabilities.testCaptureDisableReason ??
          'Apply & save camera settings first and verify sensor status before taking a test capture.',
      });
      return;
    }

    const baselineLogIds = new Set(rawLogsRef.current.map((l) => l.id));
    const baselineCaptureIds = new Set(
      rawLogsRef.current
        .map((l) => l.capture_id)
        .filter((cid): cid is string => typeof cid === 'string' && cid.length > 0)
    );
    if (diagnosticHealth.last_capture_id) {
      baselineCaptureIds.add(diagnosticHealth.last_capture_id);
    }

    const initialTrial: TestCaptureTrialState = {
      active: true,
      sessionId: diagnosticHealth.session_id,
      expectedSettings: cloneCameraSettings(diagnosticHealth.camera_config.settings),
      baselineLogIds,
      baselineCaptureIds,
      startedAtMs: Date.now(),
      status: 'waiting_ack',
      matchedLogId: null,
      matchedCaptureId: null,
      message: 'Sending Manual Capture request (capture_now: true) without altering Flash LED...',
    };
    testCaptureTrialRef.current = initialTrial;
    setTestCaptureTrial(initialTrial);

    pendingSinceRef.current.capture_now = Date.now();
    manualResetKeysRef.current.delete('capture_now');
    clearManualCaptureGraceTimer();
    manualCaptureWindowRef.current = {
      active: true,
      baselineIds: new Set(rawLogsRef.current.map((l) => l.id)),
      startedAtSec: Math.floor(Date.now() / 1000),
      sessionId: diagnosticHealth.session_id,
      baselineLastCaptureId: diagnosticHealth.last_capture_id ?? null,
      matchedLogId: null,
      acknowledgedAtMs: null,
      ackTimeLabel: null,
    };

    try {
      await update(ref(database, 'device_control'), { capture_now: true });
    } catch (error) {
      delete pendingSinceRef.current.capture_now;
      manualCaptureWindowRef.current.active = false;
      const msg =
        error instanceof Error ? error.message : 'Failed to write capture_now to Firebase.';
      const failedTrial: TestCaptureTrialState = {
        ...initialTrial,
        active: false,
        status: 'failed',
        message: `Failed to trigger test capture: ${msg}`,
      };
      testCaptureTrialRef.current = failedTrial;
      setTestCaptureTrial(failedTrial);
      setFirebaseError(msg);
    }
  }, [
    capabilities.canTakeTestCapture,
    capabilities.testCaptureDisableReason,
    diagnosticHealth,
    cameraDraft,
    clearManualCaptureGraceTimer,
  ]);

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
        activeTab={activeTab}
        onTabChange={setActiveTab}
        connectionStatus={connectionStatus}
        connectivityStatus={isFirebaseConfigured ? capabilities.connectivityStatus : undefined}
        connectivityLabel={isFirebaseConfigured ? capabilities.connectivityLabel : undefined}
        diagnosticStatus={isFirebaseConfigured ? capabilities.healthStatus : undefined}
        healthLabel={isFirebaseConfigured ? capabilities.healthLabel : undefined}
        lastHeartbeatMs={isFirebaseConfigured ? (diagnosticHealth?.heartbeat_at ?? null) : null}
        lastHeartbeatSec={liveStatus?.timestamp ?? null}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      />

      <main className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 leading-tight">
              EnclosureGuard Console
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Pest Detection &amp; Copper ER Corrosion Monitoring
            </p>
          </div>

          {!isFirebaseConfigured && activeTab === 'dashboard' && (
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

        {activeTab === 'diagnostics' ? (
          <DiagnosticsTab
            isFirebaseConfigured={isFirebaseConfigured}
            health={diagnosticHealth}
            decodedImage={diagnostics.decodedImage}
            cameraDecodeStatus={diagnostics.cameraDecodeStatus}
            cameraDecodeError={diagnostics.cameraDecodeError}
            freshness={diagnosticFreshness}
            progress={diagnostics.progress}
            handshake={diagnostics.handshake}
            capabilities={capabilities}
            healthError={diagnostics.healthError}
            captureError={diagnostics.captureError}
            diagnosticLogs={diagnosticLogs}
            onClearDiagnosticLogs={handleClearDiagnosticLogs}
          />
        ) : activeTab === 'camera' ? (
          <CameraConfigTab
            isFirebaseConfigured={isFirebaseConfigured}
            health={diagnosticHealth}
            freshness={diagnosticFreshness}
            capabilities={capabilities}
            draft={cameraDraft}
            hasUnsavedChanges={hasUnsavedCameraDraft}
            isApplyingConfig={cameraConfigTracker.pending !== null}
            configOutcome={cameraConfigTracker.outcome}
            testCaptureTrial={testCaptureTrial}
            logs={logs}
            onSelectPreset={handleSelectCameraPreset}
            onRestoreRecommendedNight={handleRestoreRecommendedNight}
            onChangeDraftField={handleChangeCameraDraftField}
            onApplyAndSave={() => void handleApplyCameraConfig()}
            onTakeTestCapture={() => void handleTakeTestCapture()}
            onPreviewLog={handleExpandLog}
          />
        ) : activeTab === 'serial' ? (
          <SerialMonitorTab
            health={diagnosticHealth}
            liveStatus={liveStatus}
            freshness={diagnosticFreshness}
            handshake={diagnostics.handshake}
            capabilities={capabilities}
            serverNowMs={diagnostics.serverNowMs}
            serialBuffer={diagnostics.serialBuffer}
            autoScroll={diagnostics.autoScrollSerial}
            onToggleAutoScroll={diagnostics.setAutoScrollSerial}
            onTogglePause={diagnostics.toggleSerialPause}
            onClearLogs={diagnostics.clearSerialLogs}
            onExportText={diagnostics.exportSerialText}
          />
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-[412px_minmax(0,1fr)] gap-5 lg:items-stretch">
              <div>
                <LatestCaptureCard
                  latestLog={latestVisualLog}
                  isHistoricalStale={capabilities.isHistoricalStale}
                  onExpandImage={handleExpandLog}
                />
              </div>
              <div className="flex flex-col gap-5">
                <CorrosionMonitor
                  latestLog={latestLog}
                  liveStatus={liveStatus}
                  onLiveStatusUpdate={handleLiveStatusUpdate}
                  onFirebaseError={handleCorrosionFirebaseError}
                  baselineOhms={baselineOhms}
                />
                <RadarMonitorCard
                  health={diagnosticHealth}
                  liveStatus={liveStatus}
                  freshness={diagnosticFreshness}
                  isFirebaseConfigured={isFirebaseConfigured}
                />
                <RemoteControlPanel
                  control={deviceControl}
                  capabilities={capabilities}
                  isUpdatingFlash={isUpdatingFlash}
                  timedOutCommand={timedOutCommand}
                  commandFeedback={commandFeedback}
                  previewLog={feedbackPreviewLog}
                  onToggleFlash={handleToggleFlash}
                  onCaptureNow={handleCaptureNow}
                  onReadSensorNow={handleReadSensorNow}
                  onPreviewCapture={handleExpandLog}
                  onResetStuckCommand={handleResetStuckCommand}
                />
              </div>
            </div>

            <CorrosionExpandedPanel
              logs={logs}
              latestLog={latestLog}
              liveStatus={liveStatus}
              baselineOhms={baselineOhms}
              calibrationStatus={calibrationStatus}
              calibrationProgress={calibrationProgress}
              calibrationMessage={calibrationMessage}
              calibrationNotice={calibrationNotice}
              canCalibrate={capabilities.canCalibrate}
              calibrationDisableReason={capabilities.calibrationDisableReason}
              probeStartupFailed={capabilities.probeStartupFailed}
              onStartCalibration={handleStartCalibration}
              onCancelCalibration={handleCancelCalibration}
              isDark={isDark}
            />

            <TelemetryLogTable
              logs={logs}
              isHistoricalStale={capabilities.isHistoricalStale}
              onPreviewLog={handleExpandLog}
            />
          </>
        )}
      </main>

      <CapturePreviewModal log={selectedLog} onClose={handleCloseModal} />
    </div>
  );
}
