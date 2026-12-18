import { formatTimestamp } from './telemetry';

export interface SerialTailEntry {
  seq: number;
  uptime_ms: number;
  message: string;
}

export interface SerialTailSnapshot {
  boot_id: string;
  first_seq: number;
  last_seq: number;
  entries: SerialTailEntry[];
}

export type SerialSeverity = 'info' | 'warning' | 'error';

export interface SerialDisplayLine {
  id: string;
  type: 'line' | 'boot_separator';
  boot_id: string;
  seq: number;
  uptime_ms: number;
  message: string;
  severity: SerialSeverity;
  approxWallMs: number | null;
}

export interface SerialBufferState {
  lines: SerialDisplayLine[];
  seenKeys: Set<string>;
  lastBootId: string | null;
  lastSeqByBoot: Record<string, number>;
  clearedBeforeSeqByBoot: Record<string, number>;
  hasGap: boolean;
  gapCount: number;
  paused: boolean;
  bufferedSnapshots: Array<{
    tail: SerialTailSnapshot;
    heartbeatAtMs: number;
    healthUptimeMs: number;
  }>;
  lastClearNotice: boolean;
}

export const SERIAL_BUFFER_MAX_LINES = 500;

function parseNonNegInt(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export function classifySerialSeverity(message: string): SerialSeverity {
  const lower = message.toLowerCase();
  if (
    lower.includes('[err]') ||
    lower.includes('error') ||
    lower.includes('fail') ||
    lower.includes('fault') ||
    lower.includes('panic') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('disconnected')
  ) {
    return 'error';
  }
  if (
    lower.includes('[warn]') ||
    lower.includes('warn') ||
    lower.includes('stale') ||
    lower.includes('degraded') ||
    lower.includes('retry') ||
    lower.includes('delay') ||
    lower.includes('unverified')
  ) {
    return 'warning';
  }
  return 'info';
}

export function sanitizeSerialMessage(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Guard against accidental base64 JPEG or long secret tokens overflowing serial output
  if (trimmed.startsWith('data:image/') || (trimmed.startsWith('/9j/') && trimmed.length > 80)) {
    return '[omitted binary image payload]';
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('wifi_pass') ||
    lower.includes('password=') ||
    lower.includes('psk=') ||
    lower.includes('nvs_blob:')
  ) {
    return '[omitted sensitive credential/NVS line]';
  }
  if (trimmed.length > 512) {
    return `${trimmed.slice(0, 509)}...`;
  }
  return trimmed;
}

export function parseSerialTail(raw: unknown): SerialTailSnapshot | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const bootId = typeof obj.boot_id === 'string' ? obj.boot_id.trim() : '';
  if (!bootId) {
    return null;
  }

  const rawEntries = obj.entries;
  let list: unknown[] = [];
  if (Array.isArray(rawEntries)) {
    list = rawEntries;
  } else if (rawEntries && typeof rawEntries === 'object') {
    const keyed = Object.entries(rawEntries as Record<string, unknown>);
    keyed.sort(([a], [b]) => Number(a) - Number(b));
    list = keyed.map(([, val]) => val);
  }

  const entries: SerialTailEntry[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const seq = parseNonNegInt(rec.seq, -1);
    if (seq < 0) continue;
    const message = sanitizeSerialMessage(rec.message);
    if (!message) continue;
    entries.push({
      seq,
      uptime_ms: parseNonNegInt(rec.uptime_ms, 0),
      message,
    });
  }

  entries.sort((a, b) => a.seq - b.seq);

  const firstSeq =
    entries.length > 0
      ? Math.min(entries[0].seq, parseNonNegInt(obj.first_seq, entries[0].seq))
      : parseNonNegInt(obj.first_seq, 0);
  const lastSeq =
    entries.length > 0
      ? Math.max(entries[entries.length - 1].seq, parseNonNegInt(obj.last_seq, entries[entries.length - 1].seq))
      : parseNonNegInt(obj.last_seq, 0);

  return {
    boot_id: bootId,
    first_seq: firstSeq,
    last_seq: lastSeq,
    entries,
  };
}

export function createSerialBufferState(): SerialBufferState {
  return {
    lines: [],
    seenKeys: new Set<string>(),
    lastBootId: null,
    lastSeqByBoot: {},
    clearedBeforeSeqByBoot: {},
    hasGap: false,
    gapCount: 0,
    paused: false,
    bufferedSnapshots: [],
    lastClearNotice: false,
  };
}

function applySnapshotImmediate(
  state: SerialBufferState,
  tail: SerialTailSnapshot,
  heartbeatAtMs: number,
  healthUptimeMs: number
): SerialBufferState {
  const nextLines = [...state.lines];
  const nextSeen = new Set(state.seenKeys);
  const nextLastSeqByBoot = { ...state.lastSeqByBoot };
  let nextLastBootId = state.lastBootId;
  let nextHasGap = state.hasGap;
  let nextGapCount = state.gapCount;

  const clearedSeqFloor = state.clearedBeforeSeqByBoot[tail.boot_id] ?? -1;

  // Check if new entries will appear for this snapshot (not already cleared/seen)
  const freshEntries = tail.entries.filter((entry) => {
    if (entry.seq <= clearedSeqFloor) return false;
    const key = `${tail.boot_id}:${entry.seq}`;
    return !nextSeen.has(key);
  });

  if (freshEntries.length === 0) {
    return state;
  }

  // Insert a subtle boot separator when boot_id changes and we already have lines or prior boot
  if (nextLastBootId !== null && nextLastBootId !== tail.boot_id && nextLines.length > 0) {
    nextLines.push({
      id: `boot-sep-${tail.boot_id}-${freshEntries[0].seq}`,
      type: 'boot_separator',
      boot_id: tail.boot_id,
      seq: -1,
      uptime_ms: 0,
      message: `Device rebooted (boot ${tail.boot_id})`,
      severity: 'info',
      approxWallMs: heartbeatAtMs > 0 ? heartbeatAtMs : null,
    });
  }

  let prevSeqForBoot =
    nextLastSeqByBoot[tail.boot_id] !== undefined
      ? nextLastSeqByBoot[tail.boot_id]
      : clearedSeqFloor >= 0
        ? clearedSeqFloor
        : null;

  for (const entry of freshEntries) {
    if (prevSeqForBoot !== null && entry.seq > prevSeqForBoot + 1) {
      nextHasGap = true;
      nextGapCount += entry.seq - prevSeqForBoot - 1;
    } else if (prevSeqForBoot === null && entry.seq > 0 && tail.first_seq > 0) {
      // Snapshot begins mid-boot past seq 0
      nextHasGap = true;
      nextGapCount += entry.seq;
    }

    const approxWallMs =
      heartbeatAtMs > 0 && healthUptimeMs >= 0
        ? Math.max(0, heartbeatAtMs + (entry.uptime_ms - healthUptimeMs))
        : null;

    const key = `${tail.boot_id}:${entry.seq}`;
    nextSeen.add(key);
    nextLines.push({
      id: key,
      type: 'line',
      boot_id: tail.boot_id,
      seq: entry.seq,
      uptime_ms: entry.uptime_ms,
      message: entry.message,
      severity: classifySerialSeverity(entry.message),
      approxWallMs,
    });
    prevSeqForBoot = entry.seq;
  }

  if (prevSeqForBoot !== null) {
    nextLastSeqByBoot[tail.boot_id] = prevSeqForBoot;
  }
  nextLastBootId = tail.boot_id;

  const trimmed =
    nextLines.length > SERIAL_BUFFER_MAX_LINES
      ? nextLines.slice(nextLines.length - SERIAL_BUFFER_MAX_LINES)
      : nextLines;

  return {
    ...state,
    lines: trimmed,
    seenKeys: nextSeen,
    lastBootId: nextLastBootId,
    lastSeqByBoot: nextLastSeqByBoot,
    hasGap: nextHasGap,
    gapCount: nextGapCount,
    lastClearNotice: false,
  };
}

export function appendSerialSnapshot(
  state: SerialBufferState,
  tail: SerialTailSnapshot | null,
  heartbeatAtMs: number,
  healthUptimeMs: number
): SerialBufferState {
  if (!tail || tail.entries.length === 0) {
    return state;
  }

  if (state.paused) {
    const nextBuf = [...state.bufferedSnapshots, { tail, heartbeatAtMs, healthUptimeMs }];
    // Keep buffered snapshots bounded as well
    const capped = nextBuf.length > 60 ? nextBuf.slice(nextBuf.length - 60) : nextBuf;
    return {
      ...state,
      bufferedSnapshots: capped,
    };
  }

  return applySnapshotImmediate(state, tail, heartbeatAtMs, healthUptimeMs);
}

export function setSerialPaused(
  state: SerialBufferState,
  paused: boolean
): SerialBufferState {
  if (!paused && state.paused) {
    let next: SerialBufferState = { ...state, paused: false };
    for (const snap of state.bufferedSnapshots) {
      next = applySnapshotImmediate(
        next,
        snap.tail,
        snap.heartbeatAtMs,
        snap.healthUptimeMs
      );
    }
    return {
      ...next,
      bufferedSnapshots: [],
    };
  }
  return {
    ...state,
    paused,
  };
}

export function clearSerialBuffer(
  state: SerialBufferState,
  currentTail: SerialTailSnapshot | null
): SerialBufferState {
  const nextCleared: Record<string, number> = { ...state.clearedBeforeSeqByBoot };
  for (const [bootId, seq] of Object.entries(state.lastSeqByBoot)) {
    nextCleared[bootId] = Math.max(nextCleared[bootId] ?? -1, seq);
  }
  if (currentTail && currentTail.entries.length > 0) {
    const maxEntrySeq = currentTail.entries[currentTail.entries.length - 1].seq;
    nextCleared[currentTail.boot_id] = Math.max(
      nextCleared[currentTail.boot_id] ?? -1,
      maxEntrySeq
    );
  }

  return {
    ...state,
    lines: [],
    seenKeys: new Set<string>(),
    lastBootId: null,
    clearedBeforeSeqByBoot: nextCleared,
    hasGap: false,
    gapCount: 0,
    bufferedSnapshots: [],
    lastClearNotice: true,
  };
}

export function formatUptimeDuration(uptimeMs: number): string {
  if (!Number.isFinite(uptimeMs) || uptimeMs < 0) return '—';
  const totalSec = Math.floor(uptimeMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const hhmmss = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return days > 0 ? `${days}d ${hhmmss}` : hhmmss;
}

export function computeEstimatedUptimeMs(
  healthUptimeMs: number | null,
  heartbeatAtMs: number,
  serverNowMs: number,
  heartbeatFresh: boolean
): number | null {
  if (healthUptimeMs === null || !Number.isFinite(healthUptimeMs) || healthUptimeMs < 0) {
    return null;
  }
  if (!heartbeatFresh || heartbeatAtMs <= 0 || serverNowMs < heartbeatAtMs) {
    // Stop extrapolating when device heartbeat is stale or offline
    return healthUptimeMs;
  }
  const delta = Math.max(0, Math.min(25000, serverNowMs - heartbeatAtMs));
  return healthUptimeMs + delta;
}

export function buildSerialExportText(
  lines: SerialDisplayLine[],
  meta: {
    sessionId: string | null;
    bootId: string | null;
    exportedAtMs: number;
  }
): string {
  const header = [
    '# EnclosureGuard Serial Monitor Export',
    `# Exported: ${formatTimestamp(meta.exportedAtMs).full}`,
    `# Active Session: ${meta.sessionId ?? 'None'}`,
    `# Active Boot ID: ${meta.bootId ?? 'Unknown'}`,
    '# Note: Physical USB Serial operates at 115200 baud; lines shown are snapshots retained from /device_health/serial_tail.',
    '',
  ];

  const body = lines.map((line) => {
    if (line.type === 'boot_separator') {
      return `--- ${line.message} ---`;
    }
    const approx =
      line.approxWallMs !== null ? ` ~Approx ${formatTimestamp(line.approxWallMs).time}` : '';
    return `[${formatUptimeDuration(line.uptime_ms)} | #${line.seq}${approx}] ${line.message}`;
  });

  return [...header, ...body].join('\n');
}
