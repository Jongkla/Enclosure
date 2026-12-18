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
  isEsp32DeviceOnline,
  getValidHistoricalLogs,
  createCalibrationCollector,
  tryCollectCalibrationSample,
  getLogTrigger,
  findManualCaptureMatch,
  buildCommandLogPayload,
  isLogProbeValid,
  isLiveStatusFresh,
} from './telemetry';

test('getCorrosionStatus classifies Normal (<2%), Early-to-Moderate Corrosion (2%-5%), and Critical (>5%) RRL thresholds', () => {
  assert.equal(getCorrosionStatus(-0.12).level, 'normal');
  assert.equal(getCorrosionStatus(-0.12).label, 'Normal');
  assert.equal(getCorrosionStatus(0).level, 'normal');
  assert.equal(getCorrosionStatus(1.99).level, 'normal');
  assert.equal(getCorrosionStatus(1.99).label, 'Normal');

  assert.equal(getCorrosionStatus(2.0).level, 'warning');
  assert.equal(getCorrosionStatus(2.0).label, 'Early-to-Moderate Corrosion');
  assert.equal(getCorrosionStatus(3.5).level, 'warning');
  assert.equal(getCorrosionStatus(5.0).level, 'warning');
  assert.equal(getCorrosionStatus(5.0).label, 'Early-to-Moderate Corrosion');

  assert.equal(getCorrosionStatus(5.01).level, 'critical');
  assert.equal(getCorrosionStatus(5.01).label, 'Critical');
  assert.equal(getCorrosionStatus(6.4).label, 'Critical');
});

test('formatImageSrc handles raw base64, data URIs, local paths, URLs, and empty values', () => {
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

test('filterEnclosureLogs filters by motion, manual, probe_sweep, and scheduled triggers', () => {
  const sample = createSampleLogs();
  assert.equal(sample.length, 20);
  const nonMotion = sample.filter((e) => !e.motion);
  const manualId = nonMotion[0].id;
  const sweepId = nonMotion[1].id;
  const manualIds = new Set([manualId]);
  const probeSweepIds = new Set([sweepId]);

  const motionOnly = filterEnclosureLogs(sample, 'motion', manualIds, probeSweepIds);
  const manualOnly = filterEnclosureLogs(sample, 'manual', manualIds, probeSweepIds);
  const sweepOnly = filterEnclosureLogs(sample, 'probe_sweep', manualIds, probeSweepIds);
  const scheduledOnly = filterEnclosureLogs(sample, 'scheduled', manualIds, probeSweepIds);

  assert.equal(manualOnly.length, 1);
  assert.equal(manualOnly[0].id, manualId);
  assert.equal(getLogTrigger(manualOnly[0], manualIds, probeSweepIds), 'manual');

  assert.equal(sweepOnly.length, 1);
  assert.equal(sweepOnly[0].id, sweepId);
  assert.equal(getLogTrigger(sweepOnly[0], manualIds, probeSweepIds), 'probe_sweep');

  assert.ok(motionOnly.every((e) => e.motion));
  assert.ok(scheduledOnly.every((e) => !e.motion && e.id !== manualId && e.id !== sweepId));
  assert.equal(
    motionOnly.length + manualOnly.length + sweepOnly.length + scheduledOnly.length,
    sample.length
  );

  assert.match(buildTelemetryCsv(manualOnly, manualIds, probeSweepIds), /"Manual Capture"/);
  assert.match(buildTelemetryCsv(sweepOnly, manualIds, probeSweepIds), /"Probe Sweep"/);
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

test('parseDeviceControl normalizes missing or partial /device_control objects with supported ESP32 keys only', () => {
  assert.deepEqual(parseDeviceControl(null), {
    flash: false,
    capture_now: false,
    read_sensor_now: false,
  });
  assert.deepEqual(
    parseDeviceControl({ flash: true, capture_now: 1, calibrate_baseline: true }),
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

test('parseLiveStatus parses /live_status fields and enforces null resistance when probe is disconnected', () => {
  assert.equal(parseLiveStatus(null), null);

  const connected = parseLiveStatus({
    resistance_ohms: 1.052,
    baseline_ohms: 1.02,
    corrosion_drift_pct: 3.14,
    probe_connected: true,
    motion: true,
    device_online: true,
    timestamp: 1733184000,
    session_id: 'sess-1',
    sample_seq: 12,
    sampled_at: 1733184000500,
  });
  assert.deepEqual(connected, {
    resistance_ohms: 1.052,
    baseline_ohms: 1.02,
    corrosion_drift_pct: 3.14,
    probe_connected: true,
    motion: true,
    device_online: true,
    timestamp: 1733184000,
    session_id: 'sess-1',
    sample_seq: 12,
    sampled_at: 1733184000500,
    sample_age_ms: null,
  });

  const disconnected = parseLiveStatus({
    resistance_ohms: 0,
    baseline_ohms: 1.02,
    corrosion_drift_pct: -0.12,
    probe_connected: false,
    motion: false,
    device_online: true,
    timestamp: 1733184002,
  });
  assert.equal(disconnected?.probe_connected, false);
  assert.equal(disconnected?.resistance_ohms, null);
  assert.equal(disconnected?.corrosion_drift_pct, null);
  assert.equal(disconnected?.baseline_ohms, 1.02);

  const uncalibrated = parseLiveStatus({
    resistance_ohms: 3.363,
    baseline_ohms: null,
    probe_connected: true,
    timestamp: 1733184005,
  });
  assert.equal(uncalibrated?.baseline_ohms, null);
  assert.equal(uncalibrated?.corrosion_drift_pct, null);
});

test('isEsp32DeviceOnline detects offline or stale heartbeat devices accurately', () => {
  const nowSec = 1796241200;
  assert.equal(isEsp32DeviceOnline(null, nowSec), false);
  assert.equal(
    isEsp32DeviceOnline(
      {
        resistance_ohms: 3.36,
        baseline_ohms: 3.35,
        corrosion_drift_pct: 0.3,
        probe_connected: true,
        motion: false,
        device_online: true,
        timestamp: nowSec - 10,
        session_id: null,
        sample_seq: null,
        sampled_at: null,
      },
      nowSec
    ),
    true
  );
  assert.equal(
    isEsp32DeviceOnline(
      {
        resistance_ohms: 3.36,
        baseline_ohms: 3.35,
        corrosion_drift_pct: 0.3,
        probe_connected: true,
        motion: false,
        device_online: true,
        timestamp: nowSec - 60,
        session_id: null,
        sample_seq: null,
        sampled_at: null,
      },
      nowSec
    ),
    false
  );
  assert.equal(
    isEsp32DeviceOnline(
      {
        resistance_ohms: 3.36,
        baseline_ohms: 3.35,
        corrosion_drift_pct: 0.3,
        probe_connected: true,
        motion: false,
        device_online: false,
        timestamp: nowSec - 2,
        session_id: null,
        sample_seq: null,
        sampled_at: null,
      },
      nowSec
    ),
    false
  );
});

test('getValidHistoricalLogs excludes invalid 0-ohm entries from chart plotting', () => {
  const sample = createSampleLogs().slice(0, 3);
  sample[1] = { ...sample[1], resistance_ohms: 0, corrosion_drift_pct: 0 };
  const valid = getValidHistoricalLogs(sample);
  assert.equal(valid.length, 2);
  assert.ok(valid.every((entry) => entry.resistance_ohms > 0));
});

test('calculateCorrosionDriftPct clamps negative values and prevents division by zero or invalid inputs', () => {
  assert.equal(calculateCorrosionDriftPct(1.04, 1.05), 0);
  assert.equal(calculateCorrosionDriftPct(1.0, null, -0.12), 0);
  assert.equal(calculateCorrosionDriftPct(3.5, 0), 0);
  assert.equal(calculateCorrosionDriftPct(3.5, -1.0), 0);
  assert.equal(calculateCorrosionDriftPct(0, 3.5), 0);
  assert.equal(calculateCorrosionDriftPct(Number.NaN, 3.5), 0);
});

test('computeAverageResistance and isValidCalibrationReading validate and average 5 samples', () => {
  assert.equal(
    isValidCalibrationReading({
      resistance_ohms: 1.045,
      baseline_ohms: null,
      corrosion_drift_pct: null,
      probe_connected: true,
      motion: false,
      device_online: true,
      timestamp: 1733184000,
      session_id: null,
      sample_seq: null,
      sampled_at: null,
    }),
    true
  );
  assert.equal(
    isValidCalibrationReading({
      resistance_ohms: null,
      baseline_ohms: null,
      corrosion_drift_pct: null,
      probe_connected: false,
      motion: false,
      device_online: true,
      timestamp: 1733184000,
      session_id: null,
      sample_seq: null,
      sampled_at: null,
    }),
    false
  );
  assert.equal(
    isValidCalibrationReading({
      resistance_ohms: 0,
      baseline_ohms: null,
      corrosion_drift_pct: null,
      probe_connected: true,
      motion: false,
      device_online: true,
      timestamp: 1733184000,
      session_id: null,
      sample_seq: null,
      sampled_at: null,
    }),
    false
  );

  const avg = computeAverageResistance([1.044, 1.045, 1.046, 1.045, 1.047]);
  assert.equal(avg, 1.0454);
  assert.equal(computeAverageResistance([]), null);
});

test('tryCollectCalibrationSample collects 5 valid unique-timestamp readings and rejects invalid or duplicate snapshots', () => {
  const initialTs = 1790000000;
  let collector = createCalibrationCollector(initialTs);

  // Reject pre-calibration snapshot with same timestamp
  let step = tryCollectCalibrationSample(collector, {
    resistance_ohms: 3.48,
    baseline_ohms: null,
    corrosion_drift_pct: 0,
    probe_connected: true,
    motion: false,
    device_online: true,
    timestamp: initialTs,
    session_id: null,
    sample_seq: null,
    sampled_at: null,
  });
  assert.equal(step.outcome, 'ignored_duplicate');
  assert.equal(step.next.samples.length, 0);

  // Reject disconnected probe
  step = tryCollectCalibrationSample(step.next, {
    resistance_ohms: 3.48,
    baseline_ohms: null,
    corrosion_drift_pct: 0,
    probe_connected: false,
    motion: false,
    device_online: true,
    timestamp: initialTs + 3,
    session_id: null,
    sample_seq: null,
    sampled_at: null,
  });
  assert.equal(step.outcome, 'ignored_invalid');
  assert.equal(step.next.samples.length, 0);

  // Reject non-positive resistance or invalid timestamp
  step = tryCollectCalibrationSample(step.next, {
    resistance_ohms: 0,
    baseline_ohms: null,
    corrosion_drift_pct: 0,
    probe_connected: true,
    motion: false,
    device_online: true,
    timestamp: initialTs + 6,
    session_id: null,
    sample_seq: null,
    sampled_at: null,
  });
  assert.equal(step.outcome, 'ignored_invalid');

  // Collect 1st valid reading
  step = tryCollectCalibrationSample(step.next, {
    resistance_ohms: 3.48,
    baseline_ohms: null,
    corrosion_drift_pct: 0,
    probe_connected: true,
    motion: false,
    device_online: true,
    timestamp: initialTs + 3,
    session_id: null,
    sample_seq: null,
    sampled_at: null,
  });
  assert.equal(step.outcome, 'collected');
  assert.equal(step.next.samples.length, 1);

  // Duplicate timestamp snapshot must NOT be counted twice
  step = tryCollectCalibrationSample(step.next, {
    resistance_ohms: 3.49,
    baseline_ohms: null,
    corrosion_drift_pct: 0,
    probe_connected: true,
    motion: true,
    device_online: true,
    timestamp: initialTs + 3,
    session_id: null,
    sample_seq: null,
    sampled_at: null,
  });
  assert.equal(step.outcome, 'ignored_duplicate');
  assert.equal(step.next.samples.length, 1);

  // Collect readings 2..5 with distinct timestamps
  const nextReadings = [
    { ts: initialTs + 6, r: 3.49 },
    { ts: initialTs + 9, r: 3.5 },
    { ts: initialTs + 12, r: 3.47 },
    { ts: initialTs + 15, r: 3.51 },
  ];
  for (let i = 0; i < nextReadings.length; i++) {
    step = tryCollectCalibrationSample(step.next, {
      resistance_ohms: nextReadings[i].r,
      baseline_ohms: null,
      corrosion_drift_pct: 0,
      probe_connected: true,
      motion: false,
      device_online: true,
      timestamp: nextReadings[i].ts,
      session_id: null,
      sample_seq: null,
      sampled_at: null,
    });
    if (i < nextReadings.length - 1) {
      assert.equal(step.outcome, 'collected');
      assert.equal(step.averageOhms, null);
    } else {
      assert.equal(step.outcome, 'completed');
      assert.equal(step.next.samples.length, 5);
      assert.equal(typeof step.averageOhms, 'number');
      assert.equal(step.averageOhms, 3.49);
    }
  }
});

test('findManualCaptureMatch matches incoming capture even if radar motion is active and ignores baseline or probe_sweep entries', () => {
  const baseTs = 1796252000;
  const baselineIds = new Set(['old-1']);

  const logs = parseEnclosureSnapshot(
    {
      'old-1': {
        timestamp: baseTs - 30,
        motion: false,
        resistance_ohms: 3.6,
        corrosion_drift_pct: 0.2,
        image: '/9j/old',
      },
      'sweep-1': {
        timestamp: baseTs + 1,
        motion: false,
        trigger: 'probe_sweep',
        resistance_ohms: 3.61,
        corrosion_drift_pct: 0.3,
        image: '',
      },
      'motion-capture': {
        timestamp: baseTs + 2,
        motion: true,
        resistance_ohms: 3.612,
        corrosion_drift_pct: 0.35,
        image: '/9j/manualmotion',
      },
    },
    20
  );

  // When motion happened during manual capture, still match the new image entry
  const matchedMotion = findManualCaptureMatch(logs, baselineIds, baseTs);
  assert.equal(matchedMotion?.id, 'motion-capture');

  // When both a motion entry and a non-motion image entry arrive, prefer the non-motion image entry
  const withCleanCapture = [
    {
      id: 'clean-capture',
      timestamp: baseTs + 3,
      motion: false,
      trigger: 'scheduled' as const,
      resistance_ohms: 3.613,
      corrosion_drift_pct: 0.36,
      image: '/9j/cleancapture',
    },
    ...logs,
  ];
  const matchedClean = findManualCaptureMatch(withCleanCapture, baselineIds, baseTs);
  assert.equal(matchedClean?.id, 'clean-capture');
});

test('buildCommandLogPayload builds probe_sweep and manual fallback entries from live_status', () => {
  const sweepPayload = buildCommandLogPayload(
    'probe_sweep',
    {
      resistance_ohms: 3.636,
      baseline_ohms: null,
      corrosion_drift_pct: null,
      probe_connected: true,
      motion: false,
      device_online: true,
      timestamp: 1796252100,
      session_id: 'sess-1',
      sample_seq: 1,
      sampled_at: 1796252100000,
    },
    3.6,
    1796252095
  );
  assert.equal(sweepPayload.trigger, 'probe_sweep');
  assert.equal(sweepPayload.motion, false);
  assert.equal(sweepPayload.resistance_ohms, 3.636);
  assert.equal(sweepPayload.corrosion_drift_pct, 1);
  assert.equal(sweepPayload.timestamp, 1796252100);
  assert.equal(sweepPayload.image, '');

  const disconnectedPayload = buildCommandLogPayload(
    'manual',
    {
      resistance_ohms: null,
      baseline_ohms: 3.6,
      corrosion_drift_pct: null,
      probe_connected: false,
      motion: false,
      device_online: true,
      timestamp: 1796252105,
      session_id: 'sess-1',
      sample_seq: 2,
      sampled_at: 1796252105000,
    },
    3.6,
    1796252105
  );
  assert.equal(disconnectedPayload.trigger, 'manual');
  assert.equal(disconnectedPayload.resistance_ohms, 0);
  assert.equal(disconnectedPayload.corrosion_drift_pct, 0);
});

test('tryCollectCalibrationSample enforces current-session sample_seq, freshness, and clears partial samples on invalid probe reading', () => {
  const startServerMs = 1796260000000;
  const activeSession = 'boot-abc';
  let collector = createCalibrationCollector(0, activeSession, startServerMs);

  // Reject sample from old session
  let step = tryCollectCalibrationSample(
    collector,
    {
      resistance_ohms: 3.4,
      baseline_ohms: null,
      corrosion_drift_pct: 0,
      probe_connected: true,
      motion: false,
      device_online: true,
      timestamp: 1796260003,
      session_id: 'boot-old',
      sample_seq: 1,
      sampled_at: startServerMs + 3000,
    },
    5,
    { activeSessionId: activeSession, serverNowMs: startServerMs + 4000 }
  );
  assert.equal(step.outcome, 'ignored_stale_or_wrong_session');
  assert.equal(step.next.samples.length, 0);

  // Reject sample captured before calibration started (sampled_at <= startedAtServerMs)
  step = tryCollectCalibrationSample(
    step.next,
    {
      resistance_ohms: 3.4,
      baseline_ohms: null,
      corrosion_drift_pct: 0,
      probe_connected: true,
      motion: false,
      device_online: true,
      timestamp: 1796260000,
      session_id: activeSession,
      sample_seq: 5,
      sampled_at: startServerMs,
    },
    5,
    { activeSessionId: activeSession, serverNowMs: startServerMs + 4000 }
  );
  assert.equal(step.outcome, 'ignored_stale_or_wrong_session');

  // Collect sample seq 6 and 7
  step = tryCollectCalibrationSample(
    step.next,
    {
      resistance_ohms: 3.4,
      baseline_ohms: null,
      corrosion_drift_pct: 0,
      probe_connected: true,
      motion: false,
      device_online: true,
      timestamp: 1796260003,
      session_id: activeSession,
      sample_seq: 6,
      sampled_at: startServerMs + 3000,
    },
    5,
    { activeSessionId: activeSession, serverNowMs: startServerMs + 4000 }
  );
  assert.equal(step.outcome, 'collected');
  assert.equal(step.next.samples.length, 1);

  // Duplicate sample_seq rejected
  step = tryCollectCalibrationSample(
    step.next,
    {
      resistance_ohms: 3.41,
      baseline_ohms: null,
      corrosion_drift_pct: 0,
      probe_connected: true,
      motion: false,
      device_online: true,
      timestamp: 1796260003,
      session_id: activeSession,
      sample_seq: 6,
      sampled_at: startServerMs + 3000,
    },
    5,
    { activeSessionId: activeSession, serverNowMs: startServerMs + 4000 }
  );
  assert.equal(step.outcome, 'ignored_duplicate');
  assert.equal(step.next.samples.length, 1);

  // Collect 2nd valid sample
  step = tryCollectCalibrationSample(
    step.next,
    {
      resistance_ohms: 3.42,
      baseline_ohms: null,
      corrosion_drift_pct: 0,
      probe_connected: true,
      motion: false,
      device_online: true,
      timestamp: 1796260006,
      session_id: activeSession,
      sample_seq: 7,
      sampled_at: startServerMs + 6000,
    },
    5,
    { activeSessionId: activeSession, serverNowMs: startServerMs + 7000 }
  );
  assert.equal(step.next.samples.length, 2);

  // Probe disconnects mid-calibration (seq 8) -> MUST clear partial samples!
  step = tryCollectCalibrationSample(
    step.next,
    {
      resistance_ohms: null,
      baseline_ohms: null,
      corrosion_drift_pct: null,
      probe_connected: false,
      motion: false,
      device_online: true,
      timestamp: 1796260009,
      session_id: activeSession,
      sample_seq: 8,
      sampled_at: startServerMs + 9000,
    },
    5,
    { activeSessionId: activeSession, serverNowMs: startServerMs + 10000 }
  );
  assert.equal(step.outcome, 'ignored_invalid');
  assert.equal(step.next.samples.length, 0);
  assert.equal(step.next.lastSampleSeq, 8);

  // Fresh seq 9..13 complete calibration cleanly
  const vals = [3.5, 3.52, 3.48, 3.51, 3.49];
  for (let i = 0; i < vals.length; i++) {
    const tMs = startServerMs + (i + 4) * 3000;
    step = tryCollectCalibrationSample(
      step.next,
      {
        resistance_ohms: vals[i],
        baseline_ohms: null,
        corrosion_drift_pct: 0,
        probe_connected: true,
        motion: false,
        device_online: true,
        timestamp: Math.floor(tMs / 1000),
        session_id: activeSession,
        sample_seq: 9 + i,
        sampled_at: tMs,
      },
      5,
      { activeSessionId: activeSession, serverNowMs: tMs + 500 }
    );
  }
  assert.equal(step.outcome, 'completed');
  assert.equal(step.next.samples.length, 5);
  assert.equal(step.averageOhms, 3.5);
});

test('optimized-1.1 telemetry: sample_age_ms freshness, unchanged resistance seq collection, probe_connected: false log entries, and Manual capture_id matching', () => {
  const nowMs = 1796270000000;
  // Stale sample_age_ms rejected
  assert.equal(
    isLiveStatusFresh(
      {
        resistance_ohms: 3.5,
        baseline_ohms: null,
        corrosion_drift_pct: null,
        probe_connected: true,
        motion: false,
        device_online: true,
        timestamp: Math.floor(nowMs / 1000),
        session_id: 's-1',
        sample_seq: 2,
        sampled_at: nowMs - 1000,
        sample_age_ms: 25000,
      },
      's-1',
      nowMs
    ),
    false
  );

  // Five distinct sample_seq with identical resistance value still collect cleanly
  let collector = createCalibrationCollector(0, 's-1', nowMs - 1000);
  for (let seq = 1; seq <= 5; seq++) {
    const res = tryCollectCalibrationSample(
      collector,
      {
        resistance_ohms: 3.5,
        baseline_ohms: null,
        corrosion_drift_pct: null,
        probe_connected: true,
        motion: false,
        device_online: true,
        timestamp: Math.floor(nowMs / 1000) + seq,
        session_id: 's-1',
        sample_seq: seq,
        sampled_at: nowMs + seq * 1000,
        sample_age_ms: 200,
      },
      5,
      { activeSessionId: 's-1', serverNowMs: nowMs + seq * 1000 + 200 }
    );
    collector = res.next;
    if (seq === 5) {
      assert.equal(res.outcome, 'completed');
      assert.equal(res.averageOhms, 3.5);
    }
  }

  // probe_connected === false in /enclosure_logs yields unavailable probe & excludes from chart history
  const parsedLogs = parseEnclosureSnapshot({
    'log-bad': {
      timestamp: Math.floor(nowMs / 1000) + 10,
      probe_connected: false,
      resistance_ohms: 3.5,
      corrosion_drift_pct: 1.0,
      capture_source: 'Manual',
      capture_id: 'cap-m1',
      session_id: 's-1',
      image: '/9j/manualimg',
    },
  });
  assert.equal(parsedLogs.length, 1);
  assert.equal(isLogProbeValid(parsedLogs[0]), false);
  assert.equal(getValidHistoricalLogs(parsedLogs).length, 0);
  assert.equal(parsedLogs[0].trigger, 'manual');

  const matched = findManualCaptureMatch(parsedLogs, new Set(), Math.floor(nowMs / 1000), {
    activeSessionId: 's-1',
    expectedCaptureId: 'cap-m1',
  });
  assert.equal(matched?.id, 'log-bad');
});

test('parseEnclosureSnapshot extracts width, height, jpeg_bytes, camera_settings, and camera_settings_applied cleanly and preserves legacy logs', () => {
  const ts = 1796280000;
  const parsed = parseEnclosureSnapshot({
    'legacy-entry': {
      timestamp: ts,
      motion: false,
      resistance_ohms: 3.5,
      corrosion_drift_pct: 0.2,
      image: '/9j/legacy',
    },
    'tuning-entry': {
      timestamp: ts + 30,
      motion: false,
      capture_source: 'Manual',
      capture_id: 'cap-t1',
      session_id: 'sess-t1',
      resistance_ohms: 3.51,
      corrosion_drift_pct: 0.3,
      width: 1600,
      height: 1200,
      jpeg_bytes: 51200,
      camera_settings_applied: true,
      camera_settings: {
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
      },
      image: '/9j/tuning',
    },
  });

  assert.equal(parsed.length, 2);
  const tuning = parsed[0];
  const legacy = parsed[1];
  assert.equal(tuning.width, 1600);
  assert.equal(tuning.height, 1200);
  assert.equal(tuning.jpeg_bytes, 51200);
  assert.equal(tuning.camera_settings_applied, true);
  assert.equal(tuning.camera_settings?.gain_ceiling, 32);

  assert.equal(legacy.camera_settings, undefined);
  assert.equal(legacy.camera_settings_applied, undefined);
});





