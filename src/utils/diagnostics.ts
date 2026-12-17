import { formatTimestamp, isValidResistanceReading, type LiveStatusData } from './telemetry';

export type DeviceHealthState = 'checking' | 'ready' | 'degraded';
export type HardwareCheckState = 'pending' | 'pass' | 'fail';
export type RadarCheckState = 'pending' | 'pass' | 'unverified';
export type CameraDecodeStatus = 'idle' | 'pending' | 'decoding' | 'verified' | 'failed';

export type OverallDiagnosticStatus =
  | 'firebase_disconnected'
  | 'waiting'
  | 'offline'
  | 'checking'
  | 'waiting_verification'
  | 'ready'
  | 'degraded';

export interface DeviceHealthData {
  session_id: string;
  state: DeviceHealthState;
  duration_ms: number;
  elapsed_ms: number;
  started_at: number;
  heartbeat_at: number;
  camera: HardwareCheckState;
  ina219: HardwareCheckState;
  probe: HardwareCheckState;
  radar: RadarCheckState;
  ina_samples: number;
  probe_samples: number;
  attempts: number;
  radar_out: boolean;
  radar_rising_edges: number;
  clock_synced: boolean;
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
  firebaseConnected: boolean;
  heartbeatFresh: boolean;
  diagnosticsComplete: boolean;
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

  return {
    session_id: sessionId,
    state,
    duration_ms: resolvedDurationMs,
    elapsed_ms: parseNonNegativeNumber(obj.elapsed_ms, 0),
    started_at: parseNonNegativeNumber(obj.started_at, 0),
    heartbeat_at: parseNonNegativeNumber(obj.heartbeat_at, 0),
    camera: parseHardwareCheckState(obj.camera),
    ina219: parseHardwareCheckState(obj.ina219),
    probe: parseHardwareCheckState(obj.probe),
    radar: parseRadarCheckState(obj.radar),
    ina_samples: Math.min(5, Math.floor(parseNonNegativeNumber(obj.ina_samples, 0))),
    probe_samples: Math.min(5, Math.floor(parseNonNegativeNumber(obj.probe_samples, 0))),
    attempts: Math.min(5, Math.floor(parseNonNegativeNumber(obj.attempts, 0))),
    radar_out: Boolean(obj.radar_out),
    radar_rising_edges: Math.floor(parseNonNegativeNumber(obj.radar_rising_edges, 0)),
    clock_synced: Boolean(obj.clock_synced),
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
    cleaned.startsWith('/') && !cleaned.startsWith('/9j/')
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
      firebaseConnected: false,
      heartbeatFresh: false,
      diagnosticsComplete: false,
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

  if (!firebaseConnected) {
    return {
      status: 'firebase_disconnected',
      statusLabel: 'Firebase Disconnected',
      firebaseConnected: false,
      heartbeatFresh: false,
      diagnosticsComplete: false,
      canFlash: false,
      canManualCapture: false,
      canProbeSweep: false,
      canCalibrate: false,
      probeStartupFailed: false,
      radarUnverified: false,
      cameraVerified: false,
      isHistoricalStale: true,
      warnings: ['Firebase disconnected; device status unknown'],
      lockReason: 'Firebase disconnected; device status unknown',
      captureDisableReason: 'Firebase disconnected; device status unknown',
      probeSweepDisableReason: 'Firebase disconnected; device status unknown',
      calibrationDisableReason: 'Firebase disconnected; device status unknown',
    };
  }

  if (!health) {
    return {
      status: 'waiting',
      statusLabel: 'Waiting for Device',
      firebaseConnected: true,
      heartbeatFresh: false,
      diagnosticsComplete: false,
      canFlash: false,
      canManualCapture: false,
      canProbeSweep: false,
      canCalibrate: false,
      probeStartupFailed: false,
      radarUnverified: false,
      cameraVerified: false,
      isHistoricalStale: true,
      warnings: ['Device offline / waiting for fresh heartbeat'],
      lockReason: 'Device offline / waiting for fresh heartbeat',
      captureDisableReason: 'Device offline / waiting for fresh heartbeat',
      probeSweepDisableReason: 'Device offline / waiting for fresh heartbeat',
      calibrationDisableReason: 'Device offline / waiting for fresh heartbeat',
    };
  }

  const freshness = evaluateHeartbeatFreshness(health, serverNowMs, staleThresholdMs);
  if (!freshness.isFresh) {
    const reason = freshness.reason ?? 'Device offline / waiting for fresh heartbeat';
    return {
      status: 'offline',
      statusLabel: 'Device Offline',
      firebaseConnected: true,
      heartbeatFresh: false,
      diagnosticsComplete: false,
      canFlash: false,
      canManualCapture: false,
      canProbeSweep: false,
      canCalibrate: false,
      probeStartupFailed: false,
      radarUnverified: false,
      cameraVerified: false,
      isHistoricalStale: true,
      warnings: [reason],
      lockReason: reason,
      captureDisableReason: reason,
      probeSweepDisableReason: reason,
      calibrationDisableReason: reason,
    };
  }

  const firmwareDurationReached = health.elapsed_ms >= health.duration_ms;
  const firmwareFinished =
    (health.state === 'ready' || health.state === 'degraded') && firmwareDurationReached;

  const cameraVerified = health.camera === 'pass' && cameraDecodeStatus === 'verified';
  const cameraStillVerifying =
    health.camera === 'pass' &&
    (cameraDecodeStatus === 'idle' ||
      cameraDecodeStatus === 'pending' ||
      cameraDecodeStatus === 'decoding');
  const cameraFailed =
    health.camera === 'fail' ||
    (health.camera === 'pass' && cameraDecodeStatus === 'failed');

  if (!firmwareFinished || cameraStillVerifying) {
    const progress = computeDiagnosticProgress(health, serverNowMs, true);
    const isWaitingVerification =
      progress.percent >= 100 || (firmwareFinished && cameraStillVerifying);
    const status: OverallDiagnosticStatus = isWaitingVerification
      ? 'waiting_verification'
      : 'checking';
    const lockReason = isWaitingVerification
      ? 'Waiting for verification — awaiting firmware completion and diagnostic JPEG decode'
      : 'System diagnostics in progress — hardware controls locked';
    return {
      status,
      statusLabel: isWaitingVerification ? 'Waiting for Verification' : 'System Checking',
      firebaseConnected: true,
      heartbeatFresh: true,
      diagnosticsComplete: false,
      canFlash: false,
      canManualCapture: false,
      canProbeSweep: false,
      canCalibrate: false,
      probeStartupFailed: false,
      radarUnverified: false,
      cameraVerified,
      isHistoricalStale: true,
      warnings: [],
      lockReason,
      captureDisableReason: lockReason,
      probeSweepDisableReason: lockReason,
      calibrationDisableReason: lockReason,
    };
  }

  // Diagnostics finished with fresh heartbeat and camera verification resolved
  const warnings: string[] = [];
  if (health.camera === 'fail') {
    warnings.push('ESP32-CAM diagnostic check failed — manual capture disabled.');
  } else if (cameraFailed) {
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
      'RCWL-0516 Radar unverified — no test motion rising edge occurred during the 30s check.'
    );
  }
  if (health.state === 'degraded' && warnings.length === 0) {
    warnings.push(health.message || 'ESP32 reported degraded diagnostic state.');
  }

  const allPassed =
    health.state === 'ready' &&
    cameraVerified &&
    health.ina219 === 'pass' &&
    health.probe === 'pass' &&
    health.radar === 'pass';

  const status: OverallDiagnosticStatus = allPassed ? 'ready' : 'degraded';
  const statusLabel = allPassed ? 'System Ready' : 'System Degraded';

  const canFlash = true;
  const canManualCapture = cameraVerified;
  const canProbeSweep = health.ina219 === 'pass';

  const liveMatchesSession = Boolean(
    liveStatus && liveStatus.session_id && liveStatus.session_id === health.session_id
  );
  const liveProbeFreshAndConnected = Boolean(
    liveMatchesSession &&
      liveStatus &&
      liveStatus.probe_connected &&
      isValidResistanceReading(liveStatus.resistance_ohms) &&
      (liveStatus.sampled_at === null ||
        serverNowMs - liveStatus.sampled_at <= staleThresholdMs)
  );
  const canCalibrate = health.ina219 === 'pass' && liveProbeFreshAndConnected;

  let captureDisableReason: string | null = null;
  if (!canManualCapture) {
    captureDisableReason =
      health.camera === 'fail'
        ? 'Manual Capture disabled: ESP32-CAM check failed'
        : 'Manual Capture disabled: diagnostic JPEG verification failed';
  }

  let probeSweepDisableReason: string | null = null;
  if (!canProbeSweep) {
    probeSweepDisableReason = 'Probe Sweep disabled: INA219 I2C check failed';
  }

  let calibrationDisableReason: string | null = null;
  if (health.ina219 !== 'pass') {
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
    firebaseConnected: true,
    heartbeatFresh: true,
    diagnosticsComplete: true,
    canFlash,
    canManualCapture,
    canProbeSweep,
    canCalibrate,
    probeStartupFailed: health.probe !== 'pass',
    radarUnverified: health.radar === 'unverified',
    cameraVerified,
    isHistoricalStale: false,
    warnings,
    lockReason: null,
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
