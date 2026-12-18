import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDiagnosticImageDataUrl,
  computeDiagnosticProgress,
  createDefaultHandshakeState,
  evaluateHardwareCapabilities,
  evaluateHeartbeatFreshness,
  EXPECTED_FIRMWARE_VERSION,
  isDiagnosticCaptureMatchingSession,
  parseDeviceHealth,
  parseDiagnosticCapture,
  type BrowserHandshakeState,
  type DeviceHealthData,
  type DiagnosticCaptureData,
} from './diagnostics';
import type { LiveStatusData } from './telemetry';

function makeHealth(overrides: Partial<DeviceHealthData> = {}): DeviceHealthData {
  const baseMs = 1796260000000;
  return {
    firmware_version: EXPECTED_FIRMWARE_VERSION,
    boot_id: 'boot-100',
    isOptimizedFirmware: true,
    supportsCameraTuning: false,
    camera_config: null,
    session_id: 'sess-100',
    state: 'ready',
    duration_ms: 30000,
    elapsed_ms: 30000,
    started_at: baseMs - 30000,
    heartbeat_at: baseMs,
    camera: 'pass',
    camera_local: 'pass',
    camera_upload: 'pass',
    camera_received: true,
    camera_capture_id: 'cap-100',
    last_capture_status: 'none',
    last_capture_source: 'none',
    last_capture_id: null,
    corrosion_sensor: 'pass',
    corrosion_live: 'pass',
    attempts: 5,
    probe_samples: 5,
    ina219: 'pass',
    probe: 'pass',
    ina_samples: 5,
    radar: 'monitoring',
    radar_out: false,
    radar_rising_edges: 0,
    website_state: 'connected',
    website_echo_id: 'probe-uuid-1',
    website_ack_id: 'probe-uuid-1',
    website_ack_age_ms: 1000,
    website_rtt_ms: 180,
    wifi_connected: true,
    wifi_rssi_dbm: -62,
    free_heap_bytes: 163840,
    uptime_ms: 45000,
    flash_on: false,
    probe_connected: true,
    resistance_ohms: 3.4812,
    clock_synced: true,
    controls_ready: true,
    message: 'All diagnostics passed',
    serial_tail: null,
    ...overrides,
  };
}

function makeHandshake(overrides: Partial<BrowserHandshakeState> = {}): BrowserHandshakeState {
  return {
    ...createDefaultHandshakeState(true),
    status: 'connected',
    confirmedTestId: 'probe-uuid-1',
    confirmedSessionId: 'sess-100',
    confirmedAtServerMs: 1796259999000,
    rttMs: 180,
    ...overrides,
  };
}

function makeCapture(overrides: Partial<DiagnosticCaptureData> = {}): DiagnosticCaptureData {
  return {
    session_id: 'sess-100',
    capture_id: 'cap-100',
    captured_at: 1796259985000,
    width: 1600,
    height: 1200,
    jpeg_bytes: 48432,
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
    sample_age_ms: 500,
    ...overrides,
  };
}

test('Fresh load without /device_health or heartbeat keeps controls locked', () => {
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
  assert.equal(caps.canFlash, false);
  assert.equal(caps.canManualCapture, false);
  assert.equal(caps.canProbeSweep, false);
  assert.equal(caps.canCalibrate, false);
});

test('Active 30s check and >30s checking state keep controls locked without fake timeout pass', () => {
  const nowMs = 1796260000000;
  const checkingHealth = makeHealth({
    state: 'checking',
    elapsed_ms: 35000,
    heartbeat_at: nowMs - 1000,
    controls_ready: false,
  });
  const caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: checkingHealth,
    liveStatus: makeLive(),
    cameraDecodeStatus: 'verified',
    handshake: makeHandshake(),
    serverNowMs: nowMs,
  });
  assert.equal(caps.connectivityStatus, 'online');
  assert.equal(caps.healthStatus, 'checking');
  assert.equal(caps.diagnosticsComplete, false);
  assert.equal(caps.canFlash, false);

  const overtimeProgress = computeDiagnosticProgress(checkingHealth, nowMs, true);
  assert.equal(overtimeProgress.overtime, true);
  assert.equal(overtimeProgress.percent, 100);
});

test('Ready state succeeds with radar monitoring idle (LOW, 0 rising edges) when camera, corrosion unit, and handshake verify', () => {
  const nowMs = 1796260000000;
  const readyCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      radar: 'monitoring',
      radar_out: false,
      radar_rising_edges: 0,
      heartbeat_at: nowMs - 1000,
    }),
    liveStatus: makeLive({ sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    handshake: makeHandshake({ confirmedAtServerMs: nowMs - 1000 }),
    serverNowMs: nowMs,
  });

  assert.equal(readyCaps.connectivityStatus, 'online');
  assert.equal(readyCaps.healthStatus, 'ready');
  assert.equal(readyCaps.status, 'ready');
  assert.equal(readyCaps.diagnosticsComplete, true);
  assert.equal(readyCaps.websiteLink.isVerified, true);
  assert.equal(readyCaps.canFlash, true);
  assert.equal(readyCaps.canManualCapture, true);
  assert.equal(readyCaps.canProbeSweep, true);
  assert.equal(readyCaps.canCalibrate, true);
  assert.equal(readyCaps.warnings.length, 0);
});

test('Missing website handshake shows Website Link Unverified (NOT hardware failure) and locks remote commands', () => {
  const nowMs = 1796260000000;
  const unverifiedCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      website_state: 'waiting',
      website_ack_id: null,
      heartbeat_at: nowMs - 1000,
    }),
    liveStatus: makeLive({ sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    handshake: createDefaultHandshakeState(true),
    serverNowMs: nowMs,
  });

  assert.equal(unverifiedCaps.connectivityStatus, 'online');
  assert.equal(unverifiedCaps.websiteLink.isVerified, false);
  assert.equal(unverifiedCaps.websiteLink.label, 'Website Link Unverified');
  assert.equal(unverifiedCaps.healthStatus, 'degraded');
  assert.equal(unverifiedCaps.healthLabel, 'Website Link Unverified');
  assert.equal(unverifiedCaps.canFlash, false);
  assert.equal(unverifiedCaps.canManualCapture, false);
  assert.equal(unverifiedCaps.canProbeSweep, false);
});

test('Camera local pass with upload fail keeps Flash and Probe Sweep enabled while distinguishing transfer failure', () => {
  const nowMs = 1796260000000;
  const caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      state: 'degraded',
      camera: 'fail',
      camera_local: 'pass',
      camera_upload: 'unverified',
      camera_received: false,
      heartbeat_at: nowMs - 1000,
    }),
    liveStatus: makeLive({ sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'failed',
    handshake: makeHandshake({ confirmedAtServerMs: nowMs - 1000 }),
    serverNowMs: nowMs,
  });

  assert.equal(caps.connectivityStatus, 'online');
  assert.equal(caps.healthStatus, 'degraded');
  assert.equal(caps.canFlash, true);
  assert.equal(caps.canProbeSweep, true);
  assert.equal(caps.canManualCapture, false);
  assert.match(caps.captureDisableReason ?? '', /Camera capture passed; image transfer/i);
});

test('Startup corrosion_sensor failure allows Probe Sweep retry while keeping corrosion_live distinct', () => {
  const nowMs = 1796260000000;
  const caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      state: 'degraded',
      corrosion_sensor: 'fail',
      corrosion_live: 'pass',
      probe_samples: 0,
      attempts: 5,
      heartbeat_at: nowMs - 1000,
    }),
    liveStatus: makeLive({ sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    handshake: makeHandshake({ confirmedAtServerMs: nowMs - 1000 }),
    serverNowMs: nowMs,
  });

  assert.equal(caps.healthStatus, 'degraded');
  assert.equal(caps.probeStartupFailed, true);
  assert.equal(caps.canFlash, true);
  assert.equal(caps.canProbeSweep, true);
  assert.equal(caps.canCalibrate, true);
  assert.ok(caps.warnings.some((w) => w.includes('Startup copper corrosion sensor check fail')));
});

test('Heartbeat thresholds: 0..20s fresh, 20..60s delayed (commands disabled), >60s offline', () => {
  const nowMs = 1796260000000;

  const delayedHealth = makeHealth({ heartbeat_at: nowMs - 30000 });
  const delayedFreshness = evaluateHeartbeatFreshness(delayedHealth, nowMs);
  assert.equal(delayedFreshness.isFresh, false);
  assert.equal(delayedFreshness.isDelayed, true);
  assert.equal(delayedFreshness.isOffline, false);

  const delayedCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: delayedHealth,
    liveStatus: makeLive(),
    cameraDecodeStatus: 'verified',
    handshake: makeHandshake({ confirmedAtServerMs: nowMs - 5000 }),
    serverNowMs: nowMs,
  });
  assert.equal(delayedCaps.connectivityStatus, 'delayed');
  assert.equal(delayedCaps.connectivityLabel, 'Heartbeat Delayed');
  assert.equal(delayedCaps.canFlash, false);
  assert.equal(delayedCaps.canProbeSweep, false);

  const offlineHealth = makeHealth({ heartbeat_at: nowMs - 65000 });
  const offlineCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: offlineHealth,
    liveStatus: makeLive(),
    cameraDecodeStatus: 'verified',
    handshake: makeHandshake(),
    serverNowMs: nowMs,
  });
  assert.equal(offlineCaps.connectivityStatus, 'offline');
  assert.equal(offlineCaps.status, 'offline');
  assert.equal(offlineCaps.canFlash, false);
});

test('Legacy firmware payload without optimized-1.1 fields is never marked passed and shows Update Firmware', () => {
  const nowMs = 1796260000000;
  const legacyParsed = parseDeviceHealth({
    session_id: 'legacy-1',
    state: 'ready',
    duration_ms: 30000,
    elapsed_ms: 30000,
    started_at: nowMs - 30000,
    heartbeat_at: nowMs - 1000,
    camera: 'pass',
    ina219: 'pass',
    probe: 'pass',
    radar: 'pass',
    controls_ready: true,
  });
  assert.equal(legacyParsed?.isOptimizedFirmware, false);
  assert.equal(legacyParsed?.corrosion_sensor, 'unverified');

  const legacyCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: legacyParsed,
    liveStatus: makeLive({ session_id: 'legacy-1', sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    serverNowMs: nowMs,
  });
  assert.equal(legacyCaps.isOptimizedFirmware, false);
  assert.equal(legacyCaps.healthStatus, 'legacy_firmware');
  assert.equal(legacyCaps.canFlash, false);
});

test('Diagnostic capture matching requires both session_id and capture_id === camera_capture_id', () => {
  const nowMs = 1796260000000;
  const health = makeHealth({
    session_id: 'sess-200',
    started_at: nowMs - 30000,
    camera_capture_id: 'cap-200',
  });

  assert.equal(
    isDiagnosticCaptureMatchingSession(
      makeCapture({ session_id: 'sess-200', capture_id: 'cap-200', captured_at: nowMs - 10000 }),
      health
    ),
    true
  );
  assert.equal(
    isDiagnosticCaptureMatchingSession(
      makeCapture({ session_id: 'sess-200', capture_id: 'cap-199', captured_at: nowMs - 10000 }),
      health
    ),
    false
  );
  assert.equal(
    buildDiagnosticImageDataUrl('/9j/4AAQ\nSkZJRg=='),
    'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
  );
  assert.equal(parseDiagnosticCapture({ session_id: 's1', capture_id: 'c1', image: '/9j/abc' })?.capture_id, 'c1');
});

test('last_capture_status fail produces separate warning without breaking healthy startup status checks', () => {
  const nowMs = 1796260000000;
  const caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({
      heartbeat_at: nowMs - 1000,
      last_capture_status: 'fail',
      last_capture_source: 'Manual',
      last_capture_id: 'man-9',
    }),
    liveStatus: makeLive({ sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    handshake: makeHandshake({ confirmedAtServerMs: nowMs - 1000 }),
    serverNowMs: nowMs,
  });

  assert.equal(caps.healthStatus, 'ready');
  assert.ok(caps.warnings.some((w) => w.includes('Last capture failed (Manual #man-9)')));
});

test('camera-tuning-1.2 firmware passes optimized compatibility and gates Apply & Save / Take Test Capture independently', () => {
  const nowMs = 1796260000000;
  const parsed = parseDeviceHealth({
    firmware_version: 'camera-tuning-1.2',
    boot_id: 'boot-20',
    session_id: 'sess-ct-1',
    state: 'degraded',
    duration_ms: 30000,
    elapsed_ms: 30000,
    started_at: nowMs - 30000,
    heartbeat_at: nowMs - 1000,
    camera: 'pass',
    camera_local: 'pass',
    camera_upload: 'pass',
    camera_received: true,
    camera_capture_id: 'cap-ct-1',
    corrosion_sensor: 'fail',
    corrosion_live: 'fail',
    attempts: 5,
    probe_samples: 0,
    website_state: 'connected',
    website_echo_id: 'probe-uuid-1',
    website_ack_id: 'probe-uuid-1',
    website_ack_age_ms: 500,
    controls_ready: true,
    camera_config: {
      schema_version: 1,
      request_id: '',
      request_status: 'idle',
      message: 'Built-in night profile applied',
      sensor_applied: true,
      persisted: false,
      width: 1600,
      height: 1200,
      jpeg_quality: 15,
      xclk_hz: 8000000,
      settings: {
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
    },
  });
  assert.equal(parsed?.isOptimizedFirmware, true);
  assert.equal(parsed?.supportsCameraTuning, true);

  // Degraded mode (failed corrosion sensor) MUST still allow Apply & Save & Take Test Capture!
  const caps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: parsed,
    liveStatus: null,
    cameraDecodeStatus: 'verified',
    handshake: makeHandshake({ confirmedSessionId: 'sess-ct-1', confirmedAtServerMs: nowMs - 1000 }),
    serverNowMs: nowMs,
    hasPendingManualCapture: false,
    hasPendingCameraConfig: false,
    hasUnsavedCameraDraft: false,
    cameraDraftValid: true,
  });
  assert.equal(caps.supportsCameraTuning, true);
  assert.equal(caps.canApplyCameraConfig, true);
  assert.equal(caps.canTakeTestCapture, true);

  // Unsaved draft disables Take Test Capture while keeping Apply & Save enabled
  const capsUnsaved = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: parsed,
    liveStatus: null,
    cameraDecodeStatus: 'verified',
    handshake: makeHandshake({ confirmedSessionId: 'sess-ct-1', confirmedAtServerMs: nowMs - 1000 }),
    serverNowMs: nowMs,
    hasUnsavedCameraDraft: true,
  });
  assert.equal(capsUnsaved.canApplyCameraConfig, true);
  assert.equal(capsUnsaved.canTakeTestCapture, false);

  // Older optimized-1.1 disables camera tuning without breaking general capture
  const olderCaps = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health: makeHealth({ heartbeat_at: nowMs - 1000 }),
    liveStatus: makeLive({ sampled_at: nowMs - 1000 }),
    cameraDecodeStatus: 'verified',
    handshake: makeHandshake({ confirmedAtServerMs: nowMs - 1000 }),
    serverNowMs: nowMs,
  });
  assert.equal(olderCaps.supportsCameraTuning, false);
  assert.equal(olderCaps.canApplyCameraConfig, false);
  assert.equal(olderCaps.canTakeTestCapture, false);
  assert.equal(olderCaps.canManualCapture, true);
  assert.match(olderCaps.cameraConfigDisableReason ?? '', /Camera tuning unavailable/);
});

