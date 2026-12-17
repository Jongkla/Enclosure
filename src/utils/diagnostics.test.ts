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
    camera_local: 'pass',
    camera_upload: 'pass',
    ina219: 'pass',
    probe: 'pass',
    radar: 'pass',
    ina_samples: 5,
    probe_samples: 5,
    attempts: 5,
    radar_out: false,
    radar_rising_edges: 2,
    clock_synced: true,
    controls_ready: true,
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

test('Fresh load without /device_health or heartbeat keeps controls locked and shows Waiting for Device / Device Offline', () => {
  const caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: null,
    liveStatus: null,
    cameraDecodeStatus: 'idle',
    serverNowMs: 1796260000000,
  });
  assert.equal(caps.status, 'waiting');
  assert.equal(caps.connectivityStatus, 'offline');
  assert.equal(caps.healthStatus, 'waiting');
  assert.equal(caps.heartbeatFresh, false);
  assert.equal(caps.diagnosticsComplete, false);
  assert.equal(caps.canFlash, false);
  assert.equal(caps.canManualCapture, false);
  assert.equal(caps.canProbeSweep, false);
  assert.equal(caps.canCalibrate, false);
  assert.equal(caps.isHistoricalStale, true);

  // Missing heartbeat_at (0) -> Device Offline while keeping last health visible
  const noHeartbeat = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({ heartbeat_at: 0 }),
    liveStatus: null,
    cameraDecodeStatus: 'verified',
    serverNowMs: 1796260000000,
  });
  assert.equal(noHeartbeat.connectivityStatus, 'offline');
  assert.equal(noHeartbeat.status, 'offline');
  assert.equal(noHeartbeat.canFlash, false);
  assert.equal(noHeartbeat.canManualCapture, false);
  assert.equal(noHeartbeat.canProbeSweep, false);
  assert.equal(noHeartbeat.canCalibrate, false);
});

test('Active check (<30s), elapsed >= 30s waiting verification, and >30s overtime keep controls locked', () => {
  const nowMs = 1796260000000;

  // Checking at 12s -> Device Online + Checking
  const checkingHealth = makeHealth({
    state: 'checking',
    elapsed_ms: 12000,
    heartbeat_at: nowMs - 1000,
    camera: 'pending',
    camera_local: 'pending',
    camera_upload: 'pending',
    ina219: 'pending',
    probe: 'pending',
    radar: 'pending',
    controls_ready: false,
  });
  const checkingCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: checkingHealth,
    liveStatus: makeLive(),
    cameraDecodeStatus: 'pending',
    serverNowMs: nowMs,
  });
  assert.equal(checkingCaps.connectivityStatus, 'online');
  assert.equal(checkingCaps.healthStatus, 'checking');
  assert.equal(checkingCaps.status, 'checking');
  assert.equal(checkingCaps.diagnosticsComplete, false);
  assert.equal(checkingCaps.canFlash, false);

  // Elapsed >= 30000 while state is still "checking" -> Checking / locked, never fake pass
  const at30Checking = makeHealth({
    state: 'checking',
    elapsed_ms: 30000,
    heartbeat_at: nowMs - 500,
    controls_ready: false,
  });
  const at30Caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: at30Checking,
    liveStatus: makeLive(),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(at30Caps.status, 'checking');
  assert.equal(at30Caps.diagnosticsComplete, false);
  assert.equal(at30Caps.canFlash, false);

  // Firmware ready at 30s, upload passed, JPEG decode not yet verified -> Waiting for verification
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

  // Checking > 30s overtime
  const overtimeProgress = computeDiagnosticProgress(
    makeHealth({ state: 'checking', elapsed_ms: 35000, heartbeat_at: nowMs }),
    nowMs,
    true
  );
  assert.equal(overtimeProgress.overtime, true);
  assert.equal(overtimeProgress.percent, 100);
});

test('Scenario 1: Unplugged INA219 + failed/unverified camera & radar triggers System Fault while keeping Device Online and Flash LED available once controls_ready is true', () => {
  const nowMs = 1796260000000;
  const faultHealth = makeHealth({
    state: 'degraded',
    camera: 'fail',
    camera_local: 'fail',
    camera_upload: 'fail',
    ina219: 'fail',
    probe: 'fail',
    radar: 'unverified',
    ina_samples: 0,
    probe_samples: 0,
    radar_rising_edges: 0,
    controls_ready: true,
    heartbeat_at: nowMs - 2000,
    message: 'All local sensor checks failed or unverified',
  });

  const faultCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: faultHealth,
    liveStatus: makeLive({ probe_connected: false, resistance_ohms: null }),
    cameraDecodeStatus: 'failed',
    serverNowMs: nowMs,
  });

  // Connectivity stays online even in System Fault!
  assert.equal(faultCaps.connectivityStatus, 'online');
  assert.equal(faultCaps.connectivityLabel, 'Device Online');
  assert.equal(faultCaps.healthStatus, 'fault');
  assert.equal(faultCaps.healthLabel, 'System Fault');
  assert.equal(faultCaps.isSystemFault, true);
  assert.equal(faultCaps.diagnosticsComplete, true);
  assert.equal(faultCaps.isHistoricalStale, false);

  // Independent Flash LED remains controllable; failed sensors stay locked
  assert.equal(faultCaps.canFlash, true);
  assert.equal(faultCaps.canManualCapture, false);
  assert.equal(faultCaps.canProbeSweep, false);
  assert.equal(faultCaps.canCalibrate, false);
  assert.ok(
    faultCaps.warnings.some((w) => w.includes('unverified radar is not proof that it is defective'))
  );
});

test('Scenario 2: Camera captures locally (camera_local: pass) but Firebase upload fails/unverified shows distinct message without blaming camera hardware', () => {
  const nowMs = 1796260000000;
  const uploadFailHealth = makeHealth({
    state: 'degraded',
    camera: 'fail',
    camera_local: 'pass',
    camera_upload: 'unverified',
    ina219: 'pass',
    probe: 'pass',
    radar: 'pass',
    controls_ready: true,
    heartbeat_at: nowMs - 1000,
  });

  const caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: uploadFailHealth,
    liveStatus: makeLive({ sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'failed',
    serverNowMs: nowMs,
  });

  assert.equal(caps.connectivityStatus, 'online');
  assert.equal(caps.healthStatus, 'degraded');
  assert.equal(caps.isSystemFault, false);
  assert.equal(caps.diagnosticsComplete, true);
  assert.equal(caps.canFlash, true);
  assert.equal(caps.canManualCapture, false);
  assert.equal(caps.canProbeSweep, true);
  assert.equal(caps.canCalibrate, true);
  assert.ok(
    caps.warnings.some((w) =>
      w.includes('Camera capture passed — Firebase image upload failed/not verified')
    )
  );
  assert.match(caps.captureDisableReason ?? '', /Camera capture passed/i);
});

test('Scenario 3: Stale (>60s) heartbeat or browser Firebase disconnect preserves last health state while disabling controls', () => {
  const nowMs = 1796260000000;
  const faultHealth = makeHealth({
    state: 'degraded',
    camera: 'fail',
    camera_local: 'fail',
    camera_upload: 'fail',
    ina219: 'fail',
    probe: 'fail',
    radar: 'unverified',
    controls_ready: true,
    heartbeat_at: nowMs - 65000,
  });

  const stale = evaluateHeartbeatFreshness(faultHealth, nowMs);
  assert.equal(stale.isFresh, false);
  assert.equal(stale.isStale, true);

  const staleCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: faultHealth,
    liveStatus: makeLive(),
    cameraDecodeStatus: 'failed',
    serverNowMs: nowMs,
  });
  assert.equal(staleCaps.connectivityStatus, 'offline');
  assert.equal(staleCaps.connectivityLabel, 'Device Offline');
  // Last known hardware health (System Fault) remains visible even when offline!
  assert.equal(staleCaps.healthStatus, 'fault');
  assert.equal(staleCaps.canFlash, false);
  assert.equal(staleCaps.canManualCapture, false);
  assert.equal(staleCaps.canProbeSweep, false);
  assert.equal(staleCaps.canCalibrate, false);
  assert.equal(staleCaps.isHistoricalStale, true);

  // Browser /.info/connected === false -> Status Unknown, not proof of hardware failure
  const disconnectedCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: false,
    health: makeHealth({ heartbeat_at: nowMs }),
    liveStatus: makeLive(),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(disconnectedCaps.connectivityStatus, 'unknown');
  assert.equal(disconnectedCaps.connectivityLabel, 'Status Unknown');
  assert.equal(disconnectedCaps.healthStatus, 'ready');
  assert.match(disconnectedCaps.lockReason ?? '', /current device status unknown/i);
  assert.equal(disconnectedCaps.canFlash, false);
});

test('Scenario 5: Stale or failed control reset (controls_ready: false) keeps controls disabled while health reports update', () => {
  const nowMs = 1796260000000;
  const resetPendingCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      state: 'ready',
      controls_ready: false,
      heartbeat_at: nowMs - 1000,
    }),
    liveStatus: makeLive({ sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });

  assert.equal(resetPendingCaps.connectivityStatus, 'online');
  assert.equal(resetPendingCaps.healthStatus, 'ready');
  assert.equal(resetPendingCaps.diagnosticsComplete, true);
  assert.equal(resetPendingCaps.controlsReady, false);
  assert.equal(resetPendingCaps.canFlash, false);
  assert.equal(resetPendingCaps.canManualCapture, false);
  assert.equal(resetPendingCaps.canProbeSweep, false);
  assert.equal(resetPendingCaps.canCalibrate, false);
  assert.match(resetPendingCaps.lockReason ?? '', /controls_ready: false/i);
});

test('Scenario 6: All checks pass with controls_ready true resumes full monitoring and unlocks all healthy controls', () => {
  const nowMs = 1796260000000;
  const readyCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      state: 'ready',
      controls_ready: true,
      heartbeat_at: nowMs - 1000,
    }),
    liveStatus: makeLive({ sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });

  assert.equal(readyCaps.connectivityStatus, 'online');
  assert.equal(readyCaps.healthStatus, 'ready');
  assert.equal(readyCaps.status, 'ready');
  assert.equal(readyCaps.diagnosticsComplete, true);
  assert.equal(readyCaps.controlsReady, true);
  assert.equal(readyCaps.canFlash, true);
  assert.equal(readyCaps.canManualCapture, true);
  assert.equal(readyCaps.canProbeSweep, true);
  assert.equal(readyCaps.canCalibrate, true);
  assert.equal(readyCaps.isHistoricalStale, false);
  assert.equal(readyCaps.warnings.length, 0);
});

test('Diagnostic capture matching, raw Base64 JPEG formatting, and INA219 vs probe isolation', () => {
  const nowMs = 1796260000000;
  const health = makeHealth({ session_id: 'sess-200', started_at: nowMs - 30000, heartbeat_at: nowMs });

  assert.equal(
    isDiagnosticCaptureMatchingSession(
      makeCapture({ session_id: 'sess-200', captured_at: nowMs - 10000 }),
      health
    ),
    true
  );
  assert.equal(
    isDiagnosticCaptureMatchingSession(
      makeCapture({ session_id: 'sess-199', captured_at: nowMs - 10000 }),
      health
    ),
    false
  );
  assert.equal(
    isDiagnosticCaptureMatchingSession(
      makeCapture({ session_id: 'sess-200', captured_at: nowMs - 35000 }),
      health
    ),
    false
  );
  assert.equal(
    buildDiagnosticImageDataUrl('/9j/4AAQ\nSkZJRg=='),
    'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
  );
  assert.equal(buildDiagnosticImageDataUrl('data:image/jpeg;base64,ABC'), null);

  // INA219 passed, startup probe failed, then fresh live_status recovers -> calibration enabled
  const probeRecoveredCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      state: 'degraded',
      ina219: 'pass',
      probe: 'fail',
      probe_samples: 0,
      controls_ready: true,
      heartbeat_at: nowMs,
    }),
    liveStatus: makeLive({ probe_connected: true, resistance_ohms: 3.45, sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(probeRecoveredCaps.healthStatus, 'degraded');
  assert.equal(probeRecoveredCaps.probeStartupFailed, true);
  assert.equal(probeRecoveredCaps.canProbeSweep, true);
  assert.equal(probeRecoveredCaps.canCalibrate, true);

  // Radar unverified alone -> Degraded, healthy controls remain enabled
  const radarUnverifiedCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      state: 'degraded',
      radar: 'unverified',
      radar_rising_edges: 0,
      controls_ready: true,
      heartbeat_at: nowMs,
    }),
    liveStatus: makeLive({ sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(radarUnverifiedCaps.healthStatus, 'degraded');
  assert.equal(radarUnverifiedCaps.radarUnverified, true);
  assert.equal(radarUnverifiedCaps.canFlash, true);
  assert.equal(radarUnverifiedCaps.canManualCapture, true);
  assert.equal(radarUnverifiedCaps.canProbeSweep, true);
  assert.equal(radarUnverifiedCaps.canCalibrate, true);
});

test('parseDeviceHealth parses camera_local, camera_upload, controls_ready and legacy fallbacks safely', () => {
  assert.equal(parseDeviceHealth(null), null);
  assert.equal(parseDeviceHealth({ state: 'ready' }), null);
  const parsed = parseDeviceHealth({
    session_id: '  boot-42  ',
    state: 'degraded',
    duration_ms: 30000,
    elapsed_ms: 30000,
    started_at: 1796260000000,
    heartbeat_at: 1796260030000,
    camera: 'fail',
    camera_local: 'pass',
    camera_upload: 'unverified',
    ina219: 'pass',
    probe: 'pass',
    radar: 'unverified',
    ina_samples: 8,
    probe_samples: 5,
    attempts: 5,
    radar_out: 1,
    radar_rising_edges: 0,
    clock_synced: true,
    controls_ready: false,
    message: 'Camera capture passed locally; upload unverified',
  });
  assert.equal(parsed?.session_id, 'boot-42');
  assert.equal(parsed?.camera_local, 'pass');
  assert.equal(parsed?.camera_upload, 'unverified');
  assert.equal(parsed?.controls_ready, false);
  assert.equal(parsed?.ina_samples, 5);
  assert.equal(parsed?.radar_out, true);

  assert.equal(parseDiagnosticCapture(null), null);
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
