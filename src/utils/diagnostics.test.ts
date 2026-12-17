import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDiagnosticImageDataUrl,
  computeDiagnosticProgress,
  evaluateHardwareCapabilities,
  evaluateHeartbeatFreshness,
  isDiagnosticCaptureMatchingSession,
  parseDeviceHealth,
  parseDiagnosticCapture,
  type DeviceHealthData,
  type DiagnosticCaptureData,
} from './diagnostics';
import type { LiveStatusData } from './telemetry';

function makeHealth(overrides: Partial<DeviceHealthData> = {}): DeviceHealthData {
  const baseMs = 1796260000000;
  return {
    session_id: 'sess-100',
    state: 'ready',
    duration_ms: 30000,
    elapsed_ms: 30000,
    started_at: baseMs - 30000,
    heartbeat_at: baseMs,
    camera: 'pass',
    ina219: 'pass',
    probe: 'pass',
    radar: 'pass',
    ina_samples: 5,
    probe_samples: 5,
    attempts: 5,
    radar_out: false,
    radar_rising_edges: 2,
    clock_synced: true,
    message: 'All diagnostics passed',
    ...overrides,
  };
}

function makeCapture(overrides: Partial<DiagnosticCaptureData> = {}): DiagnosticCaptureData {
  return {
    session_id: 'sess-100',
    captured_at: 1796259985000,
    width: 640,
    height: 480,
    jpeg_bytes: 18432,
    image: '/9j/4AAQSkZJRgABAQAAAQABAAD',
    ...overrides,
  };
}

function makeLive(overrides: Partial<LiveStatusData> = {}): LiveStatusData {
  return {
    resistance_ohms: 3.4812,
    baseline_ohms: null,
    corrosion_drift_pct: 0,
    probe_connected: true,
    motion: false,
    device_online: true,
    timestamp: 1796260000,
    session_id: 'sess-100',
    sample_seq: 10,
    sampled_at: 1796259999000,
    ...overrides,
  };
}

test('Scenario 1: Fresh load without /device_health or heartbeat keeps controls locked and shows Waiting for Device', () => {
  const caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: null,
    liveStatus: null,
    cameraDecodeStatus: 'idle',
    serverNowMs: 1796260000000,
  });
  assert.equal(caps.status, 'waiting');
  assert.equal(caps.heartbeatFresh, false);
  assert.equal(caps.diagnosticsComplete, false);
  assert.equal(caps.canFlash, false);
  assert.equal(caps.canManualCapture, false);
  assert.equal(caps.canProbeSweep, false);
  assert.equal(caps.canCalibrate, false);
  assert.equal(caps.isHistoricalStale, true);

  // Missing heartbeat_at (0) -> offline / waiting for fresh heartbeat
  const noHeartbeat = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({ heartbeat_at: 0 }),
    liveStatus: null,
    cameraDecodeStatus: 'verified',
    serverNowMs: 1796260000000,
  });
  assert.equal(noHeartbeat.status, 'offline');
  assert.equal(noHeartbeat.canFlash, false);
  assert.equal(noHeartbeat.canManualCapture, false);
  assert.equal(noHeartbeat.canProbeSweep, false);
  assert.equal(noHeartbeat.canCalibrate, false);
});

test('Scenario 2 & 3 & 4: Active check (<30s), elapsed >= 30s waiting verification, and >30s overtime keep controls locked', () => {
  const nowMs = 1796260000000;

  // Scenario 2: checking at 12s
  const checkingHealth = makeHealth({
    state: 'checking',
    elapsed_ms: 12000,
    heartbeat_at: nowMs - 1000,
    camera: 'pending',
    ina219: 'pending',
    probe: 'pending',
    radar: 'pending',
  });
  const checkingCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: checkingHealth,
    liveStatus: makeLive(),
    cameraDecodeStatus: 'pending',
    serverNowMs: nowMs,
  });
  assert.equal(checkingCaps.status, 'checking');
  assert.equal(checkingCaps.diagnosticsComplete, false);
  assert.equal(checkingCaps.canFlash, false);
  assert.equal(checkingCaps.canManualCapture, false);
  assert.equal(checkingCaps.canProbeSweep, false);
  assert.equal(checkingCaps.canCalibrate, false);

  // Scenario 3: elapsed >= 30000 while state is still "checking" -> Waiting for verification, never fake pass
  const at30Checking = makeHealth({
    state: 'checking',
    elapsed_ms: 30000,
    heartbeat_at: nowMs - 500,
  });
  const at30Caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: at30Checking,
    liveStatus: makeLive(),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(at30Caps.status, 'waiting_verification');
  assert.equal(at30Caps.diagnosticsComplete, false);
  assert.equal(at30Caps.canFlash, false);

  // Scenario 3b: firmware ready at 30s, but JPEG decode not yet verified -> Waiting for verification
  const waitingDecodeCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({ state: 'ready', elapsed_ms: 30000, heartbeat_at: nowMs }),
    liveStatus: makeLive(),
    cameraDecodeStatus: 'decoding',
    serverNowMs: nowMs,
  });
  assert.equal(waitingDecodeCaps.status, 'waiting_verification');
  assert.equal(waitingDecodeCaps.diagnosticsComplete, false);
  assert.equal(waitingDecodeCaps.canManualCapture, false);

  // Scenario 4: checking > 30s overtime
  const overtimeProgress = computeDiagnosticProgress(
    makeHealth({ state: 'checking', elapsed_ms: 35000, heartbeat_at: nowMs }),
    nowMs,
    true
  );
  assert.equal(overtimeProgress.overtime, true);
  assert.equal(overtimeProgress.percent, 100);
});

test('Scenario 5: Stale (>60s) or invalid future (>15s) heartbeat marks Device Offline and locks controls', () => {
  const nowMs = 1796260000000;

  const stale = evaluateHeartbeatFreshness(makeHealth({ heartbeat_at: nowMs - 65000 }), nowMs);
  assert.equal(stale.isFresh, false);
  assert.equal(stale.isStale, true);

  const staleCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({ heartbeat_at: nowMs - 65000 }),
    liveStatus: makeLive(),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(staleCaps.status, 'offline');
  assert.equal(staleCaps.canFlash, false);
  assert.equal(staleCaps.canManualCapture, false);
  assert.equal(staleCaps.canProbeSweep, false);
  assert.equal(staleCaps.canCalibrate, false);
  assert.equal(staleCaps.isHistoricalStale, true);

  const futureSkew = evaluateHeartbeatFreshness(makeHealth({ heartbeat_at: nowMs + 25000 }), nowMs);
  assert.equal(futureSkew.isFresh, false);
  assert.equal(futureSkew.isFutureInvalid, true);
});

test('Scenario 6: Browser /.info/connected === false shows Firebase Disconnected without claiming ESP32 offline', () => {
  const nowMs = 1796260000000;
  const caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: false,
    health: makeHealth({ heartbeat_at: nowMs }),
    liveStatus: makeLive(),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(caps.status, 'firebase_disconnected');
  assert.equal(caps.statusLabel, 'Firebase Disconnected');
  assert.match(caps.lockReason ?? '', /Firebase disconnected; device status unknown/i);
  assert.equal(caps.canFlash, false);
  assert.equal(caps.canManualCapture, false);
  assert.equal(caps.canProbeSweep, false);
  assert.equal(caps.canCalibrate, false);
});

test('Scenario 7: Diagnostic capture matching, raw Base64 JPEG formatting, and decode failure isolation', () => {
  const nowMs = 1796260000000;
  const health = makeHealth({ session_id: 'sess-200', started_at: nowMs - 30000, heartbeat_at: nowMs });

  // Matching current session capture
  assert.equal(
    isDiagnosticCaptureMatchingSession(
      makeCapture({ session_id: 'sess-200', captured_at: nowMs - 10000 }),
      health
    ),
    true
  );

  // Stale session capture rejected
  assert.equal(
    isDiagnosticCaptureMatchingSession(
      makeCapture({ session_id: 'sess-199', captured_at: nowMs - 10000 }),
      health
    ),
    false
  );

  // Capture timestamp earlier than session started_at rejected
  assert.equal(
    isDiagnosticCaptureMatchingSession(
      makeCapture({ session_id: 'sess-200', captured_at: nowMs - 35000 }),
      health
    ),
    false
  );

  // Raw base64 formatting rejects prefixes and accepts clean base64
  assert.equal(
    buildDiagnosticImageDataUrl('/9j/4AAQ\nSkZJRg=='),
    'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
  );
  assert.equal(buildDiagnosticImageDataUrl('data:image/jpeg;base64,ABC'), null);
  assert.equal(buildDiagnosticImageDataUrl('https://example.com/test.jpg'), null);

  // Failed camera decode -> degraded, manual capture disabled, Flash/Probe Sweep remain enabled
  const failedDecodeCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health,
    liveStatus: makeLive({ session_id: 'sess-200' }),
    cameraDecodeStatus: 'failed',
    serverNowMs: nowMs,
  });
  assert.equal(failedDecodeCaps.status, 'degraded');
  assert.equal(failedDecodeCaps.diagnosticsComplete, true);
  assert.equal(failedDecodeCaps.canManualCapture, false);
  assert.equal(failedDecodeCaps.canFlash, true);
  assert.equal(failedDecodeCaps.canProbeSweep, true);
  assert.equal(failedDecodeCaps.canCalibrate, true);
});

test('Scenario 8: INA219 vs copper probe failure isolation', () => {
  const nowMs = 1796260000000;

  // Case A: INA219 failed -> Probe Sweep and Calibration locked, Flash & Manual Capture enabled
  const inaFailCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      state: 'degraded',
      ina219: 'fail',
      probe: 'fail',
      ina_samples: 0,
      probe_samples: 0,
      heartbeat_at: nowMs,
    }),
    liveStatus: makeLive(),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(inaFailCaps.status, 'degraded');
  assert.equal(inaFailCaps.canFlash, true);
  assert.equal(inaFailCaps.canManualCapture, true);
  assert.equal(inaFailCaps.canProbeSweep, false);
  assert.equal(inaFailCaps.canCalibrate, false);

  // Case B: INA219 passed, startup probe failed, live probe still disconnected -> calibration locked
  const probeFailNoLive = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      state: 'degraded',
      ina219: 'pass',
      probe: 'fail',
      probe_samples: 0,
      heartbeat_at: nowMs,
    }),
    liveStatus: makeLive({ probe_connected: false, resistance_ohms: null }),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(probeFailNoLive.probeStartupFailed, true);
  assert.equal(probeFailNoLive.canProbeSweep, true);
  assert.equal(probeFailNoLive.canCalibrate, false);

  // Case C: INA219 passed, startup probe failed, then fresh current-session liveStatus recovers -> calibration enabled
  const probeRecoveredCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      state: 'degraded',
      ina219: 'pass',
      probe: 'fail',
      probe_samples: 0,
      heartbeat_at: nowMs,
    }),
    liveStatus: makeLive({ probe_connected: true, resistance_ohms: 3.45, sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(probeRecoveredCaps.probeStartupFailed, true);
  assert.equal(probeRecoveredCaps.canProbeSweep, true);
  assert.equal(probeRecoveredCaps.canCalibrate, true);
});

test('Scenario 9: Radar unverified marks System Degraded without disabling healthy features', () => {
  const nowMs = 1796260000000;
  const caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      state: 'degraded',
      radar: 'unverified',
      radar_rising_edges: 0,
      heartbeat_at: nowMs,
    }),
    liveStatus: makeLive({ sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(caps.status, 'degraded');
  assert.equal(caps.radarUnverified, true);
  assert.equal(caps.canFlash, true);
  assert.equal(caps.canManualCapture, true);
  assert.equal(caps.canProbeSweep, true);
  assert.equal(caps.canCalibrate, true);
  assert.ok(caps.warnings.some((w) => w.includes('RCWL-0516 Radar unverified')));
});

test('parseDeviceHealth and parseDiagnosticCapture validate payloads safely', () => {
  assert.equal(parseDeviceHealth(null), null);
  assert.equal(parseDeviceHealth({ state: 'ready' }), null);
  const parsed = parseDeviceHealth({
    session_id: '  boot-42  ',
    state: 'ready',
    duration_ms: 30000,
    elapsed_ms: 30000,
    started_at: 1796260000000,
    heartbeat_at: 1796260030000,
    camera: 'pass',
    ina219: 'pass',
    probe: 'pass',
    radar: 'unverified',
    ina_samples: 8,
    probe_samples: 5,
    attempts: 5,
    radar_out: 1,
    radar_rising_edges: 0,
    clock_synced: true,
    message: 'Completed with unverified radar',
  });
  assert.equal(parsed?.session_id, 'boot-42');
  assert.equal(parsed?.ina_samples, 5);
  assert.equal(parsed?.radar_out, true);

  assert.equal(parseDiagnosticCapture(null), null);
  assert.equal(parseDiagnosticCapture({ width: 640 }), null);
  const cap = parseDiagnosticCapture({
    session_id: 'boot-42',
    captured_at: 1796260010000,
    width: 640,
    height: 480,
    jpeg_bytes: 14500,
    image: '/9j/abc',
  });
  assert.equal(cap?.jpeg_bytes, 14500);
});
