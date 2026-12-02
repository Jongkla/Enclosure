export interface EnclosureLog {
  id: string;
  timestamp: number;
  motion: boolean;
  resistance_ohms: number;
  corrosion_drift_pct: number;
  image: string;
}

export type CorrosionSeverity = 'normal' | 'warning' | 'critical';
export type ConnectionStatus = 'online' | 'waiting';
export type MotionFilter = 'all' | 'motion' | 'scheduled';

export interface DeviceControlState {
  flash: boolean;
  capture_now: boolean;
  read_sensor_now: boolean;
}

export interface LiveStatusData {
  resistance_ohms: number;
  baseline_ohms: number | null;
  corrosion_drift_pct: number;
  probe_connected: boolean;
  timestamp: number;
}

export const DEFAULT_DEVICE_CONTROL: DeviceControlState = {
  flash: false,
  capture_now: false,
  read_sensor_now: false,
};

export const BASELINE_SAMPLE_TARGET = 5;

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

export function isValidCalibrationReading(liveStatus: LiveStatusData | null): boolean {
  return Boolean(
    liveStatus &&
      liveStatus.probe_connected &&
      Number.isFinite(liveStatus.resistance_ohms) &&
      liveStatus.resistance_ohms > 0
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

export function parseLiveStatus(raw: unknown): LiveStatusData | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const resistance = Number(obj.resistance_ohms);
  const drift = Number(obj.corrosion_drift_pct);
  const timestamp = Number(obj.timestamp);
  const probeConnected =
    obj.probe_connected === undefined ? true : Boolean(obj.probe_connected);

  const parsedBaseline = parseBaselineOhms(obj.baseline_ohms);
  const parsedResistance = Number.isFinite(resistance) ? resistance : 0;
  const hasExplicitDrift = obj.corrosion_drift_pct !== undefined && Number.isFinite(drift);
  const resolvedDrift = hasExplicitDrift
    ? Math.max(0, drift)
    : calculateCorrosionDriftPct(parsedResistance, parsedBaseline, 0);

  return {
    resistance_ohms: parsedResistance,
    baseline_ohms: parsedBaseline,
    corrosion_drift_pct: resolvedDrift,
    probe_connected: probeConnected,
    timestamp: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : 0,
  };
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
    Number.isFinite(currentResistance)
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
  return logs.map((entry) => ({
    ...entry,
    corrosion_drift_pct: calculateCorrosionDriftPct(
      entry.resistance_ohms,
      baselineOhms,
      entry.corrosion_drift_pct
    ),
  }));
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
  const value = Number.isFinite(driftPct) ? driftPct : 0;
  if (value > 5) {
    return {
      level: 'critical',
      label: 'Critical',
      description: 'Drift exceeds 5.0% threshold — inspect copper ER probe',
    };
  }
  if (value >= 2.5) {
    return {
      level: 'warning',
      label: 'Warning',
      description: 'Elevated oxidation rate — schedule inspection',
    };
  }
  return {
    level: 'normal',
    label: 'Normal',
    description: 'Nominal copper ER probe baseline',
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
    const resistance = Number(item.resistance_ohms);
    const drift = Number(item.corrosion_drift_pct);

    if (!Number.isFinite(timestamp) || timestamp <= 0) {
      continue;
    }

    entries.push({
      id,
      timestamp,
      motion: Boolean(item.motion),
      resistance_ohms: Number.isFinite(resistance) ? resistance : 0,
      corrosion_drift_pct: Number.isFinite(drift) ? Math.max(0, drift) : 0,
      image: typeof item.image === 'string' ? item.image : '',
    });
  }

  entries.sort(
    (a, b) => normalizeUnixTimestampMs(b.timestamp) - normalizeUnixTimestampMs(a.timestamp)
  );
  if (entries.length > maxEntries) {
    return entries.slice(0, maxEntries);
  }
  return entries;
}

export function filterEnclosureLogs(
  logs: EnclosureLog[],
  filter: MotionFilter
): EnclosureLog[] {
  if (filter === 'motion') {
    return logs.filter((entry) => entry.motion);
  }
  if (filter === 'scheduled') {
    return logs.filter((entry) => !entry.motion);
  }
  return logs;
}

export function buildTelemetryCsv(logs: EnclosureLog[]): string {
  const header = [
    'Entry ID',
    'Timestamp (Unix)',
    'Formatted Time',
    'Motion Trigger (RCWL-0516)',
    'Resistance (Ohms)',
    'Corrosion Drift (%)',
    'Has Image',
  ].join(',');

  const rows = logs.map((log) => {
    const formatted = formatTimestamp(log.timestamp).full;
    const triggerLabel = log.motion ? 'Motion Detected' : 'Scheduled Check';
    return [
      `"${log.id}"`,
      log.timestamp,
      `"${formatted}"`,
      `"${triggerLabel}"`,
      log.resistance_ohms.toFixed(4),
      log.corrosion_drift_pct.toFixed(2),
      log.image.trim().length > 0 ? 'Yes' : 'No',
    ].join(',');
  });

  return [header, ...rows].join('\n');
}

export function createSampleLogs(): EnclosureLog[] {
  const baseTimestamp = 1733184000; // Dec 2024 Unix seconds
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
  motion: boolean
): EnclosureLog {
  const latest = previousLogs.reduce<EnclosureLog | null>(
    (newest, item) => (!newest || item.timestamp > newest.timestamp ? item : newest),
    null
  );
  const nextTimestamp = latest ? latest.timestamp + 1800 : 1733220000;
  const baseResistance = latest ? latest.resistance_ohms : 1.0;
  const nextResistance = Number((baseResistance + (motion ? 0.004 : 0.002)).toFixed(3));
  const nextDrift = Math.max(0, Number(((nextResistance - 1.0) * 100).toFixed(2)));

  return {
    id: `sim-${nextTimestamp}`,
    timestamp: nextTimestamp,
    motion,
    resistance_ohms: nextResistance,
    corrosion_drift_pct: nextDrift,
    image: motion ? SAMPLE_INTRUSION_IMAGE : SAMPLE_CLEAN_IMAGE,
  };
}
