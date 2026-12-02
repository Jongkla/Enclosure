import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseEnclosureSnapshot,
  getCorrosionStatus,
  formatImageSrc,
  formatTimestamp,
  filterEnclosureLogs,
  createSampleLogs,
  createSimulatedEntry,
  buildTelemetryCsv,
  parseBaselineOhms,
  parseDeviceControl,
  parseLiveStatus,
  calculateCorrosionDriftPct,
  applyBaselineToLogs,
  computeAverageResistance,
  isValidCalibrationReading,
} from './telemetry';

test('getCorrosionStatus classifies Normal, Warning, and Critical (>5%) thresholds', () => {
  assert.equal(getCorrosionStatus(0).level, 'normal');
  assert.equal(getCorrosionStatus(2.49).level, 'normal');
  assert.equal(getCorrosionStatus(2.5).level, 'warning');
  assert.equal(getCorrosionStatus(5.0).level, 'warning');
  assert.equal(getCorrosionStatus(5.01).level, 'critical');
  assert.equal(getCorrosionStatus(6.4).label, 'Critical');
});

test('formatImageSrc handles raw base64, data URIs, local paths, and empty values', () => {
  assert.equal(formatImageSrc(''), null);
  assert.equal(formatImageSrc('   '), null);
  assert.equal(formatImageSrc(null), null);
  assert.equal(
    formatImageSrc('/9j/4AAQSkZJRgABAQAAAQABAAD'),
    'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD'
  );
  assert.equal(
    formatImageSrc('data:image/jpeg;base64,ABC123'),
    'data:image/jpeg;base64,ABC123'
  );
  assert.equal(
    formatImageSrc('/src/assets/images/enclosure_clean_check_1796228945203.jpg'),
    '/src/assets/images/enclosure_clean_check_1796228945203.jpg'
  );
  assert.equal(
    formatImageSrc('https://xyzcompany.supabase.co/storage/v1/object/public/enclosure/frame-1.jpg'),
    'https://xyzcompany.supabase.co/storage/v1/object/public/enclosure/frame-1.jpg'
  );
  assert.equal(
    formatImageSrc('http://example.com/capture.jpg'),
    'http://example.com/capture.jpg'
  );
  assert.equal(
    formatImageSrc('/9j/4AAQ\nSkZJRg=='),
    'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
  );
});

test('parseEnclosureSnapshot sorts descending by timestamp (newest at index 0) and caps to latest 20 entries', () => {
  const raw: Record<string, unknown> = {};
  for (let i = 1; i <= 25; i++) {
    raw[`k${i}`] = {
      timestamp: 1733184000 + i * 60,
      motion: i % 3 === 0,
      resistance_ohms: 1.0 + i * 0.001,
      corrosion_drift_pct: i * 0.1,
      image: 'abc123',
    };
  }
  raw['invalid'] = { motion: true };

  const parsed = parseEnclosureSnapshot(raw, 20);
  assert.equal(parsed.length, 20);
  assert.equal(parsed[0].id, 'k25');
  assert.equal(parsed[19].id, 'k6');
  assert.ok(parsed[0].timestamp > parsed[19].timestamp);
});

test('formatTimestamp formats 10-digit Unix seconds properly', () => {
  const formatted = formatTimestamp(1733184000);
  assert.match(formatted.full, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.match(formatted.shortTime, /^\d{2}:\d{2}$/);
});

test('filterEnclosureLogs filters by motion status', () => {
  const sample = createSampleLogs();
  assert.equal(sample.length, 20);
  const motionOnly = filterEnclosureLogs(sample, 'motion');
  const scheduledOnly = filterEnclosureLogs(sample, 'scheduled');
  assert.ok(motionOnly.every((e) => e.motion));
  assert.ok(scheduledOnly.every((e) => !e.motion));
  assert.equal(motionOnly.length + scheduledOnly.length, sample.length);
});

test('createSimulatedEntry increments resistance and drift accurately', () => {
  const sample = createSampleLogs();
  const next = createSimulatedEntry(sample, true);
  assert.ok(next.timestamp > sample[0].timestamp);
  assert.ok(next.resistance_ohms > sample[0].resistance_ohms);
  assert.equal(next.motion, true);
});

test('buildTelemetryCsv outputs header and matching row count', () => {
  const sample = createSampleLogs();
  const csv = buildTelemetryCsv(sample);
  const lines = csv.split('\n');
  assert.equal(lines.length, 21);
});

test('parseBaselineOhms validates positive finite resistance numbers', () => {
  assert.equal(parseBaselineOhms(null), null);
  assert.equal(parseBaselineOhms(undefined), null);
  assert.equal(parseBaselineOhms(0), null);
  assert.equal(parseBaselineOhms(-1.2), null);
  assert.equal(parseBaselineOhms('1.025'), 1.025);
  assert.equal(parseBaselineOhms(1.045), 1.045);
});

test('parseDeviceControl normalizes missing or partial /device_control objects', () => {
  assert.deepEqual(parseDeviceControl(null), {
    flash: false,
    capture_now: false,
    read_sensor_now: false,
  });
  assert.deepEqual(
    parseDeviceControl({ flash: true, capture_now: 1 }),
    {
      flash: true,
      capture_now: true,
      read_sensor_now: false,
    }
  );
});

test('calculateCorrosionDriftPct and applyBaselineToLogs compute ((R - R0) / R0) * 100', () => {
  const drift = calculateCorrosionDriftPct(1.045, 1.0);
  assert.ok(Math.abs(drift - 4.5) < 1e-9);
  assert.equal(calculateCorrosionDriftPct(1.045, null, 4.5), 4.5);

  const sample = createSampleLogs();
  const latestR = sample[0].resistance_ohms;
  const recalibrated = applyBaselineToLogs(sample, latestR);
  assert.equal(recalibrated[0].corrosion_drift_pct, 0);
});

test('parseLiveStatus parses /live_status fields and handles disconnected probe', () => {
  assert.equal(parseLiveStatus(null), null);

  const connected = parseLiveStatus({
    resistance_ohms: 1.052,
    baseline_ohms: 1.02,
    corrosion_drift_pct: 3.14,
    probe_connected: true,
    timestamp: 1733184000,
  });
  assert.deepEqual(connected, {
    resistance_ohms: 1.052,
    baseline_ohms: 1.02,
    corrosion_drift_pct: 3.14,
    probe_connected: true,
    timestamp: 1733184000,
  });

  const disconnected = parseLiveStatus({
    resistance_ohms: 0,
    baseline_ohms: 1.02,
    corrosion_drift_pct: -0.12,
    probe_connected: false,
    timestamp: 1733184002,
  });
  assert.equal(disconnected?.probe_connected, false);
  assert.equal(disconnected?.baseline_ohms, 1.02);
  assert.equal(disconnected?.corrosion_drift_pct, 0);
});

test('calculateCorrosionDriftPct clamps negative values to 0.00%', () => {
  assert.equal(calculateCorrosionDriftPct(1.04, 1.05), 0);
  assert.equal(calculateCorrosionDriftPct(1.0, null, -0.12), 0);
});

test('computeAverageResistance and isValidCalibrationReading validate and average 5 samples', () => {
  assert.equal(
    isValidCalibrationReading({
      resistance_ohms: 1.045,
      baseline_ohms: null,
      corrosion_drift_pct: 0,
      probe_connected: true,
      timestamp: 1733184000,
    }),
    true
  );
  assert.equal(
    isValidCalibrationReading({
      resistance_ohms: 1.045,
      baseline_ohms: null,
      corrosion_drift_pct: 0,
      probe_connected: false,
      timestamp: 1733184000,
    }),
    false
  );
  assert.equal(
    isValidCalibrationReading({
      resistance_ohms: 0,
      baseline_ohms: null,
      corrosion_drift_pct: 0,
      probe_connected: true,
      timestamp: 1733184000,
    }),
    false
  );

  const avg = computeAverageResistance([1.044, 1.045, 1.046, 1.045, 1.047]);
  assert.equal(avg, 1.0454);
  assert.equal(computeAverageResistance([]), null);
});
