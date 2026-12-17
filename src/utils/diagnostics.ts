import { formatTimestamp, isValidResistanceReading, type LiveStatusData } from './telemetry';

export type DeviceHealthState = 'checking' | 'ready' | 'degraded';
export type HardwareCheckState = 'pending' | 'pass' | 'fail';
export type CameraUploadState = 'pending' | 'pass' | 'fail' | 'unverified';
export type RadarCheckState = 'pending' | 'pass' | 'unverified';
export type CameraDecodeStatus = 'idle' | 'pending' | 'decoding' | 'verified' | 'failed';
export type ConnectivityIndicatorStatus = 'online' | 'offline' | 'unknown';

export type OverallDiagnosticStatus =
  | 'firebase_disconnected'
  | 'waiting'
  | 'offline'
  | 'checking'
  | 'waiting_verification'
  | 'ready'
  | 'degraded'
  | 'fault';

export interface DeviceHealthData {
  session_id: string;
  state: DeviceHealthState;
  duration_ms: number;
  elapsed_ms: number;
  started_at: number;
  heartbeat_at: number;
  camera: HardwareCheckState;
  camera_local: HardwareCheckState;
  camera_upload: CameraUploadState;
  ina219: HardwareCheckState;
  probe: HardwareCheckState;
  radar: RadarCheckState;
  ina_samples: number;
  probe_samples: number;
  attempts: number;
  radar_out: boolean;
  radar_rising_edges: number;
  clock_synced: boolean;
  controls_ready: boolean;
  message: string;
}

export interface DiagnosticCaptureData {
  session_id: string;
  captured_at: number;
  width: number;
  height: number;
  jpeg_bytes: number;
  image: string;
}

export interface DecodedDiagnosticImage {
  session_id: string;
  captured_at: number;
  dataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  jpegBytes: number;
}

export interface HeartbeatFreshness {
  isFresh: boolean;
  isMissing: boolean;
  isFutureInvalid: boolean;
  isStale: boolean;
  ageMs: number | null;
  reason: string | null;
}

export interface DiagnosticProgressInfo {
  elapsedMs: number;
  durationMs: number;
  remainingMs: number;
  percent: number;
  reachedDuration: boolean;
  overtime: boolean;
}

export interface HardwareCapabilities {
  status: OverallDiagnosticStatus;
  statusLabel: string;
  connectivityStatus: ConnectivityIndicatorStatus;
  connectivityLabel: string;
  healthStatus: OverallDiagnosticStatus;
  healthLabel: string;
  firebaseConnected: boolean;
  heartbeatFresh: boolean;
  diagnosticsComplete: boolean;
  controlsReady: boolean;
  isSystemFault: boolean;
  canFlash: boolean;
  canManualCapture: boolean;
  canProbeSweep: boolean;
  canCalibrate: boolean;
  probeStartupFailed: boolean;
  radarUnverified: boolean;
  cameraVerified: boolean;
  isHistoricalStale: boolean;
  warnings: string[];
  lockReason: string | null;
  captureDisableReason: string | null;
  probeSweepDisableReason: string | null;
  calibrationDisableReason: string | null;
}

export const DIAGNOSTIC_HEARTBEAT_STALE_MS = 60000;
export const DIAGNOSTIC_FUTURE_SKEW_MS = 15000;
export const DIAGNOSTIC_IMAGE_WAIT_TIMEOUT_MS = 12000;
export const DEFAULT_DIAGNOSTIC_DURATION_MS = 30000;

function parseNonNegativeNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') {
    return fallback;
  }
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function parseHardwareCheckState(value: unknown): HardwareCheckState {
  if (value === 'pass' || value === 'fail' || value === 'pending') {
    return value;
  }
  return 'pending';
}

function parseCameraUploadState(value: unknown, fallbackCamera: HardwareCheckState): CameraUploadState {
  if (value === 'pass' || value === 'fail' || value === 'unverified' || value === 'pending') {
    return value;
  }
  return fallbackCamera === 'pass' ? 'pass' : 'pending';
}

function parseRadarCheckState(value: unknown): RadarCheckState {
  if (value === 'pass' || value === 'unverified' || value === 'pending') {
    return value;
  }
  return 'pending';
}

export function parseDeviceHealth(raw: unknown): DeviceHealthData | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const sessionId = typeof obj.session_id === 'string' ? obj.session_id.trim() : '';
  if (!sessionId) {
    return null;
  }

  const rawState = obj.state;
  const state: DeviceHealthState =
    rawState === 'ready' || rawState === 'degraded' || rawState === 'checking'
      ? rawState
      : 'checking';

  const durationMs = parseNonNegativeNumber(obj.duration_ms, DEFAULT_DIAGNOSTIC_DURATION_MS);
  const resolvedDurationMs = durationMs > 0 ? durationMs : DEFAULT_DIAGNOSTIC_DURATION_MS;

  const camera = parseHardwareCheckState(obj.camera);
  const cameraLocal =
    obj.camera_local !== undefined ? parseHardwareCheckState(obj.camera_local) : camera;
  const cameraUpload = parseCameraUploadState(obj.camera_upload, camera);

  return {
    session_id: sessionId,
    state,
    duration_ms: resolvedDurationMs,
    elapsed_ms: parseNonNegativeNumber(obj.elapsed_ms, 0),
    started_at: parseNonNegativeNumber(obj.started_at, 0),
    heartbeat_at: parseNonNegativeNumber(obj.heartbeat_at, 0),
    camera,
    camera_local: cameraLocal,
    camera_upload: cameraUpload,
    ina219: parseHardwareCheckState(obj.ina219),
    probe: parseHardwareCheckState(obj.probe),
    radar: parseRadarCheckState(obj.radar),
    ina_samples: Math.min(5, Math.floor(parseNonNegativeNumber(obj.ina_samples, 0))),
    probe_samples: Math.min(5, Math.floor(parseNonNegativeNumber(obj.probe_samples, 0))),
    attempts: Math.min(5, Math.floor(parseNonNegativeNumber(obj.attempts, 0))),
    radar_out: Boolean(obj.radar_out),
    radar_rising_edges: Math.floor(parseNonNegativeNumber(obj.radar_rising_edges, 0)),
    clock_synced: Boolean(obj.clock_synced),
    controls_ready: Boolean(obj.controls_ready),
    message: typeof obj.message === 'string' ? obj.message.trim() : '',
  };
}

export function parseDiagnosticCapture(raw: unknown): DiagnosticCaptureData | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const sessionId = typeof obj.session_id === 'string' ? obj.session_id.trim() : '';
  if (!sessionId) {
    return null;
  }

  return {
    session_id: sessionId,
    captured_at: parseNonNegativeNumber(obj.captured_at, 0),
    width: Math.floor(parseNonNegativeNumber(obj.width, 0)),
    height: Math.floor(parseNonNegativeNumber(obj.height, 0)),
    jpeg_bytes: Math.floor(parseNonNegativeNumber(obj.jpeg_bytes, 0)),
    image: typeof obj.image === 'string' ? obj.image : '',
  };
}

export function buildDiagnosticImageDataUrl(rawImage: string | null | undefined): string | null {
  if (!rawImage || typeof rawImage !== 'string') {
    return null;
  }
  const cleaned = rawImage.replace(/\s+/g, '');
  if (!cleaned) {
    return null;
  }
  // Contract specifies raw Base64 JPEG string without data URL prefix; reject non-base64/http URLs
  if (
    cleaned.startsWith('data:') ||
    cleaned.startsWith('http://') ||
    cleaned.startsWith('https://') ||
    (cleaned.startsWith('/') && !cleaned.startsWith('/9j/'))
  ) {
    return null;
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
    return null;
  }
  return `data:image/jpeg;base64,${cleaned}`;
}

export function isDiagnosticCaptureMatchingSession(
  capture: DiagnosticCaptureData | null,
  health: DeviceHealthData | null
): boolean {
  if (!capture || !health) {
    return false;
  }
  if (!capture.session_id || capture.session_id !== health.session_id) {
    return false;
  }
  if (health.started_at <= 0 || capture.captured_at <= 0) {
    return false;
  }
  if (capture.captured_at < health.started_at) {
    return false;
  }
  return Boolean(buildDiagnosticImageDataUrl(capture.image));
}

export function evaluateHeartbeatFreshness(
  health: DeviceHealthData | null,
  serverNowMs: number,
  staleThresholdMs = DIAGNOSTIC_HEARTBEAT_STALE_MS,
  futureSkewMs = DIAGNOSTIC_FUTURE_SKEW_MS
): HeartbeatFreshness {
  if (!health || !Number.isFinite(health.heartbeat_at) || health.heartbeat_at <= 0) {
    return {
      isFresh: false,
      isMissing: true,
      isFutureInvalid: false,
      isStale: false,
      ageMs: null,
      reason: 'Device offline / waiting for fresh heartbeat',
    };
  }

  if (health.heartbeat_at - serverNowMs > futureSkewMs) {
    return {
      isFresh: false,
      isMissing: false,
      isFutureInvalid: true,
      isStale: false,
      ageMs: health.heartbeat_at - serverNowMs,
      reason: 'Invalid future heartbeat timestamp received',
    };
  }

  if (health.started_at > 0 && health.started_at - serverNowMs > futureSkewMs) {
    return {
      isFresh: false,
      isMissing: false,
      isFutureInvalid: true,
      isStale: false,
      ageMs: null,
      reason: 'Invalid future session start timestamp received',
    };
  }

  const ageMs = Math.max(0, serverNowMs - health.heartbeat_at);
  if (ageMs > staleThresholdMs) {
    return {
      isFresh: false,
      isMissing: false,
      isFutureInvalid: false,
      isStale: true,
      ageMs,
      reason: 'Device offline / waiting for fresh heartbeat',
    };
  }

  return {
    isFresh: true,
    isMissing: false,
    isFutureInvalid: false,
    isStale: false,
    ageMs,
    reason: null,
  };
}

export function computeDiagnosticProgress(
  health: DeviceHealthData | null,
  serverNowMs: number,
  heartbeatFresh = true
): DiagnosticProgressInfo {
  if (!health) {
    return {
      elapsedMs: 0,
      durationMs: DEFAULT_DIAGNOSTIC_DURATION_MS,
      remainingMs: DEFAULT_DIAGNOSTIC_DURATION_MS,
      percent: 0,
      reachedDuration: false,
      overtime: false,
    };
  }

  const durationMs =
    health.duration_ms > 0 ? health.duration_ms : DEFAULT_DIAGNOSTIC_DURATION_MS;
  let effectiveElapsedMs = Math.max(0, health.elapsed_ms);

  // Only interpolate forward between heartbeats while firmware is actively checking and fresh
  if (
    health.state === 'checking' &&
    heartbeatFresh &&
    health.heartbeat_at > 0 &&
    serverNowMs >= health.heartbeat_at
  ) {
    const sinceHeartbeat = Math.min(15000, serverNowMs - health.heartbeat_at);
    effectiveElapsedMs = Math.max(effectiveElapsedMs, health.elapsed_ms + sinceHeartbeat);
  }

  const reachedDuration = health.elapsed_ms >= durationMs;
  const remainingMs = Math.max(0, durationMs - effectiveElapsedMs);
  const percent = Math.min(100, Math.round((effectiveElapsedMs / durationMs) * 100));
  const overtime = health.state === 'checking' && effectiveElapsedMs > durationMs;

  return {
    elapsedMs: effectiveElapsedMs,
    durationMs,
    remainingMs,
    percent,
    reachedDuration,
    overtime,
  };
}

interface HealthEvaluationSummary {
  healthStatus: OverallDiagnosticStatus;
  healthLabel: string;
  diagnosticsComplete: boolean;
  cameraVerified: boolean;
  isSystemFault: boolean;
  warnings: string[];
}

function evaluateHealthSummary(
  health: DeviceHealthData | null,
  cameraDecodeStatus: CameraDecodeStatus
): HealthEvaluationSummary {
  if (!health) {
    return {
      healthStatus: 'waiting',
      healthLabel: 'Status Unavailable',
      diagnosticsComplete: false,
      cameraVerified: false,
      isSystemFault: false,
      warnings: [],
    };
  }

  const firmwareDurationReached = health.elapsed_ms >= health.duration_ms;
  const firmwareChecking = health.state === 'checking' || !firmwareDurationReached;

  const cameraUploadFailedOrUnverified =
    health.camera_upload === 'fail' || health.camera_upload === 'unverified';
  const cameraUploadExpected = health.camera === 'pass' || health.camera_upload === 'pass';

  const cameraVerified =
    health.camera === 'pass' &&
    health.camera_local === 'pass' &&
    health.camera_upload === 'pass' &&
    cameraDecodeStatus === 'verified';

  const cameraStillVerifying =
    !cameraUploadFailedOrUnverified &&
    health.camera !== 'fail' &&
    cameraUploadExpected &&
    (cameraDecodeStatus === 'idle' ||
      cameraDecodeStatus === 'pending' ||
      cameraDecodeStatus === 'decoding');

  if (firmwareChecking) {
    return {
      healthStatus: 'checking',
      healthLabel: 'Checking',
      diagnosticsComplete: false,
      cameraVerified,
      isSystemFault: false,
      warnings: [],
    };
  }

  if (cameraStillVerifying) {
    return {
      healthStatus: 'waiting_verification',
      healthLabel: 'Waiting for Verification',
      diagnosticsComplete: false,
      cameraVerified: false,
      isSystemFault: false,
      warnings: [],
    };
  }

  const warnings: string[] = [];

  if (health.camera_local === 'pass' && cameraUploadFailedOrUnverified) {
    warnings.push(
      'Camera capture passed — Firebase image upload failed/not verified; manual capture disabled.'
    );
  } else if (health.camera_local === 'fail') {
    warnings.push('ESP32-CAM local capture check failed — manual capture disabled.');
  } else if (
    health.camera === 'fail' ||
    (cameraUploadExpected && cameraDecodeStatus === 'failed')
  ) {
    warnings.push(
      'Diagnostic JPEG capture did not match or failed browser decode — manual capture disabled.'
    );
  }

  if (health.ina219 !== 'pass') {
    warnings.push(
      `INA219 I2C sensor check failed (${health.ina_samples}/5 register checks) — Probe Sweep and calibration disabled.`
    );
  }

  if (health.probe !== 'pass') {
    warnings.push(
      `Startup copper probe check failed (${health.probe_samples}/5 valid readings) — check probe wiring before calibration.`
    );
  }

  if (health.radar === 'unverified') {
    warnings.push(
      'RCWL-0516 Radar unverified — no test motion rising edge occurred during diagnostics. An unverified radar is not proof that it is defective.'
    );
  }

  const allPassed =
    health.state === 'ready' &&
    cameraVerified &&
    health.ina219 === 'pass' &&
    health.probe === 'pass' &&
    health.radar === 'pass';

  const noLocalCheckVerified =
    health.camera_local !== 'pass' &&
    health.ina219 !== 'pass' &&
    health.probe !== 'pass' &&
    health.radar !== 'pass';

  if (allPassed) {
    return {
      healthStatus: 'ready',
      healthLabel: 'System Ready',
      diagnosticsComplete: true,
      cameraVerified: true,
      isSystemFault: false,
      warnings,
    };
  }

  if (noLocalCheckVerified) {
    warnings.unshift(
      'System Fault: no local hardware check verified during diagnostics. An unverified radar is not proof that it is defective.'
    );
    return {
      healthStatus: 'fault',
      healthLabel: 'System Fault',
      diagnosticsComplete: true,
      cameraVerified: false,
      isSystemFault: true,
      warnings,
    };
  }

  if (health.state === 'degraded' && warnings.length === 0) {
    warnings.push(health.message || 'ESP32 reported degraded diagnostic state.');
  }

  return {
    healthStatus: 'degraded',
    healthLabel: 'System Degraded',
    diagnosticsComplete: true,
    cameraVerified,
    isSystemFault: false,
    warnings,
  };
}

export interface EvaluateCapabilitiesInput {
  isFirebaseConfigured: boolean;
  firebaseConnected: boolean;
  health: DeviceHealthData | null;
  liveStatus: LiveStatusData | null;
  cameraDecodeStatus: CameraDecodeStatus;
  serverNowMs: number;
  staleThresholdMs?: number;
}

export function evaluateHardwareCapabilities({
  isFirebaseConfigured,
  firebaseConnected,
  health,
  liveStatus,
  cameraDecodeStatus,
  serverNowMs,
  staleThresholdMs = DIAGNOSTIC_HEARTBEAT_STALE_MS,
}: EvaluateCapabilitiesInput): HardwareCapabilities {
  if (!isFirebaseConfigured) {
    return {
      status: 'waiting',
      statusLabel: 'Demo Mode (No Firebase)',
      connectivityStatus: 'offline',
      connectivityLabel: 'Demo Mode',
      healthStatus: 'waiting',
      healthLabel: 'Demo Mode',
      firebaseConnected: false,
      heartbeatFresh: false,
      diagnosticsComplete: false,
      controlsReady: false,
      isSystemFault: false,
      canFlash: true,
      canManualCapture: true,
      canProbeSweep: true,
      canCalibrate: false,
      probeStartupFailed: false,
      radarUnverified: false,
      cameraVerified: false,
      isHistoricalStale: false,
      warnings: [],
      lockReason: null,
      captureDisableReason: null,
      probeSweepDisableReason: null,
      calibrationDisableReason: 'Calibration requires Firebase RTDB configuration.',
    };
  }

  const freshness = evaluateHeartbeatFreshness(health, serverNowMs, staleThresholdMs);
  const heartbeatFresh = Boolean(health && freshness.isFresh);
  const healthSummary = evaluateHealthSummary(health, cameraDecodeStatus);

  const connectivityStatus: ConnectivityIndicatorStatus = !firebaseConnected
    ? 'unknown'
    : heartbeatFresh
      ? 'online'
      : 'offline';

  const connectivityLabel =
    connectivityStatus === 'online'
      ? 'Device Online'
      : connectivityStatus === 'unknown'
        ? 'Status Unknown'
        : 'Device Offline';

  const controlsReady = Boolean(health?.controls_ready);
  const commandsUnlocked =
    firebaseConnected && heartbeatFresh && healthSummary.diagnosticsComplete && controlsReady;

  let lockReason: string | null = null;
  if (!firebaseConnected) {
    lockReason = 'Browser Firebase disconnected — current device status unknown';
  } else if (!health || !heartbeatFresh) {
    lockReason = freshness.reason ?? 'Device offline / waiting for fresh heartbeat';
  } else if (!healthSummary.diagnosticsComplete) {
    lockReason =
      healthSummary.healthStatus === 'waiting_verification'
        ? 'Waiting for verification — awaiting firmware completion and diagnostic JPEG decode'
        : 'System diagnostics in progress — hardware controls locked';
  } else if (!controlsReady) {
    lockReason =
      'Waiting for ESP32 to clear obsolete commands (controls_ready: false) — health reports continue updating';
  }

  const status: OverallDiagnosticStatus = !firebaseConnected
    ? 'firebase_disconnected'
    : !health
      ? 'waiting'
      : !heartbeatFresh
        ? 'offline'
        : healthSummary.healthStatus;

  const statusLabel = !firebaseConnected
    ? 'Status Unknown'
    : !health
      ? 'Waiting for Device'
      : !heartbeatFresh
        ? 'Device Offline'
        : healthSummary.healthLabel;

  const canFlash = commandsUnlocked;
  const canManualCapture = commandsUnlocked && healthSummary.cameraVerified;
  const canProbeSweep = commandsUnlocked && health?.ina219 === 'pass';

  const liveMatchesSession = Boolean(
    health && liveStatus && liveStatus.session_id && liveStatus.session_id === health.session_id
  );
  const liveProbeFreshAndConnected = Boolean(
    liveMatchesSession &&
      liveStatus &&
      liveStatus.probe_connected &&
      isValidResistanceReading(liveStatus.resistance_ohms) &&
      (liveStatus.sampled_at === null ||
        serverNowMs - liveStatus.sampled_at <= staleThresholdMs)
  );
  const canCalibrate =
    commandsUnlocked && health?.ina219 === 'pass' && liveProbeFreshAndConnected;

  let captureDisableReason: string | null = null;
  if (!commandsUnlocked) {
    captureDisableReason = lockReason;
  } else if (!canManualCapture && health) {
    if (
      health.camera_local === 'pass' &&
      (health.camera_upload === 'fail' || health.camera_upload === 'unverified')
    ) {
      captureDisableReason =
        'Manual Capture disabled: Camera capture passed — Firebase image upload failed/not verified';
    } else if (health.camera_local === 'fail' || health.camera === 'fail') {
      captureDisableReason = 'Manual Capture disabled: ESP32-CAM check failed';
    } else {
      captureDisableReason = 'Manual Capture disabled: diagnostic JPEG verification failed';
    }
  }

  let probeSweepDisableReason: string | null = null;
  if (!commandsUnlocked) {
    probeSweepDisableReason = lockReason;
  } else if (!canProbeSweep) {
    probeSweepDisableReason = 'Probe Sweep disabled: INA219 I2C check failed';
  }

  let calibrationDisableReason: string | null = null;
  if (!commandsUnlocked) {
    calibrationDisableReason = lockReason;
  } else if (health?.ina219 !== 'pass') {
    calibrationDisableReason = 'Calibration disabled: INA219 I2C check failed';
  } else if (!liveMatchesSession) {
    calibrationDisableReason =
      'Calibration waiting for fresh current-session reading on /live_status';
  } else if (!liveStatus?.probe_connected || !isValidResistanceReading(liveStatus.resistance_ohms)) {
    calibrationDisableReason =
      'Calibration disabled: copper probe disconnected or invalid reading';
  } else if (
    liveStatus.sampled_at !== null &&
    serverNowMs - liveStatus.sampled_at > staleThresholdMs
  ) {
    calibrationDisableReason = 'Calibration disabled: /live_status sample is stale';
  }

  return {
    status,
    statusLabel,
    connectivityStatus,
    connectivityLabel,
    healthStatus: healthSummary.healthStatus,
    healthLabel: healthSummary.healthLabel,
    firebaseConnected,
    heartbeatFresh,
    diagnosticsComplete: healthSummary.diagnosticsComplete,
    controlsReady,
    isSystemFault: healthSummary.isSystemFault,
    canFlash,
    canManualCapture,
    canProbeSweep,
    canCalibrate,
    probeStartupFailed: Boolean(health && healthSummary.diagnosticsComplete && health.probe !== 'pass'),
    radarUnverified: Boolean(health && healthSummary.diagnosticsComplete && health.radar === 'unverified'),
    cameraVerified: healthSummary.cameraVerified,
    isHistoricalStale: !firebaseConnected || !heartbeatFresh || !healthSummary.diagnosticsComplete,
    warnings: healthSummary.warnings,
    lockReason,
    captureDisableReason,
    probeSweepDisableReason,
    calibrationDisableReason,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function formatEpochMs(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) {
    return '—';
  }
  return formatTimestamp(epochMs).full;
}
