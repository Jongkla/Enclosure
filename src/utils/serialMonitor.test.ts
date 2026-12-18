import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendSerialSnapshot,
  buildSerialExportText,
  classifySerialSeverity,
  clearSerialBuffer,
  computeEstimatedUptimeMs,
  createSerialBufferState,
  formatUptimeDuration,
  parseSerialTail,
  SERIAL_BUFFER_MAX_LINES,
  setSerialPaused,
} from './serialMonitor';

test('parseSerialTail normalizes array or object-keyed entries sorted by seq and strips unsafe binary lines', () => {
  assert.equal(parseSerialTail(null), null);
  assert.equal(parseSerialTail({ entries: [] }), null);

  const fromObject = parseSerialTail({
    boot_id: 'b-42',
    first_seq: 10,
    last_seq: 12,
    entries: {
      '2': { seq: 12, uptime_ms: 5200, message: 'OK ready' },
      '0': { seq: 10, uptime_ms: 4100, message: 'Starting diagnostics' },
      '1': { seq: 11, uptime_ms: 4500, message: `data:image/jpeg;base64,${'A'.repeat(120)}` },
    },
  });

  assert.equal(fromObject?.boot_id, 'b-42');
  assert.equal(fromObject?.entries.length, 3);
  assert.deepEqual(
    fromObject?.entries.map((e) => e.seq),
    [10, 11, 12]
  );
  assert.equal(fromObject?.entries[1].message, '[omitted binary image payload]');
});

test('appendSerialSnapshot deduplicates (boot_id, seq), detects gaps, inserts boot separators, and enforces 500-line cap', () => {
  let buf = createSerialBufferState();
  const baseMs = 1796260000000;

  buf = appendSerialSnapshot(
    buf,
    {
      boot_id: 'boot-1',
      first_seq: 0,
      last_seq: 2,
      entries: [
        { seq: 0, uptime_ms: 1000, message: 'Boot started' },
        { seq: 1, uptime_ms: 2000, message: 'WARN low signal' },
        { seq: 2, uptime_ms: 3000, message: 'ERR camera fail' },
      ],
    },
    baseMs,
    3000
  );
  assert.equal(buf.lines.length, 3);
  assert.equal(buf.lines[1].severity, 'warning');
  assert.equal(buf.lines[2].severity, 'error');
  assert.equal(buf.hasGap, false);

  // Repeated snapshot with overlap + gap (missing seq 3)
  buf = appendSerialSnapshot(
    buf,
    {
      boot_id: 'boot-1',
      first_seq: 1,
      last_seq: 4,
      entries: [
        { seq: 1, uptime_ms: 2000, message: 'WARN low signal' },
        { seq: 2, uptime_ms: 3000, message: 'ERR camera fail' },
        { seq: 4, uptime_ms: 5000, message: 'Recovered' },
      ],
    },
    baseMs + 2000,
    5000
  );
  assert.equal(buf.lines.length, 4);
  assert.equal(buf.hasGap, true);
  assert.equal(buf.gapCount, 1);

  // Reboot -> boot_id changes -> boot separator inserted
  buf = appendSerialSnapshot(
    buf,
    {
      boot_id: 'boot-2',
      first_seq: 0,
      last_seq: 0,
      entries: [{ seq: 0, uptime_ms: 500, message: 'Reboot complete' }],
    },
    baseMs + 10000,
    500
  );
  assert.equal(buf.lines.length, 6);
  assert.equal(buf.lines[4].type, 'boot_separator');

  // 500-line bounded cap
  const bulkEntries = Array.from({ length: 550 }, (_, idx) => ({
    seq: idx + 1,
    uptime_ms: (idx + 1) * 100,
    message: `Line ${idx + 1}`,
  }));
  buf = appendSerialSnapshot(
    buf,
    { boot_id: 'boot-2', first_seq: 1, last_seq: 550, entries: bulkEntries },
    baseMs + 70000,
    60000
  );
  assert.equal(buf.lines.length, SERIAL_BUFFER_MAX_LINES);
});

test('Pause/Resume buffers snapshots without duplicates and Clear prevents stale snapshot resurrection', () => {
  let buf = createSerialBufferState();
  const tail1 = {
    boot_id: 'boot-A',
    first_seq: 0,
    last_seq: 1,
    entries: [
      { seq: 0, uptime_ms: 1000, message: 'Line 0' },
      { seq: 1, uptime_ms: 2000, message: 'Line 1' },
    ],
  };
  buf = appendSerialSnapshot(buf, tail1, 1796260000000, 2000);
  assert.equal(buf.lines.length, 2);

  // Pause and receive duplicate + new line
  buf = setSerialPaused(buf, true);
  buf = appendSerialSnapshot(
    buf,
    {
      boot_id: 'boot-A',
      first_seq: 1,
      last_seq: 2,
      entries: [
        { seq: 1, uptime_ms: 2000, message: 'Line 1' },
        { seq: 2, uptime_ms: 3000, message: 'Line 2' },
      ],
    },
    1796260001000,
    3000
  );
  assert.equal(buf.lines.length, 2);
  assert.equal(buf.bufferedSnapshots.length, 1);

  buf = setSerialPaused(buf, false);
  assert.equal(buf.lines.length, 3);
  assert.equal(buf.bufferedSnapshots.length, 0);

  // Clear locally -> re-delivering same snapshot up to seq 2 stays cleared
  buf = clearSerialBuffer(buf, {
    boot_id: 'boot-A',
    first_seq: 1,
    last_seq: 2,
    entries: [
      { seq: 1, uptime_ms: 2000, message: 'Line 1' },
      { seq: 2, uptime_ms: 3000, message: 'Line 2' },
    ],
  });
  assert.equal(buf.lines.length, 0);
  assert.equal(buf.lastClearNotice, true);

  buf = appendSerialSnapshot(buf, tail1, 1796260005000, 5000);
  assert.equal(buf.lines.length, 0);

  // Only seq >= 3 appears after clear
  buf = appendSerialSnapshot(
    buf,
    {
      boot_id: 'boot-A',
      first_seq: 2,
      last_seq: 3,
      entries: [
        { seq: 2, uptime_ms: 3000, message: 'Line 2' },
        { seq: 3, uptime_ms: 6000, message: 'Line 3 after clear' },
      ],
    },
    1796260006000,
    6000
  );
  assert.equal(buf.lines.length, 1);
  assert.equal(buf.lines[0].seq, 3);

  const txt = buildSerialExportText(buf.lines, {
    sessionId: 'sess-1',
    bootId: 'boot-A',
    exportedAtMs: 1796260010000,
  });
  assert.match(txt, /~Approx/);
  assert.match(txt, /115200 baud/);
  assert.match(txt, /Line 3 after clear/);
});

test('computeEstimatedUptimeMs extrapolates while fresh and freezes when stale, classifySerialSeverity classifies properly', () => {
  const hbMs = 1796260000000;
  assert.equal(computeEstimatedUptimeMs(60000, hbMs, hbMs + 4000, true), 64000);
  assert.equal(computeEstimatedUptimeMs(60000, hbMs, hbMs + 35000, false), 60000);
  assert.equal(formatUptimeDuration(90061000), '1d 01:01:01');
  assert.equal(classifySerialSeverity('[ERR] INA219 overflow'), 'error');
  assert.equal(classifySerialSeverity('[WARN] Heartbeat delayed'), 'warning');
  assert.equal(classifySerialSeverity('Telemetry sent'), 'info');
});
