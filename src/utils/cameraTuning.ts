export type CameraPreset = 'night' | 'normal' | 'custom';
export type GainCeiling = 8 | 16 | 32 | 64 | 128;
export type CameraConfigRequestStatus = 'idle' | 'applied' | 'rejected' | 'failed';

export const CAMERA_TUNING_FIRMWARE_VERSION = 'camera-tuning-1.2';
export const CAMERA_CONFIG_TIMEOUT_MS = 45000;
export const TEST_CAPTURE_TIMEOUT_MS = 60000;
export const GAIN_CEILING_OPTIONS: readonly GainCeiling[] = [8, 16, 32, 64, 128];

export interface CameraSettings {
  preset: CameraPreset;
  brightness: number;
  contrast: number;
  saturation: number;
  grayscale: boolean;
  auto_exposure: boolean;
  aec2: boolean;
  ae_level: number;
  manual_exposure: number;
  auto_gain: boolean;
  gain_ceiling: GainCeiling;
  manual_gain: number;
  white_balance: boolean;
  stabilization_ms: number;
}

export const CAMERA_SETTINGS_KEYS: readonly (keyof CameraSettings)[] = [
  'preset',
  'brightness',
  'contrast',
  'saturation',
  'grayscale',
  'auto_exposure',
  'aec2',
  'ae_level',
  'manual_exposure',
  'auto_gain',
  'gain_ceiling',
  'manual_gain',
  'white_balance',
  'stabilization_ms',
] as const;

export const NIGHT_VISION_PRESET: Readonly<CameraSettings> = Object.freeze({
  preset: 'night',
  brightness: 2,
  contrast: 0,
  saturation: -2,
  grayscale: true,
  auto_exposure: true,
  aec2: true,
  ae_level: 2,
  manual_exposure: 300,
  auto_gain: true,
  gain_ceiling: 32,
  manual_gain: 0,
  white_balance: false,
  stabilization_ms: 2000,
});

export const NORMAL_PRESET: Readonly<CameraSettings> = Object.freeze({
  preset: 'normal',
  brightness: 0,
  contrast: 0,
  saturation: 0,
  grayscale: false,
  auto_exposure: true,
  aec2: false,
  ae_level: 0,
  manual_exposure: 300,
  auto_gain: true,
  gain_ceiling: 8,
  manual_gain: 0,
  white_balance: true,
  stabilization_ms: 500,
});

export interface DeviceCameraConfigStatus {
  schema_version: number;
  request_id: string;
  request_status: CameraConfigRequestStatus;
  message: string;
  sensor_applied: boolean;
  persisted: boolean;
  width: number;
  height: number;
  jpeg_quality: number;
  xclk_hz: number;
  settings: CameraSettings | null;
  settings_valid: boolean;
}

export interface CameraSettingsValidationResult {
  valid: boolean;
  errors: string[];
  fieldErrors: Partial<Record<keyof CameraSettings, string>>;
  value: CameraSettings | null;
}

function isStrictIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isStrictBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

export function cloneCameraSettings(settings: CameraSettings): CameraSettings {
  return {
    preset: settings.preset,
    brightness: settings.brightness,
    contrast: settings.contrast,
    saturation: settings.saturation,
    grayscale: settings.grayscale,
    auto_exposure: settings.auto_exposure,
    aec2: settings.aec2,
    ae_level: settings.ae_level,
    manual_exposure: settings.manual_exposure,
    auto_gain: settings.auto_gain,
    gain_ceiling: settings.gain_ceiling,
    manual_gain: settings.manual_gain,
    white_balance: settings.white_balance,
    stabilization_ms: settings.stabilization_ms,
  };
}

export function getPresetSettings(preset: 'night' | 'normal'): CameraSettings {
  return cloneCameraSettings(preset === 'night' ? NIGHT_VISION_PRESET : NORMAL_PRESET);
}

/**
 * Strictly validates all 14 fields of the camera settings schema.
 * Rejects out-of-range numbers, floats, missing fields, or non-boolean/non-number strings without clamping.
 */
export function validateCameraSettings(raw: unknown): CameraSettingsValidationResult {
  const errors: string[] = [];
  const fieldErrors: Partial<Record<keyof CameraSettings, string>> = {};

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      valid: false,
      errors: ['Camera settings object is missing or malformed.'],
      fieldErrors,
      value: null,
    };
  }

  const obj = raw as Record<string, unknown>;

  const recordError = (key: keyof CameraSettings, msg: string) => {
    errors.push(msg);
    fieldErrors[key] = msg;
  };

  if (obj.preset !== 'night' && obj.preset !== 'normal' && obj.preset !== 'custom') {
    recordError('preset', 'preset must be "night", "normal", or "custom".');
  }

  if (!isStrictIntInRange(obj.brightness, -2, 2)) {
    recordError('brightness', 'brightness must be an integer between -2 and 2.');
  }

  if (!isStrictIntInRange(obj.contrast, -2, 2)) {
    recordError('contrast', 'contrast must be an integer between -2 and 2.');
  }

  if (!isStrictIntInRange(obj.saturation, -2, 2)) {
    recordError('saturation', 'saturation must be an integer between -2 and 2.');
  }

  if (!isStrictBoolean(obj.grayscale)) {
    recordError('grayscale', 'grayscale must be a boolean.');
  }

  if (!isStrictBoolean(obj.auto_exposure)) {
    recordError('auto_exposure', 'auto_exposure must be a boolean.');
  }

  if (!isStrictBoolean(obj.aec2)) {
    recordError('aec2', 'aec2 must be a boolean.');
  }

  if (!isStrictIntInRange(obj.ae_level, -2, 2)) {
    recordError('ae_level', 'ae_level must be an integer between -2 and 2.');
  }

  if (!isStrictIntInRange(obj.manual_exposure, 0, 1200)) {
    recordError('manual_exposure', 'manual_exposure must be an integer between 0 and 1200 (sensor index).');
  }

  if (!isStrictBoolean(obj.auto_gain)) {
    recordError('auto_gain', 'auto_gain must be a boolean.');
  }

  if (
    typeof obj.gain_ceiling !== 'number' ||
    !GAIN_CEILING_OPTIONS.includes(obj.gain_ceiling as GainCeiling)
  ) {
    recordError('gain_ceiling', 'gain_ceiling must be 8, 16, 32, 64, or 128.');
  }

  if (!isStrictIntInRange(obj.manual_gain, 0, 30)) {
    recordError('manual_gain', 'manual_gain must be an integer between 0 and 30 (sensor index).');
  }

  if (!isStrictBoolean(obj.white_balance)) {
    recordError('white_balance', 'white_balance must be a boolean.');
  }

  if (
    !isStrictIntInRange(obj.stabilization_ms, 500, 5000) ||
    (obj.stabilization_ms as number) % 500 !== 0
  ) {
    recordError(
      'stabilization_ms',
      'stabilization_ms must be an integer between 500 and 5000 ms in 500 ms steps.'
    );
  }

  if (obj.auto_exposure === false && obj.aec2 === true) {
    recordError('aec2', 'aec2 must be false when auto_exposure is disabled.');
  }

  if (errors.length > 0) {
    return { valid: false, errors, fieldErrors, value: null };
  }

  return {
    valid: true,
    errors: [],
    fieldErrors: {},
    value: {
      preset: obj.preset as CameraPreset,
      brightness: obj.brightness as number,
      contrast: obj.contrast as number,
      saturation: obj.saturation as number,
      grayscale: obj.grayscale as boolean,
      auto_exposure: obj.auto_exposure as boolean,
      aec2: obj.aec2 as boolean,
      ae_level: obj.ae_level as number,
      manual_exposure: obj.manual_exposure as number,
      auto_gain: obj.auto_gain as boolean,
      gain_ceiling: obj.gain_ceiling as GainCeiling,
      manual_gain: obj.manual_gain as number,
      white_balance: obj.white_balance as boolean,
      stabilization_ms: obj.stabilization_ms as number,
    },
  };
}

export function parseStrictCameraSettings(raw: unknown): CameraSettings | null {
  const result = validateCameraSettings(raw);
  return result.valid ? result.value : null;
}

export function areCameraSettingsEqual(
  a: CameraSettings | null | undefined,
  b: CameraSettings | null | undefined
): boolean {
  if (!a || !b) return false;
  return (
    a.preset === b.preset &&
    a.brightness === b.brightness &&
    a.contrast === b.contrast &&
    a.saturation === b.saturation &&
    a.grayscale === b.grayscale &&
    a.auto_exposure === b.auto_exposure &&
    a.aec2 === b.aec2 &&
    a.ae_level === b.ae_level &&
    a.manual_exposure === b.manual_exposure &&
    a.auto_gain === b.auto_gain &&
    a.gain_ceiling === b.gain_ceiling &&
    a.manual_gain === b.manual_gain &&
    a.white_balance === b.white_balance &&
    a.stabilization_ms === b.stabilization_ms
  );
}

/**
 * Applies a field edit to the local editable draft without touching Firebase.
 * Any parameter change switches preset to "custom" and disables AEC2 if auto_exposure becomes false.
 * Manual exposure / manual gain values remain preserved in the full 14-field payload even when inactive.
 */
export function applyCameraDraftChange(
  draft: CameraSettings,
  patch: Partial<Omit<CameraSettings, 'preset'>>
): CameraSettings {
  const next: CameraSettings = {
    ...draft,
    ...patch,
    preset: 'custom',
  };
  if (!next.auto_exposure) {
    next.aec2 = false;
  }
  return next;
}

export function parseDeviceCameraConfigStatus(raw: unknown): DeviceCameraConfigStatus | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const schemaVersion =
    typeof obj.schema_version === 'number' && Number.isInteger(obj.schema_version)
      ? obj.schema_version
      : 0;
  if (schemaVersion <= 0) {
    return null;
  }

  const requestStatus: CameraConfigRequestStatus =
    obj.request_status === 'idle' ||
    obj.request_status === 'applied' ||
    obj.request_status === 'rejected' ||
    obj.request_status === 'failed'
      ? obj.request_status
      : 'idle';

  const requestId = typeof obj.request_id === 'string' ? obj.request_id.trim() : '';
  const message = typeof obj.message === 'string' ? obj.message.trim() : '';
  const sensorApplied = obj.sensor_applied === true;
  const persisted = obj.persisted === true;

  const width =
    typeof obj.width === 'number' && Number.isInteger(obj.width) && obj.width > 0 ? obj.width : 0;
  const height =
    typeof obj.height === 'number' && Number.isInteger(obj.height) && obj.height > 0 ? obj.height : 0;
  const jpegQuality =
    typeof obj.jpeg_quality === 'number' && Number.isInteger(obj.jpeg_quality) && obj.jpeg_quality >= 0
      ? obj.jpeg_quality
      : 0;
  const xclkHz =
    typeof obj.xclk_hz === 'number' && Number.isInteger(obj.xclk_hz) && obj.xclk_hz > 0
      ? obj.xclk_hz
      : 0;

  const parsedSettings = parseStrictCameraSettings(obj.settings);

  return {
    schema_version: schemaVersion,
    request_id: requestId,
    request_status: requestStatus,
    message,
    sensor_applied: sensorApplied,
    persisted,
    width,
    height,
    jpeg_quality: jpegQuality,
    xclk_hz: xclkHz,
    settings: parsedSettings,
    settings_valid: parsedSettings !== null,
  };
}

export interface CameraConfigCommandPayload<TSentAt = unknown> {
  id: string;
  session_id: string;
  sent_at: TSentAt;
  settings: CameraSettings;
}

export function buildCameraConfigCommand<TSentAt>(params: {
  requestId: string;
  sessionId: string;
  settings: CameraSettings;
  sentAt: TSentAt;
}): CameraConfigCommandPayload<TSentAt> {
  const id = params.requestId.trim();
  const sessionId = params.sessionId.trim();
  if (!id || id.length > 80) {
    throw new Error('Camera config request id must be between 1 and 80 characters.');
  }
  if (!sessionId) {
    throw new Error('Active device session_id is required to send camera_config.');
  }
  const validated = validateCameraSettings(params.settings);
  if (!validated.valid || !validated.value) {
    throw new Error(validated.errors[0] || 'Invalid camera settings payload.');
  }

  return {
    id,
    session_id: sessionId,
    sent_at: params.sentAt,
    settings: cloneCameraSettings(validated.value),
  };
}

export interface PendingCameraConfigRequest {
  id: string;
  sessionId: string;
  settings: CameraSettings;
  submittedAtMs: number;
}

export type CameraConfigOutcomeKind =
  | 'idle'
  | 'pending'
  | 'applied_saved'
  | 'rejected'
  | 'failed'
  | 'unconfirmed_timeout'
  | 'cancelled'
  | 'write_error';

export interface CameraConfigOutcomeState {
  kind: CameraConfigOutcomeKind;
  requestId: string | null;
  sessionId: string | null;
  message: string;
  updatedAtMs: number | null;
}

export interface CameraConfigTrackerState {
  pending: PendingCameraConfigRequest | null;
  unconfirmedTimeoutRequest: PendingCameraConfigRequest | null;
  outcome: CameraConfigOutcomeState;
}

export function createInitialCameraConfigTrackerState(): CameraConfigTrackerState {
  return {
    pending: null,
    unconfirmedTimeoutRequest: null,
    outcome: {
      kind: 'idle',
      requestId: null,
      sessionId: null,
      message: 'No settings update sent from this browser session yet.',
      updatedAtMs: null,
    },
  };
}

export function beginCameraConfigRequest(
  request: PendingCameraConfigRequest
): CameraConfigTrackerState {
  return {
    pending: {
      ...request,
      settings: cloneCameraSettings(request.settings),
    },
    unconfirmedTimeoutRequest: null,
    outcome: {
      kind: 'pending',
      requestId: request.id,
      sessionId: request.sessionId,
      message: `Waiting for ESP32 acknowledgement (${request.id.slice(0, 8)}...) — Firebase write is not hardware confirmation.`,
      updatedAtMs: request.submittedAtMs,
    },
  };
}

function evaluateMatchedFirmwareResponse(
  tracked: PendingCameraConfigRequest,
  cameraConfig: DeviceCameraConfigStatus,
  nowMs: number
): CameraConfigOutcomeState | null {
  if (cameraConfig.request_id !== tracked.id) {
    return null;
  }

  if (cameraConfig.request_status === 'idle') {
    return null;
  }

  if (cameraConfig.request_status === 'rejected') {
    return {
      kind: 'rejected',
      requestId: tracked.id,
      sessionId: tracked.sessionId,
      message: cameraConfig.message || 'ESP32 rejected the camera settings request.',
      updatedAtMs: nowMs,
    };
  }

  if (cameraConfig.request_status === 'failed') {
    return {
      kind: 'failed',
      requestId: tracked.id,
      sessionId: tracked.sessionId,
      message: cameraConfig.message || 'ESP32 failed to apply or persist the camera settings.',
      updatedAtMs: nowMs,
    };
  }

  // request_status === 'applied': verify sensor_applied, persisted (NVS), and full 14-field settings match
  if (!cameraConfig.sensor_applied) {
    return {
      kind: 'failed',
      requestId: tracked.id,
      sessionId: tracked.sessionId,
      message:
        cameraConfig.message ||
        'Profile not verified on sensor (camera may be using driver defaults).',
      updatedAtMs: nowMs,
    };
  }

  if (!cameraConfig.persisted) {
    return {
      kind: 'failed',
      requestId: tracked.id,
      sessionId: tracked.sessionId,
      message:
        cameraConfig.message ||
        'Sensor applied settings, but saving profile to ESP32 NVS was not confirmed.',
      updatedAtMs: nowMs,
    };
  }

  if (!cameraConfig.settings || !areCameraSettingsEqual(cameraConfig.settings, tracked.settings)) {
    return {
      kind: 'failed',
      requestId: tracked.id,
      sessionId: tracked.sessionId,
      message:
        'ESP32 reported applied settings that differ from the submitted profile — review Current Device Profile.',
      updatedAtMs: nowMs,
    };
  }

  return {
    kind: 'applied_saved',
    requestId: tracked.id,
    sessionId: tracked.sessionId,
    message: cameraConfig.message || 'Applied & saved to ESP32 NVS.',
    updatedAtMs: nowMs,
  };
}

export interface ReconcileCameraConfigInput {
  tracker: CameraConfigTrackerState;
  sessionId: string | null;
  heartbeatFresh: boolean;
  firebaseConnected: boolean;
  cameraConfig: DeviceCameraConfigStatus | null;
  nowMs: number;
  timeoutMs?: number;
}

export function reconcileCameraConfigTracker({
  tracker,
  sessionId,
  heartbeatFresh,
  firebaseConnected,
  cameraConfig,
  nowMs,
  timeoutMs = CAMERA_CONFIG_TIMEOUT_MS,
}: ReconcileCameraConfigInput): CameraConfigTrackerState {
  // 1. Reconcile active pending request
  if (tracker.pending) {
    const pending = tracker.pending;

    if (!firebaseConnected || !heartbeatFresh || !sessionId) {
      return {
        pending: null,
        unconfirmedTimeoutRequest: null,
        outcome: {
          kind: 'cancelled',
          requestId: pending.id,
          sessionId: pending.sessionId,
          message:
            'Pending settings update unverified/cancelled: connection disconnected or heartbeat became stale. Re-verify device status before sending a new command.',
          updatedAtMs: nowMs,
        },
      };
    }

    if (sessionId !== pending.sessionId) {
      return {
        pending: null,
        unconfirmedTimeoutRequest: null,
        outcome: {
          kind: 'cancelled',
          requestId: pending.id,
          sessionId: pending.sessionId,
          message: `Pending settings update unverified/cancelled: ESP32 started new session (${sessionId}).`,
          updatedAtMs: nowMs,
        },
      };
    }

    if (cameraConfig) {
      const matchedOutcome = evaluateMatchedFirmwareResponse(pending, cameraConfig, nowMs);
      if (matchedOutcome) {
        return {
          pending: null,
          unconfirmedTimeoutRequest: null,
          outcome: matchedOutcome,
        };
      }
    }

    if (nowMs - pending.submittedAtMs >= timeoutMs) {
      return {
        pending: null,
        unconfirmedTimeoutRequest: pending,
        outcome: {
          kind: 'unconfirmed_timeout',
          requestId: pending.id,
          sessionId: pending.sessionId,
          message: `Unconfirmed after ${Math.round(
            timeoutMs / 1000
          )}s — ESP32 may still apply or reject this request. Awaiting next fresh health snapshot before confirming, or send a new explicit request.`,
          updatedAtMs: nowMs,
        },
      };
    }

    return tracker;
  }

  // 2. Late reconciliation after a 45s timeout if fresh same-session status matches that timed-out ID
  if (
    tracker.unconfirmedTimeoutRequest &&
    firebaseConnected &&
    heartbeatFresh &&
    sessionId &&
    cameraConfig
  ) {
    const timedOut = tracker.unconfirmedTimeoutRequest;
    if (sessionId !== timedOut.sessionId) {
      return {
        ...tracker,
        unconfirmedTimeoutRequest: null,
      };
    }
    const lateOutcome = evaluateMatchedFirmwareResponse(timedOut, cameraConfig, nowMs);
    if (lateOutcome) {
      return {
        pending: null,
        unconfirmedTimeoutRequest: null,
        outcome: {
          ...lateOutcome,
          message: `Reconciled late response: ${lateOutcome.message}`,
        },
      };
    }
  }

  return tracker;
}

export interface TestCaptureTrialState {
  active: boolean;
  sessionId: string;
  expectedSettings: CameraSettings;
  baselineLogIds: Set<string>;
  baselineCaptureIds: Set<string>;
  startedAtMs: number;
  status: 'idle' | 'waiting_ack' | 'capturing_uploading' | 'decoding' | 'verified' | 'unverified_profile' | 'failed' | 'timeout';
  matchedLogId: string | null;
  matchedCaptureId: string | null;
  message: string | null;
}

export interface TestCaptureCandidateLog {
  id: string;
  session_id?: string | null;
  capture_id?: string | null;
  capture_source?: 'Manual' | 'Scheduled' | 'Motion' | null;
  image: string;
  width?: number | null;
  height?: number | null;
  jpeg_bytes?: number | null;
  camera_settings?: CameraSettings | null;
  camera_settings_applied?: boolean | null;
}

export function findTestCaptureTrialMatch<T extends TestCaptureCandidateLog>(
  logs: T[],
  trial: Pick<TestCaptureTrialState, 'sessionId' | 'baselineLogIds' | 'baselineCaptureIds'>,
  hasRenderableImage: (image: string) => boolean
): T | null {
  for (const log of logs) {
    if (trial.baselineLogIds.has(log.id)) continue;
    if (log.session_id !== trial.sessionId) continue;
    if (log.capture_source !== 'Manual') continue;
    if (!log.capture_id || trial.baselineCaptureIds.has(log.capture_id)) continue;
    if (!hasRenderableImage(log.image)) continue;
    return log;
  }
  return null;
}

export function verifyTestCaptureTrialSettings(
  log: Pick<TestCaptureCandidateLog, 'camera_settings' | 'camera_settings_applied'>,
  expectedSettings: CameraSettings
): { verified: boolean; reason: string } {
  if (log.camera_settings_applied !== true) {
    return {
      verified: false,
      reason: 'Capture received, profile not verified for this trial (camera_settings_applied is not true).',
    };
  }
  if (!log.camera_settings) {
    return {
      verified: false,
      reason: 'Capture received, profile not verified for this trial (camera_settings metadata missing or invalid).',
    };
  }
  if (!areCameraSettingsEqual(log.camera_settings, expectedSettings)) {
    return {
      verified: false,
      reason: 'Capture received, profile not verified for this trial (capture metadata differs from accepted profile).',
    };
  }
  return {
    verified: true,
    reason: 'Test capture received and verified against active camera settings.',
  };
}

export function formatStabilizationSeconds(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  return `${(ms / 1000).toFixed(1)} s`;
}

export function formatPresetLabel(preset: CameraPreset): string {
  switch (preset) {
    case 'night':
      return 'Night Vision';
    case 'normal':
      return 'Normal';
    default:
      return 'Custom';
  }
}

export function formatCameraProfileSummaryLine(
  cameraConfig: DeviceCameraConfigStatus | null | undefined,
  heartbeatFresh: boolean
): string {
  if (!cameraConfig || cameraConfig.schema_version !== 1) {
    return 'Unavailable (Requires camera-tuning-1.2 firmware)';
  }
  if (!cameraConfig.settings || !cameraConfig.settings_valid) {
    return 'Profile invalid or incomplete in /device_health/camera_config';
  }

  const s = cameraConfig.settings;
  const colorMode = s.grayscale ? 'Grayscale' : `Color (WB ${s.white_balance ? 'ON' : 'OFF'})`;
  const presetLabel = formatPresetLabel(s.preset);
  const brightLabel = `Bright ${s.brightness >= 0 ? `+${s.brightness}` : s.brightness}`;
  const aeLabel = s.auto_exposure
    ? `AE Auto${s.aec2 ? '+AEC2' : ''} (${s.ae_level >= 0 ? `+${s.ae_level}` : s.ae_level})`
    : `AE Manual (idx ${s.manual_exposure})`;
  const gainLabel = s.auto_gain
    ? `Gain <=${s.gain_ceiling}x`
    : `Gain Manual (idx ${s.manual_gain})`;
  const settleLabel = `Settle ${formatStabilizationSeconds(s.stabilization_ms)}`;
  const verifyLabel = cameraConfig.sensor_applied
    ? cameraConfig.persisted
      ? 'Verified · Saved (NVS)'
      : 'Verified · Not Saved'
    : 'UNVERIFIED (Driver Defaults)';
  const staleSuffix = heartbeatFresh ? '' : ' · Last known';

  return `${colorMode} · ${presetLabel} · ${brightLabel} · ${aeLabel} · ${gainLabel} · ${settleLabel} · ${verifyLabel}${staleSuffix}`;
}
