import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDiagnosticEvents,
  appendDiagnosticLogEntries,
  buildDiagnosticLogCsv,
  type DiagnosticLogEntry,
} from './diagnosticLogs';
import {
  createDefaultHandshakeState,
  parseDeviceHealth,
  evaluateHeartbeatFreshness,
  evaluateHardwareCapabilities,
} from './diagnostics';

test('extractDiagnosticEvents captures camera upload fail, corrosion fail, and probe open issues', () => {
  const nowMs = 1_790_000_100_000;
  const health = parseDeviceHealth({
    session_id: 'sess-10',
    boot_id: 'boot-10',
    firmware_version: 'optimized-1.1',
    state: 'degraded',
    duration_ms: 30000,
    elapsed_ms: 30000,
    started_at: nowMs - 40000,
    heartbeat_at: nowMs - 3000,
    camera: 'fail',
    camera_local: 'pass',
    camera_upload: 'fail',
    camera_received: false,
    corrosion_sensor: 'fail',
    corrosion_live: 'fail',
    attempts: 5,
    probe_samples: 0,
    probe_connected: false,
    controls_ready: true,
    website_state: 'connected',
    website_echo_id: 'e1',
    website_ack_id: 'e1',
  });

  const freshness = evaluateHeartbeatFreshness(health, nowMs, nowMs - 5000);
  const capabilities = evaluateHardwareCapabilities({
    isFirebaseConfigured: true,
    firebaseConnected: true,
    health,
    liveStatus: null,
    cameraDecodeStatus: 'idle',
    handshake: {
      ...createDefaultHandshakeState(true),
      status: 'connected',
      confirmedSessionId: 'sess-10',
      confirmedTestId: 'e1',
    },
    serverNowMs: nowMs,
  });

  const events = extractDiagnosticEvents({
    health,
    freshness,
    capabilities,
    cameraDecodeStatus: 'idle',
    cameraDecodeError: null,
    healthError: null,
    captureError: null,
    liveStatus: null,
  });

  assert.equal(events.some((e) => e.component === 'ESP32-CAM' && e.severity === 'error'), true);
  assert.equal(
    events.some((e) => e.component === 'Copper Corrosion Sensor' && e.severity === 'error'),
    true
  );
  assert.equal(
    events.some((e) => e.component === 'Copper Corrosion Sensor' && e.severity === 'warning'),
    true
  );
});

test('appendDiagnosticLogEntries deduplicates repeating active issues and re-logs if an issue resolves and recurs', () => {
  const initial = appendDiagnosticLogEntries(
    [],
    [
      {
        component: 'Heartbeat',
        severity: 'error',
        message: 'ESP32 offline',
        sessionId: 's1',
        bootId: 'b1',
      },
    ],
    new Set(),
    1000
  );
  assert.equal(initial.entries.length, 1);

  const second = appendDiagnosticLogEntries(
    initial.entries,
    [
      {
        component: 'Heartbeat',
        severity: 'error',
        message: 'ESP32 offline',
        sessionId: 's1',
        bootId: 'b1',
      },
    ],
    initial.nextActiveFingerprints,
    5000
  );
  assert.equal(second.entries.length, 1);

  const recovered = appendDiagnosticLogEntries(
    second.entries,
    [],
    second.nextActiveFingerprints,
    9000
  );
  assert.equal(recovered.nextActiveFingerprints.size, 0);

  const recurred = appendDiagnosticLogEntries(
    recovered.entries,
    [
      {
        component: 'Heartbeat',
        severity: 'error',
        message: 'ESP32 offline',
        sessionId: 's1',
        bootId: 'b1',
      },
    ],
    recovered.nextActiveFingerprints,
    12000
  );
  assert.equal(recurred.entries.length, 2);
});

test('buildDiagnosticLogCsv formats headers and escapes messages properly', () => {
  const rows: DiagnosticLogEntry[] = [
    {
      id: '1',
      timestampMs: 1_790_000_000_000,
      component: 'ESP32-CAM',
      severity: 'error',
      message: 'Decode failed, "corrupt" JPEG',
      sessionId: 's1',
      bootId: 'b1',
    },
  ];
  const csv = buildDiagnosticLogCsv(rows);
  assert.equal(csv.includes('Timestamp,Severity,Component,Session ID,Boot ID,Message'), true);
  assert.equal(csv.includes('"Decode failed, ""corrupt"" JPEG"'), true);
});
