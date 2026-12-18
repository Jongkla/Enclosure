import {
  formatTimestamp,
  isLiveStatusFresh,
  isValidResistanceReading,
  type LiveStatusData,
} from './telemetry';
import { parseSerialTail, type SerialTailSnapshot } from './serialMonitor';
import {
  CAMERA_TUNING_FIRMWARE_VERSION,
  parseDeviceCameraConfigStatus,
  parseStrictCameraSettings,
  type CameraSettings,
  type DeviceCameraConfigStatus,
} from './cameraTuning';

export type DeviceHealthState = 'checking' | 'ready' | 'degraded';
export type HardwareCheckState = 'pending' | 'pass' | 'fail';
export type CorrosionUnitState = 'pending' | 'pass' | 'fail' | 'unverified';
export type CameraUploadState = 'pending' | 'pass' | 'fail' | 'unverified';
export type RadarState = 'monitoring' | 'pass' | 'unverified' | 'pending';
export type WebsiteState = 'waiting' | 'connected' | 'stale';
export type LastCaptureStatus = 'none' | 'pending' | 'pass' | 'fail';
export type LastCaptureSource = 'none' | 'Diagnostic' | 'Manual' | 'Scheduled' | 'Motion';
export type CameraDecodeStatus = 'idle' | 'pending' | 'decoding' | 'verified' | 'failed';
export type ConnectivityIndicatorStatus = 'online' | 'delayed' | 'offline' | 'unknown';

export type OverallDiagnosticStatus =
  | 'firebase_disconnected'
  | 'waiting'
  | 'delayed'
  | 'offline'
  | 'checking'
  | 'waiting_verification'
  | 'legacy_firmware'
  | 'ready'
  | 'degraded'
  | 'fault';

export const EXPECTED_FIRMWARE_VERSION = 'optimized-1.1';
export const SUPPORTED_FIRMWARE_VERSIONS = [
  EXPECTED_FIRMWARE_VERSION,
  CAMERA_TUNING_FIRMWARE_VERSION,
] as const;
export const HEARTBEAT_FRESH_MS = 20000;
export const HEARTBEAT_DELAYED_MAX_MS = 60000;
export const DIAGNOSTIC_HEARTBEAT_STALE_MS = HEARTBEAT_DELAYED_MAX_MS;
export const WEBSITE_LINK_STALE_MS = 30000;
export const WEBSITE_HANDSHAKE_TIMEOUT_MS = 30000;
export const WEBSITE_HANDSHAKE_INTERVAL_MS = 5000;
export const DIAGNOSTIC_FUTURE_SKEW_MS = 15000;
export const DIAGNOSTIC_IMAGE_WAIT_TIMEOUT_MS = 12000;
export const DEFAULT_DIAGNOSTIC_DURATION_MS = 30000;

export interface DeviceHealthData {
  firmware_version: string | null;
  boot_id: string | null;
  isOptimizedFirmware: boolean;
  supportsCameraTuning: boolean;
  camera_config: DeviceCameraConfigStatus | null;
  session_id: string;
  state: DeviceHealthState;
  duration_ms: number;
  elapsed_ms: number;
  started_at: number;
  heartbeat_at: number;
  camera: HardwareCheckState;
  camera_local: HardwareCheckState;
  camera_upload: CameraUploadState;
  camera_received: boolean;
  camera_capture_id: string | null;
  last_capture_status: LastCaptureStatus;
  last_capture_source: LastCaptureSource;
  last_capture_id: string | null;
  corrosion_sensor: CorrosionUnitState;
  corrosion_live: HardwareCheckState;
  attempts: number;
  probe_samples: number;
  // Legacy compatibility fields (not rendered as separate cards)
  ina219: HardwareCheckState;
  probe: HardwareCheckState;
  ina_samples: number;
  radar: RadarState;
  radar_out: boolean;
  radar_rising_edges: number;
  website_state: WebsiteState;
  website_echo_id: string | null;
  website_ack_id: string | null;
  website_ack_age_ms: number | null;
  website_rtt_ms: number | null;
  wifi_connected: boolean | null;
  wifi_rssi_dbm: number | null;
  free_heap_bytes: number | null;
  uptime_ms: number | null;
  flash_on: boolean | null;
  probe_connected: boolean | null;
  resistance_ohms: number | null;
  clock_synced: boolean;
  controls_ready: boolean;
  message: string;
  serial_tail: SerialTailSnapshot | null;
}

export interface DiagnosticCaptureData {
  session_id: string;
  capture_id: string | null;
  captured_at: number;
  width: number;
  height: number;
  jpeg_bytes: number;
  camera_settings?: CameraSettings | null;
  camera_settings_applied?: boolean | null;
  image: string;
}

export interface DecodedDiagnosticImage {
  session_id: string;
  capture_id: string | null;
  captured_at: number;
  dataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  jpegBytes: number;
}

export interface HeartbeatFreshness {
  isFresh: boolean;
  isDelayed: boolean;
  isOffline: boolean;
  isMissing: boolean;
  isFutureInvalid: boolean;
  isStale: boolean;
  ageMs: number | null;
  reason: string | null;
}

export interface BrowserHandshakeState {
  status: 'idle' | 'probing' | 'acking' | 'connected' | 'unverified' | 'timed_out';
  isLeaderTab: boolean;
  currentTestId: string | null;
  confirmedTestId: string | null;
  confirmedSessionId: string | null;
  confirmedAtServerMs: number | null;
  rttMs: number | null;
  lastError: string | null;
}

export interface WebsiteLinkStatus {
  isVerified: boolean;
  state: 'connected' | 'unverified' | 'stale' | 'unknown';
  label: string;
  rttMs: number | null;
  ackAgeMs: number | null;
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
  heartbeatDelayed: boolean;
  isOptimizedFirmware: boolean;
  supportsCameraTuning: boolean;
  diagnosticsComplete: boolean;
  controlsReady: boolean;
  websiteLink: WebsiteLinkStatus;
  isSystemFault: boolean;
  canFlash: boolean;
  canManualCapture: boolean;
  canProbeSweep: boolean;
  canCalibrate: boolean;
  canApplyCameraConfig: boolean;
  canTakeTestCapture: boolean;
  probeStartupFailed: boolean;
  cameraVerified: boolean;
  isHistoricalStale: boolean;
  warnings: string[];
  lockReason: string | null;
  captureDisableReason: string | null;
  probeSweepDisableReason: string | null;
  calibrationDisableReason: string | null;
  cameraConfigDisableReason: string | null;
  testCaptureDisableReason: string | null;
}

function parseNonNegativeNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') {
    return fallback;
  }
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function parseNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function parseNullableString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseHardwareCheckState(value: unknown): HardwareCheckState {
  if (value === 'pass' || value === 'fail' || value === 'pending') {
    return value;
  }
  return 'pending';
}

function parseCorrosionUnitState(value: unknown): CorrosionUnitState {
  if (value === 'pass' || value === 'fail' || value === 'pending' || value === 'unverified') {
    return value;
  }
  return 'unverified';
}

function parseCameraUploadState(
  value: unknown,
  fallbackCamera: HardwareCheckState
): CameraUploadState {
  if (value === 'pass' || value === 'fail' || value === 'unverified' || value === 'pending') {
    return value;
  }
  return fallbackCamera === 'pass' ? 'pending' : 'unverified';
}

function parseRadarState(value: unknown): RadarState {
  if (value === 'monitoring' || value === 'pass' || value === 'unverified' || value === 'pending') {
    return value;
  }
  return 'monitoring';
}

function parseWebsiteState(value: unknown): WebsiteState {
  if (value === 'waiting' || value === 'connected' || value === 'stale') {
    return value;
  }
  return 'waiting';
}

function parseLastCaptureStatus(value: unknown): LastCaptureStatus {
  if (value === 'none' || value === 'pending' || value === 'pass' || value === 'fail') {
    return value;
  }
  return 'none';
}

function parseLastCaptureSource(value: unknown): LastCaptureSource {
  if (
    value === 'none' ||
    value === 'Diagnostic' ||
    value === 'Manual' ||
    value === 'Scheduled' ||
    value === 'Motion'
  ) {
    return value;
  }
  return 'none';
}

export function createDefaultHandshakeState(isLeaderTab = false): BrowserHandshakeState {
  return {
    status: 'idle',
    isLeaderTab,
    currentTestId: null,
    confirmedTestId: null,
    confirmedSessionId: null,
    confirmedAtServerMs: null,
    rttMs: null,
    lastError: null,
  };
}

export function parseDeviceHealth(raw: unknown): DeviceHealthData | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const sessionId = parseNullableString(obj.session_id);
  if (!sessionId) {
    return null;
  }

  const firmwareVersion = parseNullableString(obj.firmware_version);
  const hasOptimizedFields =
    obj.corrosion_sensor !== undefined &&
    obj.camera_local !== undefined &&
    obj.website_state !== undefined &&
    obj.controls_ready !== undefined;
  const isKnownFirmwareVersion =
    firmwareVersion === EXPECTED_FIRMWARE_VERSION ||
    firmwareVersion === CAMERA_TUNING_FIRMWARE_VERSION;
  const isOptimizedFirmware = isKnownFirmwareVersion && hasOptimizedFields;
  const parsedCameraConfig = parseDeviceCameraConfigStatus(obj.camera_config);
  const supportsCameraTuning =
    isOptimizedFirmware &&
    firmwareVersion === CAMERA_TUNING_FIRMWARE_VERSION &&
    parsedCameraConfig !== null &&
    parsedCameraConfig.schema_version === 1;

  const rawState = obj.state;
  const state: DeviceHealthState =
    rawState === 'ready' || rawState === 'degraded' || rawState === 'checking'
      ? rawState
      : 'checking';

  const durationMs = parseNonNegativeNumber(obj.duration_ms, DEFAULT_DIAGNOSTIC_DURATION_MS);
  const resolvedDurationMs = durationMs > 0 ? durationMs : DEFAULT_DIAGNOSTIC_DURATION_MS;

  const camera = parseHardwareCheckState(obj.camera);
  const cameraLocal =
    obj.camera_local !== undefined ? parseHardwareCheckState(obj.camera_local) : 'pending';
  const cameraUpload = parseCameraUploadState(obj.camera_upload, camera);

  const corrosionSensor =
    obj.corrosion_sensor !== undefined
      ? parseCorrosionUnitState(obj.corrosion_sensor)
      : 'unverified';
  const corrosionLive =
    obj.corrosion_live !== undefined
      ? parseHardwareCheckState(obj.corrosion_live)
      : 'pending';

  const rawResistance = parseNullableNumber(obj.resistance_ohms);
  const probeConnected =
    obj.probe_connected === undefined || obj.probe_connected === null
      ? null
      : Boolean(obj.probe_connected);
  const validResistance =
    probeConnected !== false && rawResistance !== null && rawResistance > 0
      ? rawResistance
      : null;

  const rawAckAge = parseNullableNumber(obj.website_ack_age_ms);
  const rawRtt = parseNullableNumber(obj.website_rtt_ms);
  const rawRssi = parseNullableNumber(obj.wifi_rssi_dbm);
  const rawHeap = parseNullableNumber(obj.free_heap_bytes);
  const rawUptime = parseNullableNumber(obj.uptime_ms);

  return {
    firmware_version: firmwareVersion,
    boot_id: parseNullableString(obj.boot_id),
    isOptimizedFirmware,
    supportsCameraTuning,
    camera_config: parsedCameraConfig,
    session_id: sessionId,
    state,
    duration_ms: resolvedDurationMs,
    elapsed_ms: parseNonNegativeNumber(obj.elapsed_ms, 0),
    started_at: parseNonNegativeNumber(obj.started_at, 0),
    heartbeat_at: parseNonNegativeNumber(obj.heartbeat_at, 0),
    camera,
    camera_local: cameraLocal,
    camera_upload: cameraUpload,
    camera_received: Boolean(obj.camera_received),
    camera_capture_id: parseNullableString(obj.camera_capture_id),
    last_capture_status: parseLastCaptureStatus(obj.last_capture_status),
    last_capture_source: parseLastCaptureSource(obj.last_capture_source),
    last_capture_id: parseNullableString(obj.last_capture_id),
    corrosion_sensor: corrosionSensor,
    corrosion_live: corrosionLive,
    attempts: Math.min(5, Math.floor(parseNonNegativeNumber(obj.attempts, 0))),
    probe_samples: Math.min(5, Math.floor(parseNonNegativeNumber(obj.probe_samples, 0))),
    ina219: parseHardwareCheckState(obj.ina219),
    probe: parseHardwareCheckState(obj.probe),
    ina_samples: Math.min(5, Math.floor(parseNonNegativeNumber(obj.ina_samples, 0))),
    radar: parseRadarState(obj.radar),
    radar_out: Boolean(obj.radar_out),
    radar_rising_edges: Math.floor(parseNonNegativeNumber(obj.radar_rising_edges, 0)),
    website_state: parseWebsiteState(obj.website_state),
    website_echo_id: parseNullableString(obj.website_echo_id),
    website_ack_id: parseNullableString(obj.website_ack_id),
    website_ack_age_ms: rawAckAge !== null && rawAckAge >= 0 ? rawAckAge : null,
    website_rtt_ms: rawRtt !== null && rawRtt >= 0 ? rawRtt : null,
    wifi_connected:
      obj.wifi_connected === undefined || obj.wifi_connected === null
        ? null
        : Boolean(obj.wifi_connected),
    wifi_rssi_dbm: rawRssi !== null ? Math.round(rawRssi) : null,
    free_heap_bytes: rawHeap !== null && rawHeap >= 0 ? Math.floor(rawHeap) : null,
    uptime_ms: rawUptime !== null && rawUptime >= 0 ? Math.floor(rawUptime) : null,
    flash_on:
      obj.flash_on === undefined || obj.flash_on === null
        ? null
        : Boolean(obj.flash_on),
    probe_connected: probeConnected,
    resistance_ohms: validResistance,
    clock_synced: Boolean(obj.clock_synced),
    controls_ready: Boolean(obj.controls_ready),
    message: typeof obj.message === 'string' ? obj.message.trim() : '',
    serial_tail: parseSerialTail(obj.serial_tail),
  };
}

export function parseDiagnosticCapture(raw: unknown): DiagnosticCaptureData | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const sessionId = parseNullableString(obj.session_id);
  if (!sessionId) {
    return null;
  }

  const parsedCapSettings =
    obj.camera_settings !== undefined ? parseStrictCameraSettings(obj.camera_settings) : undefined;
  const parsedCapApplied =
    typeof obj.camera_settings_applied === 'boolean' ? obj.camera_settings_applied : undefined;

  return {
    session_id: sessionId,
    capture_id: parseNullableString(obj.capture_id),
    captured_at: parseNonNegativeNumber(obj.captured_at, 0),
    width: Math.floor(parseNonNegativeNumber(obj.width, 0)),
    height: Math.floor(parseNonNegativeNumber(obj.height, 0)),
    jpeg_bytes: Math.floor(parseNonNegativeNumber(obj.jpeg_bytes, 0)),
    ...(parsedCapSettings !== undefined ? { camera_settings: parsedCapSettings } : {}),
    ...(parsedCapApplied !== undefined ? { camera_settings_applied: parsedCapApplied } : {}),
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
  if (health.isOptimizedFirmware || health.camera_capture_id) {
    if (!capture.capture_id || !health.camera_capture_id) {
      return false;
    }
    if (capture.capture_id !== health.camera_capture_id) {
      return false;
    }
  }
  return Boolean(buildDiagnosticImageDataUrl(capture.image));
}

export function evaluateHeartbeatFreshness(
  health: DeviceHealthData | null,
  serverNowMs: number,
  freshThresholdMs = HEARTBEAT_FRESH_MS,
  staleThresholdMs = HEARTBEAT_DELAYED_MAX_MS,
  futureSkewMs = DIAGNOSTIC_FUTURE_SKEW_MS
): HeartbeatFreshness {
  if (!health || !Number.isFinite(health.heartbeat_at) || health.heartbeat_at <= 0) {
    return {
      isFresh: false,
      isDelayed: false,
      isOffline: true,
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
      isDelayed: false,
      isOffline: true,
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
      isDelayed: false,
      isOffline: true,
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
      isDelayed: false,
      isOffline: true,
      isMissing: false,
      isFutureInvalid: false,
      isStale: true,
      ageMs,
      reason: 'Device offline / waiting for fresh heartbeat',
    };
  }

  if (ageMs > freshThresholdMs) {
    return {
      isFresh: false,
      isDelayed: true,
      isOffline: false,
      isMissing: false,
      isFutureInvalid: false,
      isStale: false,
      ageMs,
      reason: 'Heartbeat delayed — last known data (commands disabled)',
    };
  }

  return {
    isFresh: true,
    isDelayed: false,
    isOffline: false,
    isMissing: false,
    isFutureInvalid: false,
    isStale: false,
    ageMs,
    reason: null,
  };
}

export function evaluateWebsiteLink({
  firebaseConnected,
  health,
  freshness,
  handshake,
  serverNowMs,
  linkStaleMs = WEBSITE_LINK_STALE_MS,
}: {
  firebaseConnected: boolean;
  health: DeviceHealthData | null;
  freshness: HeartbeatFreshness;
  handshake?: BrowserHandshakeState;
  serverNowMs: number;
  linkStaleMs?: number;
}): WebsiteLinkStatus {
  if (!firebaseConnected) {
    return {
      isVerified: false,
      state: 'unknown',
      label: 'Browser Disconnected',
      rttMs: null,
      ackAgeMs: null,
      reason: 'Browser Firebase connection unavailable — website link unverified',
    };
  }

  if (!health) {
    return {
      isVerified: false,
      state: 'unverified',
      label: 'Website Link Unverified',
      rttMs: null,
      ackAgeMs: null,
      reason: 'Waiting for ESP32 session before running end-to-end handshake',
    };
  }

  if (!freshness.isFresh) {
    return {
      isVerified: false,
      state: 'stale',
      label: freshness.isDelayed ? 'Link Stale (Heartbeat Delayed)' : 'Website Link Offline',
      rttMs: handshake?.rttMs ?? health.website_rtt_ms,
      ackAgeMs: health.website_ack_age_ms,
      reason: freshness.reason ?? 'Heartbeat is not fresh — website link unverified',
    };
  }

  const effectiveRtt = handshake?.rttMs ?? health.website_rtt_ms;
  const ackAgeAtRead = health.website_ack_age_ms;
  const combinedDeviceAckAgeMs =
    ackAgeAtRead !== null && freshness.ageMs !== null ? ackAgeAtRead + freshness.ageMs : null;

  if (handshake) {
    const matchesCurrentSession =
      handshake.confirmedSessionId === health.session_id &&
      Boolean(handshake.confirmedTestId) &&
      handshake.confirmedAtServerMs !== null;

    const espConfirmsBrowserTest =
      matchesCurrentSession &&
      health.website_state === 'connected' &&
      health.website_ack_id === handshake.confirmedTestId;

    const browserAgeMs =
      matchesCurrentSession && handshake.confirmedAtServerMs !== null
        ? Math.max(0, serverNowMs - handshake.confirmedAtServerMs)
        : null;

    const freshDeviceAck =
      combinedDeviceAckAgeMs === null || combinedDeviceAckAgeMs <= linkStaleMs;
    const freshBrowserAck = browserAgeMs !== null && browserAgeMs <= linkStaleMs;

    if (espConfirmsBrowserTest && freshDeviceAck && freshBrowserAck) {
      return {
        isVerified: true,
        state: 'connected',
        label: 'Website Connected',
        rttMs: effectiveRtt,
        ackAgeMs: combinedDeviceAckAgeMs ?? browserAgeMs,
        reason: null,
      };
    }

    if (handshake.status === 'timed_out') {
      return {
        isVerified: false,
        state: 'unverified',
        label: 'Website Link Unverified',
        rttMs: effectiveRtt,
        ackAgeMs: combinedDeviceAckAgeMs,
        reason:
          handshake.lastError ??
          'Website communication handshake timed out — retrying automatically',
      };
    }

    return {
      isVerified: false,
      state: health.website_state === 'stale' ? 'stale' : 'unverified',
      label: 'Website Link Unverified',
      rttMs: effectiveRtt,
      ackAgeMs: combinedDeviceAckAgeMs,
      reason:
        handshake.lastError ??
        'Website link unverified — awaiting end-to-end probe/echo/ack confirmation',
    };
  }

  // Fallback for pure health evaluation without browser handshake object
  const deviceReportsConnected =
    health.website_state === 'connected' &&
    Boolean(health.website_ack_id) &&
    (combinedDeviceAckAgeMs === null || combinedDeviceAckAgeMs <= linkStaleMs);

  if (deviceReportsConnected) {
    return {
      isVerified: true,
      state: 'connected',
      label: 'Website Connected',
      rttMs: effectiveRtt,
      ackAgeMs: combinedDeviceAckAgeMs,
      reason: null,
    };
  }

  return {
    isVerified: false,
    state: health.website_state === 'stale' ? 'stale' : 'unverified',
    label: 'Website Link Unverified',
    rttMs: effectiveRtt,
    ackAgeMs: combinedDeviceAckAgeMs,
    reason: 'Website link unverified (not a hardware failure)',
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
  cameraDecodeStatus: CameraDecodeStatus,
  websiteLink: WebsiteLinkStatus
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

  if (!health.isOptimizedFirmware) {
    return {
      healthStatus: 'legacy_firmware',
      healthLabel: 'Update Firmware',
      diagnosticsComplete: false,
      cameraVerified: false,
      isSystemFault: false,
      warnings: [
        `Update firmware / feature unavailable: expected firmware_version "${EXPECTED_FIRMWARE_VERSION}" (received ${
          health.firmware_version ?? 'legacy payload'
        }). Missing optimized-1.1 checks are not marked passed.`,
      ],
    };
  }

  const firmwareChecking = health.state === 'checking';

  const cameraUploadFailedOrUnverified =
    health.camera_upload === 'fail' || health.camera_upload === 'unverified';
  const cameraUploadExpected = health.camera_upload === 'pass';

  const cameraVerified =
    health.camera_local === 'pass' &&
    health.camera_upload === 'pass' &&
    health.camera === 'pass' &&
    health.camera_received === true &&
    cameraDecodeStatus === 'verified';

  const cameraStillVerifying =
    !cameraUploadFailedOrUnverified &&
    health.camera_local !== 'fail' &&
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
      healthLabel: 'Verifying Image',
      diagnosticsComplete: false,
      cameraVerified: false,
      isSystemFault: false,
      warnings: [],
    };
  }

  const warnings: string[] = [];

  if (health.camera_local === 'pass' && cameraUploadFailedOrUnverified) {
    warnings.push(
      'Camera capture passed; image transfer/reception unverified or failed — manual capture disabled.'
    );
  } else if (health.camera_local === 'fail') {
    warnings.push('ESP32-CAM local UXGA capture check failed — manual capture disabled.');
  } else if (
    health.camera_local === 'pass' &&
    cameraUploadExpected &&
    cameraDecodeStatus === 'verified' &&
    !health.camera_received
  ) {
    warnings.push(
      'Browser decoded diagnostic JPEG — awaiting ESP32 reception acknowledgement (camera_received).'
    );
  } else if (
    health.camera === 'fail' ||
    (cameraUploadExpected && cameraDecodeStatus === 'failed')
  ) {
    warnings.push(
      'Camera capture passed locally, but Firebase image reception/decode failed — manual capture disabled.'
    );
  }

  if (health.last_capture_status === 'fail') {
    warnings.push(
      `Last capture failed (${health.last_capture_source}${
        health.last_capture_id ? ` #${health.last_capture_id}` : ''
      }) — startup diagnostic state remains unaffected.`
    );
  }

  if (health.corrosion_sensor !== 'pass') {
    warnings.push(
      `Startup copper corrosion sensor check ${health.corrosion_sensor} (${health.probe_samples}/5 valid out of ${health.attempts}/5 attempts) — Probe Sweep can be used to retry.`
    );
  }

  if (health.corrosion_live !== 'pass') {
    warnings.push(
      `Current live corrosion sensor reading is ${health.corrosion_live} (separate from startup diagnostic check).`
    );
  }

  if (!websiteLink.isVerified) {
    warnings.push(
      websiteLink.reason ?? 'Website link unverified — end-to-end communication check incomplete.'
    );
  }

  const bothRequiredUnitsFailed =
    health.camera_local === 'fail' && health.corrosion_sensor === 'fail';

  const allReady =
    health.state === 'ready' &&
    cameraVerified &&
    health.corrosion_sensor === 'pass' &&
    health.corrosion_live === 'pass' &&
    websiteLink.isVerified;

  if (allReady) {
    return {
      healthStatus: 'ready',
      healthLabel: 'System Ready',
      diagnosticsComplete: true,
      cameraVerified: true,
      isSystemFault: false,
      warnings,
    };
  }

  if (bothRequiredUnitsFailed) {
    warnings.unshift(
      'System Fault: both ESP32-CAM local capture and Copper Corrosion Sensor startup checks failed.'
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

  // Hardware passed locally & decoded, only website link is missing
  if (
    cameraVerified &&
    health.corrosion_sensor === 'pass' &&
    health.corrosion_live === 'pass' &&
    !websiteLink.isVerified
  ) {
    return {
      healthStatus: 'degraded',
      healthLabel: 'Website Link Unverified',
      diagnosticsComplete: true,
      cameraVerified,
      isSystemFault: false,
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
  handshake?: BrowserHandshakeState;
  freshThresholdMs?: number;
  staleThresholdMs?: number;
  hasPendingManualCapture?: boolean;
  hasPendingCameraConfig?: boolean;
  hasUnsavedCameraDraft?: boolean;
  cameraDraftValid?: boolean;
}

export function evaluateHardwareCapabilities({
  isFirebaseConfigured,
  firebaseConnected,
  health,
  liveStatus,
  cameraDecodeStatus,
  serverNowMs,
  handshake,
  freshThresholdMs = HEARTBEAT_FRESH_MS,
  staleThresholdMs = HEARTBEAT_DELAYED_MAX_MS,
  hasPendingManualCapture = false,
  hasPendingCameraConfig = false,
  hasUnsavedCameraDraft = false,
  cameraDraftValid = true,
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
      heartbeatDelayed: false,
      isOptimizedFirmware: false,
      supportsCameraTuning: false,
      diagnosticsComplete: false,
      controlsReady: false,
      websiteLink: {
        isVerified: false,
        state: 'unknown',
        label: 'Demo Mode',
        rttMs: null,
        ackAgeMs: null,
        reason: null,
      },
      isSystemFault: false,
      canFlash: true,
      canManualCapture: true,
      canProbeSweep: true,
      canCalibrate: false,
      canApplyCameraConfig: false,
      canTakeTestCapture: false,
      probeStartupFailed: false,
      cameraVerified: false,
      isHistoricalStale: false,
      warnings: [],
      lockReason: null,
      captureDisableReason: null,
      probeSweepDisableReason: null,
      calibrationDisableReason: 'Calibration requires Firebase RTDB configuration.',
      cameraConfigDisableReason: 'Camera tuning requires Firebase RTDB and camera-tuning-1.2 firmware.',
      testCaptureDisableReason: 'Test capture requires Firebase RTDB and camera-tuning-1.2 firmware.',
    };
  }

  const freshness = evaluateHeartbeatFreshness(
    health,
    serverNowMs,
    freshThresholdMs,
    staleThresholdMs
  );
  const heartbeatFresh = Boolean(health && freshness.isFresh);
  const heartbeatDelayed = Boolean(health && freshness.isDelayed);

  const websiteLink = evaluateWebsiteLink({
    firebaseConnected,
    health,
    freshness,
    handshake,
    serverNowMs,
  });

  const healthSummary = evaluateHealthSummary(health, cameraDecodeStatus, websiteLink);

  const connectivityStatus: ConnectivityIndicatorStatus = !firebaseConnected
    ? 'unknown'
    : heartbeatFresh
      ? 'online'
      : heartbeatDelayed
        ? 'delayed'
        : 'offline';

  const connectivityLabel =
    connectivityStatus === 'online'
      ? 'Device Online'
      : connectivityStatus === 'delayed'
        ? 'Heartbeat Delayed'
        : connectivityStatus === 'unknown'
          ? 'Status Unknown'
          : 'Device Offline';

  const controlsReady = Boolean(health?.controls_ready);
  const isOptimizedFirmware = Boolean(health?.isOptimizedFirmware);

  const commandsUnlocked =
    firebaseConnected &&
    heartbeatFresh &&
    isOptimizedFirmware &&
    healthSummary.diagnosticsComplete &&
    controlsReady &&
    websiteLink.isVerified;

  let lockReason: string | null = null;
  if (!firebaseConnected) {
    lockReason = 'Browser Firebase disconnected — current device status unknown';
  } else if (!health) {
    lockReason = freshness.reason ?? 'Device offline / waiting for fresh heartbeat';
  } else if (!heartbeatFresh) {
    lockReason = freshness.reason ?? 'Device offline / waiting for fresh heartbeat';
  } else if (!isOptimizedFirmware) {
    lockReason = `Update firmware / feature unavailable (requires ${EXPECTED_FIRMWARE_VERSION})`;
  } else if (!healthSummary.diagnosticsComplete) {
    lockReason =
      healthSummary.healthStatus === 'waiting_verification'
        ? 'Verifying diagnostic JPEG reception with device'
        : 'System diagnostics in progress — hardware controls locked';
  } else if (!websiteLink.isVerified) {
    lockReason =
      websiteLink.reason ?? 'Website link unverified — waiting for end-to-end handshake';
  } else if (!controlsReady) {
    lockReason =
      'Waiting for ESP32 to clear obsolete commands (controls_ready: false) — health reports continue updating';
  }

  const status: OverallDiagnosticStatus = !firebaseConnected
    ? 'firebase_disconnected'
    : !health
      ? 'waiting'
      : freshness.isOffline
        ? 'offline'
        : freshness.isDelayed
          ? 'delayed'
          : healthSummary.healthStatus;

  const statusLabel = !firebaseConnected
    ? 'Status Unknown'
    : !health
      ? 'Waiting for Device'
      : freshness.isOffline
        ? 'Device Offline'
        : freshness.isDelayed
          ? 'Heartbeat Delayed'
          : healthSummary.healthLabel;

  // Independent capability gating:
  // - Flash LED is independent of camera & corrosion checks
  // - Probe Sweep can retry a failed corrosion sensor once link + controls_ready + !checking
  // - Manual Capture requires verified diagnostic JPEG reception/decode
  const canFlash = commandsUnlocked;
  const canManualCapture = commandsUnlocked && healthSummary.cameraVerified;
  const canProbeSweep = commandsUnlocked;

  const liveMatchesSession = Boolean(
    health && liveStatus && liveStatus.session_id && liveStatus.session_id === health.session_id
  );
  const liveFresh = isLiveStatusFresh(
    liveStatus,
    health?.session_id ?? null,
    serverNowMs,
    freshThresholdMs
  );
  const liveProbeFreshAndConnected = Boolean(
    liveMatchesSession &&
      liveFresh &&
      liveStatus &&
      liveStatus.probe_connected &&
      isValidResistanceReading(liveStatus.resistance_ohms)
  );
  const canCalibrate = commandsUnlocked && liveProbeFreshAndConnected;

  let captureDisableReason: string | null = null;
  if (!commandsUnlocked) {
    captureDisableReason = lockReason;
  } else if (!canManualCapture && health) {
    if (
      health.camera_local === 'pass' &&
      (health.camera_upload === 'fail' || health.camera_upload === 'unverified')
    ) {
      captureDisableReason =
        'Manual Capture disabled: Camera capture passed; image transfer/reception unverified or failed';
    } else if (health.camera_local === 'fail') {
      captureDisableReason = 'Manual Capture disabled: ESP32-CAM local capture failed';
    } else {
      captureDisableReason =
        'Manual Capture disabled: diagnostic JPEG decode or reception ack incomplete';
    }
  }

  let probeSweepDisableReason: string | null = null;
  if (!commandsUnlocked) {
    probeSweepDisableReason = lockReason;
  }

  let calibrationDisableReason: string | null = null;
  if (!commandsUnlocked) {
    calibrationDisableReason = lockReason;
  } else if (!liveMatchesSession) {
    calibrationDisableReason =
      'Calibration waiting for fresh current-session reading on /live_status';
  } else if (!liveStatus?.probe_connected || !isValidResistanceReading(liveStatus.resistance_ohms)) {
    calibrationDisableReason =
      'Calibration disabled: copper probe disconnected or invalid reading';
  } else if (!liveFresh) {
    calibrationDisableReason =
      'Calibration disabled: /live_status reading is stale or expired';
  }

  const supportsCameraTuning = Boolean(health?.supportsCameraTuning);
  let cameraConfigDisableReason: string | null = null;
  if (!commandsUnlocked) {
    cameraConfigDisableReason = lockReason;
  } else if (!supportsCameraTuning) {
    cameraConfigDisableReason = 'Camera tuning unavailable — install updated firmware';
  } else if (!cameraDraftValid) {
    cameraConfigDisableReason = 'Fix out-of-range or invalid camera draft settings before applying.';
  } else if (hasPendingCameraConfig) {
    cameraConfigDisableReason = 'Camera settings request already pending ESP32 confirmation.';
  } else if (hasPendingManualCapture) {
    cameraConfigDisableReason = 'Apply & Save disabled while a manual capture is outstanding.';
  }
  const canApplyCameraConfig = cameraConfigDisableReason === null;

  let testCaptureDisableReason: string | null = null;
  if (!commandsUnlocked) {
    testCaptureDisableReason = lockReason;
  } else if (!supportsCameraTuning) {
    testCaptureDisableReason = 'Camera tuning unavailable — install updated firmware';
  } else if (!healthSummary.cameraVerified) {
    testCaptureDisableReason =
      captureDisableReason ?? 'Take Test Capture disabled until camera verification passes.';
  } else if (!health?.camera_config?.sensor_applied || !health.camera_config.settings_valid) {
    testCaptureDisableReason =
      'Take Test Capture disabled: ESP32 camera profile not verified on sensor.';
  } else if (hasPendingCameraConfig) {
    testCaptureDisableReason = 'Wait for pending Apply & Save settings request to finish first.';
  } else if (hasPendingManualCapture) {
    testCaptureDisableReason = 'A manual capture request is already in progress.';
  } else if (hasUnsavedCameraDraft) {
    testCaptureDisableReason = 'Apply & Save your unsaved draft changes before taking a test capture.';
  }
  const canTakeTestCapture = testCaptureDisableReason === null;

  return {
    status,
    statusLabel,
    connectivityStatus,
    connectivityLabel,
    healthStatus: healthSummary.healthStatus,
    healthLabel: healthSummary.healthLabel,
    firebaseConnected,
    heartbeatFresh,
    heartbeatDelayed,
    isOptimizedFirmware,
    supportsCameraTuning,
    diagnosticsComplete: healthSummary.diagnosticsComplete,
    controlsReady,
    websiteLink,
    isSystemFault: healthSummary.isSystemFault,
    canFlash,
    canManualCapture,
    canProbeSweep,
    canCalibrate,
    canApplyCameraConfig,
    canTakeTestCapture,
    probeStartupFailed: Boolean(
      health && health.isOptimizedFirmware && healthSummary.diagnosticsComplete && health.corrosion_sensor !== 'pass'
    ),
    cameraVerified: healthSummary.cameraVerified,
    isHistoricalStale:
      !firebaseConnected || !heartbeatFresh || !healthSummary.diagnosticsComplete,
    warnings: healthSummary.warnings,
    lockReason,
    captureDisableReason,
    probeSweepDisableReason,
    calibrationDisableReason,
    cameraConfigDisableReason,
    testCaptureDisableReason,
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
