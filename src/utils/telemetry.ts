import { parseStrictCameraSettings, type CameraSettings } from './cameraTuning';

export type CaptureTrigger = 'motion' | 'manual' | 'probe_sweep' | 'scheduled';

export type LogCaptureSource = 'Manual' | 'Scheduled' | 'Motion';

export interface EnclosureLog {
  id: string;
  timestamp: number;
  motion: boolean;
  trigger?: CaptureTrigger;
  resistance_ohms: number;
  corrosion_drift_pct: number;
  probe_connected?: boolean;
  session_id?: string | null;
  capture_id?: string | null;
  capture_source?: LogCaptureSource | null;
  width?: number | null;
  height?: number | null;
  jpeg_bytes?: number | null;
  camera_settings?: CameraSettings | null;
  camera_settings_applied?: boolean | null;
  image: string;
}

export type CorrosionSeverity = 'normal' | 'warning' | 'critical';
export type ConnectionStatus = 'online' | 'offline' | 'waiting';
export type MotionFilter = 'all' | 'motion' | 'manual' | 'probe_sweep' | 'scheduled';
export type RemoteCommandKey = 'capture_now' | 'read_sensor_now';

export interface DeviceControlState {
  flash: boolean;
  capture_now: boolean;
  read_sensor_now: boolean;
}

export interface LiveStatusData {
  resistance_ohms: number | null;
  baseline_ohms: number | null;
  corrosion_drift_pct: number | null;
  probe_connected: boolean;
  motion: boolean;
  device_online: boolean;
  timestamp: number;
  session_id: string | null;
  sample_seq: number | null;
  sampled_at: number | null;
  sample_age_ms?: number | null;
}

export const DEFAULT_DEVICE_CONTROL: DeviceControlState = {
  flash: false,
  capture_now: false,
  read_sensor_now: false,
};

export const BASELINE_SAMPLE_TARGET = 5;
export const ESP32_HEARTBEAT_TIMEOUT_SEC = 35;
export const COMMAND_TIMEOUT_MS = 20000;

export interface CorrosionStatusInfo {
  level: CorrosionSeverity;
  label: string;
  description: string;
}

export function parseBaselineOhms(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') {
    return null;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return value;
}

export function isValidResistanceReading(resistance: number | null | undefined): resistance is number {
  return typeof resistance === 'number' && Number.isFinite(resistance) && resistance > 0;
}

export function isLogProbeValid(log: Pick<EnclosureLog, 'probe_connected' | 'resistance_ohms'> | null | undefined): boolean {
  if (!log) return false;
  if (log.probe_connected === false) return false;
  return isValidResistanceReading(log.resistance_ohms);
}

export function isLiveStatusFresh(
  liveStatus: LiveStatusData | null,
  activeSessionId: string | null,
  serverNowMs: number,
  staleThresholdMs = 20000,
  futureSkewMs = 15000
): boolean {
  if (!liveStatus) return false;
  if (activeSessionId && liveStatus.session_id !== activeSessionId) {
    return false;
  }
  if (
    liveStatus.sampled_at !== null &&
    (!Number.isFinite(liveStatus.sampled_at) ||
      liveStatus.sampled_at <= 0 ||
      liveStatus.sampled_at - serverNowMs > futureSkewMs ||
      serverNowMs - liveStatus.sampled_at > staleThresholdMs)
  ) {
    return false;
  }
  if (
    liveStatus.sample_age_ms !== undefined &&
    liveStatus.sample_age_ms !== null &&
    (!Number.isFinite(liveStatus.sample_age_ms) ||
      liveStatus.sample_age_ms < 0 ||
      liveStatus.sample_age_ms > staleThresholdMs)
  ) {
    return false;
  }
  if (liveStatus.sampled_at === null && liveStatus.timestamp <= 0) {
    return false;
  }
  // Check synchronized Unix epoch timestamp conservatively if it looks like real epoch time (>= year 2001)
  if (liveStatus.timestamp >= 1_000_000_000) {
    const tsMs = normalizeUnixTimestampMs(liveStatus.timestamp);
    if (tsMs - serverNowMs > futureSkewMs || serverNowMs - tsMs > Math.max(staleThresholdMs, 60000)) {
      return false;
    }
  }
  return true;
}

export function isValidCalibrationReading(liveStatus: LiveStatusData | null): boolean {
  return Boolean(
    liveStatus &&
      liveStatus.probe_connected &&
      isValidResistanceReading(liveStatus.resistance_ohms)
  );
}

export function computeAverageResistance(samples: number[]): number | null {
  const valid = samples.filter((value) => Number.isFinite(value) && value > 0);
  if (valid.length === 0) {
    return null;
  }
  const sum = valid.reduce((acc, value) => acc + value, 0);
  return Number((sum / valid.length).toFixed(4));
}

export type CalibrationStatus = 'idle' | 'collecting' | 'saving' | 'success' | 'error';

export interface CalibrationCollectorState {
  initialTimestamp: number;
  sessionId: string | null;
  startedAtServerMs: number;
  lastSampleSeq: number | null;
  seenSeqKeys: string[];
  timestamps: number[];
  samples: number[];
}

export interface CalibrationSessionContext {
  activeSessionId: string;
  serverNowMs: number;
  staleThresholdMs?: number;
  futureSkewMs?: number;
}

export type SampleCollectionOutcome =
  | 'collected'
  | 'completed'
  | 'ignored_invalid'
  | 'ignored_duplicate'
  | 'ignored_stale_or_wrong_session'
  | 'already_full';

export function createCalibrationCollector(
  initialTimestamp = 0,
  sessionId: string | null = null,
  startedAtServerMs = 0
): CalibrationCollectorState {
  return {
    initialTimestamp:
      Number.isFinite(initialTimestamp) && initialTimestamp > 0 ? initialTimestamp : 0,
    sessionId: sessionId && sessionId.trim().length > 0 ? sessionId.trim() : null,
    startedAtServerMs:
      Number.isFinite(startedAtServerMs) && startedAtServerMs > 0 ? startedAtServerMs : 0,
    lastSampleSeq: null,
    seenSeqKeys: [],
    timestamps: [],
    samples: [],
  };
}

export function clearCalibrationSamples(
  collector: CalibrationCollectorState
): CalibrationCollectorState {
  return {
    ...collector,
    samples: [],
    timestamps: [],
    seenSeqKeys: [],
  };
}

export function tryCollectCalibrationSample(
  collector: CalibrationCollectorState,
  liveStatus: LiveStatusData | null,
  targetCount = BASELINE_SAMPLE_TARGET,
  sessionContext?: CalibrationSessionContext
): {
  next: CalibrationCollectorState;
  outcome: SampleCollectionOutcome;
  averageOhms: number | null;
} {
  if (collector.samples.length >= targetCount) {
    return {
      next: collector,
      outcome: 'already_full',
      averageOhms: computeAverageResistance(collector.samples),
    };
  }

  if (!liveStatus) {
    return { next: collector, outcome: 'ignored_invalid', averageOhms: null };
  }

  // Strict current-session validation when sessionContext is provided
  if (sessionContext) {
    const staleThresholdMs = sessionContext.staleThresholdMs ?? 20000;
    const futureSkewMs = sessionContext.futureSkewMs ?? 15000;

    if (!liveStatus.session_id || liveStatus.session_id !== sessionContext.activeSessionId) {
      return {
        next: collector,
        outcome: 'ignored_stale_or_wrong_session',
        averageOhms: null,
      };
    }

    if (
      liveStatus.sample_seq === null ||
      !Number.isInteger(liveStatus.sample_seq) ||
      liveStatus.sample_seq < 0
    ) {
      return { next: collector, outcome: 'ignored_invalid', averageOhms: null };
    }

    const seqKey = `${liveStatus.session_id}:${liveStatus.sample_seq}`;
    if (collector.seenSeqKeys.includes(seqKey)) {
      return { next: collector, outcome: 'ignored_duplicate', averageOhms: null };
    }

    if (collector.lastSampleSeq !== null && liveStatus.sample_seq <= collector.lastSampleSeq) {
      return { next: collector, outcome: 'ignored_duplicate', averageOhms: null };
    }

    if (
      liveStatus.sampled_at === null ||
      !Number.isFinite(liveStatus.sampled_at) ||
      liveStatus.sampled_at <= 0
    ) {
      return {
        next: collector,
        outcome: 'ignored_stale_or_wrong_session',
        averageOhms: null,
      };
    }

    if (
      collector.startedAtServerMs > 0 &&
      liveStatus.sampled_at <= collector.startedAtServerMs
    ) {
      return {
        next: collector,
        outcome: 'ignored_stale_or_wrong_session',
        averageOhms: null,
      };
    }

    if (
      liveStatus.sampled_at - sessionContext.serverNowMs > futureSkewMs ||
      sessionContext.serverNowMs - liveStatus.sampled_at > staleThresholdMs
    ) {
      return {
        next: collector,
        outcome: 'ignored_stale_or_wrong_session',
        averageOhms: null,
      };
    }

    if (
      liveStatus.sample_age_ms !== undefined &&
      liveStatus.sample_age_ms !== null &&
      (!Number.isFinite(liveStatus.sample_age_ms) ||
        liveStatus.sample_age_ms < 0 ||
        liveStatus.sample_age_ms > staleThresholdMs)
    ) {
      return {
        next: collector,
        outcome: 'ignored_stale_or_wrong_session',
        averageOhms: null,
      };
    }

    // Freshness check on synchronized /live_status timestamp when epoch-sized
    if (liveStatus.timestamp >= 1_000_000_000) {
      const tsMs = normalizeUnixTimestampMs(liveStatus.timestamp);
      if (
        tsMs - sessionContext.serverNowMs > futureSkewMs ||
        sessionContext.serverNowMs - tsMs > Math.max(staleThresholdMs, 60000)
      ) {
        return {
          next: collector,
          outcome: 'ignored_stale_or_wrong_session',
          averageOhms: null,
        };
      }
    }
  }

  if (
    !liveStatus.probe_connected ||
    !isValidResistanceReading(liveStatus.resistance_ohms) ||
    !Number.isFinite(liveStatus.timestamp) ||
    liveStatus.timestamp <= 0
  ) {
    // Advance lastSampleSeq on a newly arrived invalid probe reading so we don't spin on it,
    // and clear any partial samples collected earlier in this calibration run.
    const nextSeq =
      sessionContext && liveStatus.sample_seq !== null ? liveStatus.sample_seq : collector.lastSampleSeq;
    const seqKey =
      sessionContext && liveStatus.session_id && liveStatus.sample_seq !== null
        ? `${liveStatus.session_id}:${liveStatus.sample_seq}`
        : null;
    return {
      next: {
        ...clearCalibrationSamples(collector),
        lastSampleSeq: nextSeq,
        seenSeqKeys: seqKey ? [...collector.seenSeqKeys, seqKey] : collector.seenSeqKeys,
      },
      outcome: 'ignored_invalid',
      averageOhms: null,
    };
  }

  if (
    !sessionContext &&
    ((collector.initialTimestamp > 0 && liveStatus.timestamp === collector.initialTimestamp) ||
      collector.timestamps.includes(liveStatus.timestamp))
  ) {
    return { next: collector, outcome: 'ignored_duplicate', averageOhms: null };
  }

  const nextTimestamps = [...collector.timestamps, liveStatus.timestamp];
  const nextSamples = [...collector.samples, liveStatus.resistance_ohms];
  const seqKey =
    liveStatus.session_id && liveStatus.sample_seq !== null
      ? `${liveStatus.session_id}:${liveStatus.sample_seq}`
      : null;

  const next: CalibrationCollectorState = {
    initialTimestamp: collector.initialTimestamp,
    sessionId: collector.sessionId,
    startedAtServerMs: collector.startedAtServerMs,
    lastSampleSeq: liveStatus.sample_seq ?? collector.lastSampleSeq,
    seenSeqKeys: seqKey ? [...collector.seenSeqKeys, seqKey] : collector.seenSeqKeys,
    timestamps: nextTimestamps,
    samples: nextSamples,
  };

  if (nextSamples.length >= targetCount) {
    return {
      next,
      outcome: 'completed',
      averageOhms: computeAverageResistance(nextSamples),
    };
  }

  return { next, outcome: 'collected', averageOhms: null };
}

export function parseLiveStatus(raw: unknown): LiveStatusData | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const resistance = obj.resistance_ohms === null ? NaN : Number(obj.resistance_ohms);
  const drift = obj.corrosion_drift_pct === null ? NaN : Number(obj.corrosion_drift_pct);
  const timestamp = Number(obj.timestamp);
  const probeConnected =
    obj.probe_connected === undefined ? true : Boolean(obj.probe_connected);
  const deviceOnline =
    obj.device_online === undefined ? true : Boolean(obj.device_online);
  const motion = Boolean(obj.motion);

  const sessionId =
    typeof obj.session_id === 'string' && obj.session_id.trim().length > 0
      ? obj.session_id.trim()
      : null;
  const rawSampleSeq =
    obj.sample_seq === null || obj.sample_seq === undefined || obj.sample_seq === ''
      ? NaN
      : Number(obj.sample_seq);
  const sampleSeq =
    Number.isInteger(rawSampleSeq) && rawSampleSeq >= 0 ? rawSampleSeq : null;
  const rawSampledAt =
    obj.sampled_at === null || obj.sampled_at === undefined || obj.sampled_at === ''
      ? NaN
      : Number(obj.sampled_at);
  const sampledAt = Number.isFinite(rawSampledAt) && rawSampledAt > 0 ? rawSampledAt : null;

  const rawSampleAge =
    obj.sample_age_ms === null || obj.sample_age_ms === undefined || obj.sample_age_ms === ''
      ? NaN
      : Number(obj.sample_age_ms);
  const sampleAgeMs =
    Number.isFinite(rawSampleAge) && rawSampleAge >= 0 ? rawSampleAge : null;

  const parsedBaseline = parseBaselineOhms(obj.baseline_ohms);
  // Never report 0 or invalid resistance as a valid reading when probe is disconnected
  const parsedResistance =
    probeConnected && Number.isFinite(resistance) && resistance > 0 ? resistance : null;

  let resolvedDrift: number | null = null;
  if (probeConnected && parsedResistance !== null) {
    if (obj.corrosion_drift_pct !== undefined && obj.corrosion_drift_pct !== null && Number.isFinite(drift)) {
      resolvedDrift = Math.max(0, drift);
    } else if (parsedBaseline !== null) {
      resolvedDrift = calculateCorrosionDriftPct(parsedResistance, parsedBaseline, 0);
    }
  }

  return {
    resistance_ohms: parsedResistance,
    baseline_ohms: parsedBaseline,
    corrosion_drift_pct: resolvedDrift,
    probe_connected: probeConnected,
    motion,
    device_online: deviceOnline,
    timestamp: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : 0,
    session_id: sessionId,
    sample_seq: sampleSeq,
    sampled_at: sampledAt,
    sample_age_ms: sampleAgeMs,
  };
}

export function isEsp32DeviceOnline(
  liveStatus: LiveStatusData | null,
  nowSec: number,
  timeoutSec = ESP32_HEARTBEAT_TIMEOUT_SEC
): boolean {
  if (!liveStatus || !liveStatus.device_online || liveStatus.timestamp <= 0) {
    return false;
  }
  const tsSec = normalizeUnixTimestampMs(liveStatus.timestamp) / 1000;
  return nowSec - tsSec <= timeoutSec;
}

export function parseDeviceControl(raw: unknown): DeviceControlState {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DEVICE_CONTROL };
  }
  const obj = raw as Record<string, unknown>;
  return {
    flash: Boolean(obj.flash),
    capture_now: Boolean(obj.capture_now),
    read_sensor_now: Boolean(obj.read_sensor_now),
  };
}

export function calculateCorrosionDriftPct(
  currentResistance: number,
  baselineOhms: number | null,
  fallbackPct = 0
): number {
  if (
    baselineOhms !== null &&
    Number.isFinite(baselineOhms) &&
    baselineOhms > 0 &&
    Number.isFinite(currentResistance) &&
    currentResistance > 0
  ) {
    const rawDrift = ((currentResistance - baselineOhms) / baselineOhms) * 100;
    return Math.max(0, rawDrift);
  }
  return Number.isFinite(fallbackPct) ? Math.max(0, fallbackPct) : 0;
}

export function applyBaselineToLogs(
  logs: EnclosureLog[],
  baselineOhms: number | null
): EnclosureLog[] {
  if (baselineOhms === null) {
    return logs;
  }
  return logs.map((entry) => {
    if (!isValidResistanceReading(entry.resistance_ohms)) {
      return entry;
    }
    return {
      ...entry,
      corrosion_drift_pct: calculateCorrosionDriftPct(
        entry.resistance_ohms,
        baselineOhms,
        entry.corrosion_drift_pct
      ),
    };
  });
}

export function getValidHistoricalLogs(logs: EnclosureLog[]): EnclosureLog[] {
  return logs.filter((entry) => isLogProbeValid(entry));
}

export interface FormattedTimestamp {
  date: string;
  time: string;
  full: string;
  shortTime: string;
}

export const SAMPLE_CLEAN_IMAGE = '/src/assets/images/enclosure_clean_check_1796228945203.jpg';
export const SAMPLE_INTRUSION_IMAGE = '/src/assets/images/enclosure_pest_intrusion_1796228944769.jpg';

export function normalizeUnixTimestampMs(timestamp: number): number {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return 0;
  }
  // Treat 10-digit values (< 10^11) as Unix seconds, larger values as milliseconds
  return timestamp < 1e11 ? timestamp * 1000 : timestamp;
}

export function formatTimestamp(timestamp: number): FormattedTimestamp {
  const ms = normalizeUnixTimestampMs(timestamp);
  if (ms === 0) {
    return {
      date: '—',
      time: '—',
      full: 'Invalid Timestamp',
      shortTime: '—',
    };
  }

  const d = new Date(ms);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const seconds = String(d.getSeconds()).padStart(2, '0');

  return {
    date: `${year}-${month}-${day}`,
    time: `${hours}:${minutes}:${seconds}`,
    full: `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`,
    shortTime: `${hours}:${minutes}`,
  };
}

export function getCorrosionStatus(driftPct: number): CorrosionStatusInfo {
  const value = Number.isFinite(driftPct) ? Math.max(0, driftPct) : 0;
  if (value > 5) {
    return {
      level: 'critical',
      label: 'Critical',
      description:
        'Above 5.00% — significant cumulative metal thinning and elevated failure risk',
    };
  }
  if (value >= 2) {
    return {
      level: 'warning',
      label: 'Early-to-Moderate Corrosion',
      description:
        '2.00%–5.00% — surface oxidation detected; schedule preventive maintenance',
    };
  }
  return {
    level: 'normal',
    label: 'Normal',
    description: 'Below 2.00% — baseline resistance stability',
  };
}

export function formatImageSrc(image?: string | null): string | null {
  if (!image || typeof image !== 'string') {
    return null;
  }
  const trimmed = image.trim();
  if (!trimmed) {
    return null;
  }
  if (
    trimmed.startsWith('data:image') ||
    trimmed.startsWith('/src/') ||
    trimmed.startsWith('/assets/') ||
    /^https?:\/\//i.test(trimmed)
  ) {
    return trimmed;
  }
  const cleanedBase64 = trimmed.replace(/\s+/g, '');
  return `data:image/jpeg;base64,${cleanedBase64}`;
}

export function parseEnclosureSnapshot(
  rawData: Record<string, unknown> | null | undefined,
  maxEntries = 20
): EnclosureLog[] {
  if (!rawData || typeof rawData !== 'object') {
    return [];
  }

  const entries: EnclosureLog[] = [];

  for (const [id, rawItem] of Object.entries(rawData)) {
    if (!rawItem || typeof rawItem !== 'object') {
      continue;
    }
    const item = rawItem as Record<string, unknown>;
    const timestamp = Number(item.timestamp);
    const resistance = item.resistance_ohms === null ? NaN : Number(item.resistance_ohms);
    const drift = item.corrosion_drift_pct === null ? NaN : Number(item.corrosion_drift_pct);

    if (!Number.isFinite(timestamp) || timestamp <= 0) {
      continue;
    }

    const rawTrigger = item.trigger;
    const rawSource =
      typeof item.capture_source === 'string' ? item.capture_source.trim() : '';
    const captureSource: LogCaptureSource | null =
      rawSource === 'Manual' || rawSource === 'Scheduled' || rawSource === 'Motion'
        ? rawSource
        : null;
    const motion = Boolean(item.motion) || captureSource === 'Motion';
    const trigger: CaptureTrigger =
      rawTrigger === 'manual' ||
      rawTrigger === 'probe_sweep' ||
      rawTrigger === 'motion' ||
      rawTrigger === 'scheduled'
        ? rawTrigger
        : captureSource === 'Manual'
          ? 'manual'
          : captureSource === 'Motion' || motion
            ? 'motion'
            : 'scheduled';

    const probeConnected =
      item.probe_connected === undefined ? undefined : Boolean(item.probe_connected);
    const validResistance =
      probeConnected !== false && Number.isFinite(resistance) && resistance > 0
        ? resistance
        : 0;
    const validDrift =
      validResistance > 0 && Number.isFinite(drift) ? Math.max(0, drift) : 0;

    const sessionId =
      typeof item.session_id === 'string' && item.session_id.trim().length > 0
        ? item.session_id.trim()
        : null;
    const captureId =
      typeof item.capture_id === 'string' && item.capture_id.trim().length > 0
        ? item.capture_id.trim()
        : null;

    const rawWidth = Number(item.width);
    const width =
      item.width !== undefined && Number.isInteger(rawWidth) && rawWidth > 0 ? rawWidth : undefined;
    const rawHeight = Number(item.height);
    const height =
      item.height !== undefined && Number.isInteger(rawHeight) && rawHeight > 0
        ? rawHeight
        : undefined;
    const rawJpegBytes = Number(item.jpeg_bytes);
    const jpegBytes =
      item.jpeg_bytes !== undefined && Number.isInteger(rawJpegBytes) && rawJpegBytes >= 0
        ? rawJpegBytes
        : undefined;
    const cameraSettings =
      item.camera_settings !== undefined ? parseStrictCameraSettings(item.camera_settings) : undefined;
    const cameraSettingsApplied =
      typeof item.camera_settings_applied === 'boolean' ? item.camera_settings_applied : undefined;

    entries.push({
      id,
      timestamp,
      motion,
      trigger,
      resistance_ohms: validResistance,
      corrosion_drift_pct: validDrift,
      ...(probeConnected !== undefined ? { probe_connected: probeConnected } : {}),
      ...(sessionId ? { session_id: sessionId } : {}),
      ...(captureId ? { capture_id: captureId } : {}),
      ...(captureSource ? { capture_source: captureSource } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(jpegBytes !== undefined ? { jpeg_bytes: jpegBytes } : {}),
      ...(cameraSettings !== undefined ? { camera_settings: cameraSettings } : {}),
      ...(cameraSettingsApplied !== undefined
        ? { camera_settings_applied: cameraSettingsApplied }
        : {}),
      image: typeof item.image === 'string' ? item.image : '',
    });
  }

  // Sort descending by timestamp so newest entry is ALWAYS at index 0
  entries.sort(
    (a, b) => normalizeUnixTimestampMs(b.timestamp) - normalizeUnixTimestampMs(a.timestamp)
  );
  if (entries.length > maxEntries) {
    return entries.slice(0, maxEntries);
  }
  return entries;
}

export function getLogTrigger(
  log: EnclosureLog,
  manualIds?: ReadonlySet<string>,
  probeSweepIds?: ReadonlySet<string>
): CaptureTrigger {
  if (log.trigger === 'manual' || manualIds?.has(log.id)) {
    return 'manual';
  }
  if (log.trigger === 'probe_sweep' || probeSweepIds?.has(log.id)) {
    return 'probe_sweep';
  }
  if (log.motion || log.trigger === 'motion') {
    return 'motion';
  }
  return 'scheduled';
}

export function filterEnclosureLogs(
  logs: EnclosureLog[],
  filter: MotionFilter,
  manualIds?: ReadonlySet<string>,
  probeSweepIds?: ReadonlySet<string>
): EnclosureLog[] {
  if (filter === 'motion') {
    return logs.filter((entry) => getLogTrigger(entry, manualIds, probeSweepIds) === 'motion');
  }
  if (filter === 'manual') {
    return logs.filter((entry) => getLogTrigger(entry, manualIds, probeSweepIds) === 'manual');
  }
  if (filter === 'probe_sweep') {
    return logs.filter(
      (entry) => getLogTrigger(entry, manualIds, probeSweepIds) === 'probe_sweep'
    );
  }
  if (filter === 'scheduled') {
    return logs.filter(
      (entry) => getLogTrigger(entry, manualIds, probeSweepIds) === 'scheduled'
    );
  }
  return logs;
}

export function findManualCaptureMatch(
  logs: EnclosureLog[],
  baselineIds: ReadonlySet<string>,
  startedAtSec = 0,
  options?: {
    activeSessionId?: string | null;
    expectedCaptureId?: string | null;
  }
): EnclosureLog | null {
  const candidates = logs.filter((entry) => {
    if (baselineIds.has(entry.id)) {
      return false;
    }
    if (entry.trigger === 'probe_sweep') {
      return false;
    }
    if (
      options?.activeSessionId &&
      entry.session_id &&
      entry.session_id !== options.activeSessionId
    ) {
      return false;
    }
    if (startedAtSec > 0) {
      const entrySec = normalizeUnixTimestampMs(entry.timestamp) / 1000;
      // Allow 5s clock skew between browser and ESP32 NTP
      if (entrySec > 0 && entrySec < startedAtSec - 5) {
        return false;
      }
    }
    return true;
  });

  if (candidates.length === 0) {
    return null;
  }

  if (options?.expectedCaptureId) {
    const exactIdMatch = candidates.find(
      (entry) => entry.capture_id === options.expectedCaptureId
    );
    if (exactIdMatch) {
      return exactIdMatch;
    }
  }

  // Prefer explicit Manual capture_source/trigger first, then non-motion capture with image, then non-motion, then any new image entry
  return (
    candidates.find(
      (entry) =>
        (entry.capture_source === 'Manual' || entry.trigger === 'manual') &&
        Boolean(formatImageSrc(entry.image))
    ) ??
    candidates.find(
      (entry) => entry.capture_source === 'Manual' || entry.trigger === 'manual'
    ) ??
    candidates.find((entry) => !entry.motion && Boolean(formatImageSrc(entry.image))) ??
    candidates.find((entry) => !entry.motion) ??
    candidates.find((entry) => Boolean(formatImageSrc(entry.image))) ??
    candidates[0]
  );
}

export interface TelemetryLogWritePayload {
  timestamp: number;
  motion: boolean;
  trigger: CaptureTrigger;
  resistance_ohms: number;
  corrosion_drift_pct: number;
  image: string;
}

export function buildCommandLogPayload(
  trigger: 'manual' | 'probe_sweep',
  liveStatus: LiveStatusData | null,
  baselineOhms: number | null,
  nowSec = Math.floor(Date.now() / 1000)
): TelemetryLogWritePayload {
  const validLiveResistance =
    liveStatus &&
    liveStatus.probe_connected &&
    isValidResistanceReading(liveStatus.resistance_ohms)
      ? Number(liveStatus.resistance_ohms.toFixed(4))
      : 0;

  const effectiveBaseline = baselineOhms ?? liveStatus?.baseline_ohms ?? null;
  let driftPct = 0;
  if (validLiveResistance > 0 && liveStatus) {
    if (liveStatus.corrosion_drift_pct !== null) {
      driftPct = Number(Math.max(0, liveStatus.corrosion_drift_pct).toFixed(2));
    } else if (effectiveBaseline !== null && effectiveBaseline > 0) {
      driftPct = Number(
        calculateCorrosionDriftPct(validLiveResistance, effectiveBaseline, 0).toFixed(2)
      );
    }
  }

  const liveTsSec =
    liveStatus && liveStatus.timestamp > 0
      ? Math.floor(normalizeUnixTimestampMs(liveStatus.timestamp) / 1000)
      : 0;
  const timestamp = liveTsSec > 0 ? Math.max(nowSec, liveTsSec) : nowSec;

  return {
    timestamp,
    motion: false,
    trigger,
    resistance_ohms: validLiveResistance,
    corrosion_drift_pct: driftPct,
    image: '',
  };
}

export function formatTriggerLabel(trigger: CaptureTrigger): string {
  switch (trigger) {
    case 'manual':
      return 'Manual Capture';
    case 'probe_sweep':
      return 'Probe Sweep';
    case 'motion':
      return 'Motion Detected';
    default:
      return 'Scheduled Check';
  }
}

export function buildTelemetryCsv(
  logs: EnclosureLog[],
  manualIds?: ReadonlySet<string>,
  probeSweepIds?: ReadonlySet<string>
): string {
  const header = [
    'Entry ID',
    'Timestamp (Unix)',
    'Formatted Time',
    'Capture Trigger',
    'Resistance (Ohms)',
    'Corrosion Drift (%)',
    'Has Image',
  ].join(',');

  const rows = logs.map((log) => {
    const formatted = formatTimestamp(log.timestamp).full;
    const trigger = getLogTrigger(log, manualIds, probeSweepIds);
    const triggerLabel = formatTriggerLabel(trigger);
    const resistanceLabel = isValidResistanceReading(log.resistance_ohms)
      ? log.resistance_ohms.toFixed(4)
      : 'INVALID';
    return [
      `"${log.id}"`,
      log.timestamp,
      `"${formatted}"`,
      `"${triggerLabel}"`,
      resistanceLabel,
      log.corrosion_drift_pct.toFixed(2),
      log.image.trim().length > 0 ? 'Yes' : 'No',
    ].join(',');
  });

  return [header, ...rows].join('\n');
}

export function createSampleLogs(): EnclosureLog[] {
  const baseTimestamp = 1733184000;
  const sampleOffsets: Array<{
    deltaSec: number;
    motion: boolean;
    resistance: number;
    drift: number;
    hasImage: boolean;
  }> = [
    { deltaSec: 0, motion: false, resistance: 1.008, drift: 0.8, hasImage: true },
    { deltaSec: 1800, motion: false, resistance: 1.010, drift: 1.0, hasImage: true },
    { deltaSec: 3600, motion: true, resistance: 1.012, drift: 1.2, hasImage: true },
    { deltaSec: 5400, motion: false, resistance: 1.014, drift: 1.4, hasImage: false },
    { deltaSec: 7200, motion: false, resistance: 1.016, drift: 1.6, hasImage: true },
    { deltaSec: 9000, motion: true, resistance: 1.019, drift: 1.9, hasImage: true },
    { deltaSec: 10800, motion: false, resistance: 1.021, drift: 2.1, hasImage: true },
    { deltaSec: 12600, motion: false, resistance: 1.024, drift: 2.4, hasImage: true },
    { deltaSec: 14400, motion: true, resistance: 1.027, drift: 2.7, hasImage: true },
    { deltaSec: 16200, motion: false, resistance: 1.029, drift: 2.9, hasImage: true },
    { deltaSec: 18000, motion: false, resistance: 1.031, drift: 3.1, hasImage: true },
    { deltaSec: 19800, motion: false, resistance: 1.034, drift: 3.4, hasImage: true },
    { deltaSec: 21600, motion: true, resistance: 1.037, drift: 3.7, hasImage: true },
    { deltaSec: 23400, motion: false, resistance: 1.039, drift: 3.9, hasImage: true },
    { deltaSec: 25200, motion: false, resistance: 1.042, drift: 4.2, hasImage: true },
    { deltaSec: 27000, motion: false, resistance: 1.045, drift: 4.5, hasImage: true },
    { deltaSec: 28800, motion: true, resistance: 1.048, drift: 4.8, hasImage: true },
    { deltaSec: 30600, motion: false, resistance: 1.051, drift: 5.1, hasImage: true },
    { deltaSec: 32400, motion: false, resistance: 1.053, drift: 5.3, hasImage: true },
    { deltaSec: 34200, motion: true, resistance: 1.056, drift: 5.6, hasImage: true },
  ];

  return sampleOffsets
    .map((item, idx) => ({
      id: `log-${String(idx + 1).padStart(3, '0')}`,
      timestamp: baseTimestamp + item.deltaSec,
      motion: item.motion,
      resistance_ohms: item.resistance,
      corrosion_drift_pct: item.drift,
      image: !item.hasImage
        ? ''
        : item.motion
          ? SAMPLE_INTRUSION_IMAGE
          : SAMPLE_CLEAN_IMAGE,
    }))
    .sort((a, b) => b.timestamp - a.timestamp);
}

export function createSimulatedEntry(
  previousLogs: EnclosureLog[],
  motion: boolean,
  trigger?: CaptureTrigger
): EnclosureLog {
  const latest = previousLogs.reduce<EnclosureLog | null>(
    (newest, item) => (!newest || item.timestamp > newest.timestamp ? item : newest),
    null
  );
  const nextTimestamp = latest ? latest.timestamp + 1800 : 1733220000;
  const baseResistance = latest && latest.resistance_ohms > 0 ? latest.resistance_ohms : 1.0;
  const nextResistance = Number((baseResistance + (motion ? 0.004 : 0.002)).toFixed(3));
  const nextDrift = Math.max(0, Number(((nextResistance - 1.0) * 100).toFixed(2)));
  const resolvedTrigger: CaptureTrigger = trigger ?? (motion ? 'motion' : 'scheduled');

  return {
    id: `${resolvedTrigger === 'probe_sweep' ? 'sweep' : resolvedTrigger === 'manual' ? 'manual' : 'sim'}-${nextTimestamp}`,
    timestamp: nextTimestamp,
    motion,
    trigger: resolvedTrigger,
    resistance_ohms: nextResistance,
    corrosion_drift_pct: nextDrift,
    image:
      resolvedTrigger === 'probe_sweep'
        ? ''
        : motion
          ? SAMPLE_INTRUSION_IMAGE
          : SAMPLE_CLEAN_IMAGE,
  };
}
