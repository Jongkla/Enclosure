import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCameraDraftChange,
  areCameraSettingsEqual,
  beginCameraConfigRequest,
  buildCameraConfigCommand,
  CAMERA_CONFIG_TIMEOUT_MS,
  createInitialCameraConfigTrackerState,
  findTestCaptureTrialMatch,
  formatCameraProfileSummaryLine,
  getPresetSettings,
  NIGHT_VISION_PRESET,
  NORMAL_PRESET,
  parseDeviceCameraConfigStatus,
  parseStrictCameraSettings,
  reconcileCameraConfigTracker,
  validateCameraSettings,
  verifyTestCaptureTrialSettings,
} from './cameraTuning';

test('Night Vision and Normal presets match exact 14-field camera-tuning-1.2 schema', () => {
  assert.deepEqual(NIGHT_VISION_PRESET, {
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
  });

  assert.deepEqual(NORMAL_PRESET, {
    preset: 'normal',
    brightness: 0,
    contrast: 0,
    saturation: 0,
    grayscale: false,
    auto_exposure: true,
    aec2: false,
    ae_level: 0,
    manual_exposure: 300,
    auto_gain: true,
    gain_ceiling: 8,
    manual_gain: 0,
    white_balance: true,
    stabilization_ms: 500,
  });

  assert.equal(validateCameraSettings(NIGHT_VISION_PRESET).valid, true);
  assert.equal(validateCameraSettings(NORMAL_PRESET).valid, true);
});

test('validateCameraSettings rejects out-of-range, non-integer, stringified, or missing fields without silent clamping', () => {
  assert.equal(validateCameraSettings({ ...NIGHT_VISION_PRESET, brightness: 3 }).valid, false);
  assert.equal(validateCameraSettings({ ...NIGHT_VISION_PRESET, contrast: -3 }).valid, false);
  assert.equal(validateCameraSettings({ ...NIGHT_VISION_PRESET, saturation: 1.5 }).valid, false);
  assert.equal(validateCameraSettings({ ...NIGHT_VISION_PRESET, brightness: '2' }).valid, false);
  assert.equal(validateCameraSettings({ ...NIGHT_VISION_PRESET, grayscale: 'true' }).valid, false);
  assert.equal(validateCameraSettings({ ...NIGHT_VISION_PRESET, gain_ceiling: 24 }).valid, false);
  assert.equal(validateCameraSettings({ ...NIGHT_VISION_PRESET, manual_exposure: 1201 }).valid, false);
  assert.equal(validateCameraSettings({ ...NIGHT_VISION_PRESET, manual_gain: 31 }).valid, false);
  assert.equal(validateCameraSettings({ ...NIGHT_VISION_PRESET, stabilization_ms: 750 }).valid, false);

  // auto_exposure === false requires aec2 === false
  const invalidAec2 = validateCameraSettings({
    ...NIGHT_VISION_PRESET,
    auto_exposure: false,
    aec2: true,
  });
  assert.equal(invalidAec2.valid, false);
  assert.ok(invalidAec2.fieldErrors.aec2);

  // Missing field rejected
  const partial: Record<string, unknown> = { ...NIGHT_VISION_PRESET };
  delete partial.stabilization_ms;
  assert.equal(parseStrictCameraSettings(partial), null);
});

test('Editing draft switches preset to custom, disables aec2 when auto_exposure is off, and preserves manual values', () => {
  const night = getPresetSettings('night');
  const editedExposure = applyCameraDraftChange(night, { manual_exposure: 640 });
  assert.equal(editedExposure.preset, 'custom');
  assert.equal(editedExposure.manual_exposure, 640);

  const disabledAe = applyCameraDraftChange(night, { auto_exposure: false });
  assert.equal(disabledAe.preset, 'custom');
  assert.equal(disabledAe.auto_exposure, false);
  assert.equal(disabledAe.aec2, false);
  assert.equal(disabledAe.manual_exposure, 300);

  const editedGain = applyCameraDraftChange(disabledAe, { auto_gain: false, manual_gain: 18 });
  assert.equal(editedGain.auto_gain, false);
  assert.equal(editedGain.manual_gain, 18);
  assert.equal(editedGain.gain_ceiling, 32);

  const reEnabledAutoGain = applyCameraDraftChange(editedGain, { auto_gain: true, gain_ceiling: 128 });
  assert.equal(reEnabledAutoGain.gain_ceiling, 128);
  assert.equal(reEnabledAutoGain.manual_gain, 18);
});

test('buildCameraConfigCommand constructs atomic command payload and enforces id length and validation', () => {
  const cmd = buildCameraConfigCommand({
    requestId: 'req-1234',
    sessionId: 'sess-500',
    settings: getPresetSettings('night'),
    sentAt: { '.sv': 'timestamp' },
  });
  assert.equal(cmd.id, 'req-1234');
  assert.equal(cmd.session_id, 'sess-500');
  assert.equal(areCameraSettingsEqual(cmd.settings, NIGHT_VISION_PRESET), true);

  assert.throws(() =>
    buildCameraConfigCommand({
      requestId: 'x'.repeat(81),
      sessionId: 'sess-500',
      settings: getPresetSettings('night'),
      sentAt: 0,
    })
  );
  assert.throws(() =>
    buildCameraConfigCommand({
      requestId: 'req-1234',
      sessionId: 'sess-500',
      settings: { ...getPresetSettings('night'), auto_exposure: false, aec2: true },
      sentAt: 0,
    })
  );
});

test('reconcileCameraConfigTracker confirms applied_saved only on matching session, request_id, sensor_applied, persisted, and exact 14-field settings', () => {
  const settings = getPresetSettings('normal');
  let tracker = beginCameraConfigRequest({
    id: 'req-apply-1',
    sessionId: 'sess-1',
    settings,
    submittedAtMs: 1000,
  });

  // Ignore old session or stale request_id
  tracker = reconcileCameraConfigTracker({
    tracker,
    sessionId: 'sess-1',
    heartbeatFresh: true,
    firebaseConnected: true,
    cameraConfig: parseDeviceCameraConfigStatus({
      schema_version: 1,
      request_id: 'req-older',
      request_status: 'applied',
      sensor_applied: true,
      persisted: true,
      width: 1600,
      height: 1200,
      jpeg_quality: 15,
      xclk_hz: 8000000,
      settings,
    }),
    nowMs: 2000,
  });
  assert.equal(tracker.outcome.kind, 'pending');

  // sensor_applied=false must NOT confirm Applied & saved
  const notApplied = reconcileCameraConfigTracker({
    tracker,
    sessionId: 'sess-1',
    heartbeatFresh: true,
    firebaseConnected: true,
    cameraConfig: parseDeviceCameraConfigStatus({
      schema_version: 1,
      request_id: 'req-apply-1',
      request_status: 'applied',
      message: 'Fallback to driver defaults',
      sensor_applied: false,
      persisted: false,
      width: 1600,
      height: 1200,
      jpeg_quality: 15,
      xclk_hz: 8000000,
      settings,
    }),
    nowMs: 3000,
  });
  assert.equal(notApplied.outcome.kind, 'failed');

  // Exact full confirmation -> applied_saved
  const confirmed = reconcileCameraConfigTracker({
    tracker,
    sessionId: 'sess-1',
    heartbeatFresh: true,
    firebaseConnected: true,
    cameraConfig: parseDeviceCameraConfigStatus({
      schema_version: 1,
      request_id: 'req-apply-1',
      request_status: 'applied',
      message: 'Profile applied and saved to NVS',
      sensor_applied: true,
      persisted: true,
      width: 1600,
      height: 1200,
      jpeg_quality: 15,
      xclk_hz: 8000000,
      settings,
    }),
    nowMs: 3500,
  });
  assert.equal(confirmed.pending, null);
  assert.equal(confirmed.outcome.kind, 'applied_saved');
});

test('reconcileCameraConfigTracker handles rejected, session change cancellation, and 45s timeout with late reconciliation', () => {
  const settings = getPresetSettings('night');
  const pending = beginCameraConfigRequest({
    id: 'req-t1',
    sessionId: 'sess-10',
    settings,
    submittedAtMs: 10000,
  });

  // Rejected
  const rejected = reconcileCameraConfigTracker({
    tracker: pending,
    sessionId: 'sess-10',
    heartbeatFresh: true,
    firebaseConnected: true,
    cameraConfig: parseDeviceCameraConfigStatus({
      schema_version: 1,
      request_id: 'req-t1',
      request_status: 'rejected',
      message: 'Expired website_probe timestamp',
      sensor_applied: true,
      persisted: true,
      width: 1600,
      height: 1200,
      jpeg_quality: 15,
      xclk_hz: 8000000,
      settings,
    }),
    nowMs: 15000,
  });
  assert.equal(rejected.pending, null);
  assert.equal(rejected.outcome.kind, 'rejected');
  assert.match(rejected.outcome.message, /Expired website_probe/);

  // Session change cancels locally
  const sessionChanged = reconcileCameraConfigTracker({
    tracker: pending,
    sessionId: 'sess-11',
    heartbeatFresh: true,
    firebaseConnected: true,
    cameraConfig: null,
    nowMs: 16000,
  });
  assert.equal(sessionChanged.pending, null);
  assert.equal(sessionChanged.outcome.kind, 'cancelled');

  // 45s timeout marks unconfirmed_timeout and later reconciles if matching ack arrives
  const timedOut = reconcileCameraConfigTracker({
    tracker: pending,
    sessionId: 'sess-10',
    heartbeatFresh: true,
    firebaseConnected: true,
    cameraConfig: null,
    nowMs: 10000 + CAMERA_CONFIG_TIMEOUT_MS,
  });
  assert.equal(timedOut.pending, null);
  assert.equal(timedOut.outcome.kind, 'unconfirmed_timeout');
  assert.ok(timedOut.unconfirmedTimeoutRequest);

  const reconciled = reconcileCameraConfigTracker({
    tracker: timedOut,
    sessionId: 'sess-10',
    heartbeatFresh: true,
    firebaseConnected: true,
    cameraConfig: parseDeviceCameraConfigStatus({
      schema_version: 1,
      request_id: 'req-t1',
      request_status: 'applied',
      message: 'Applied after retry queue',
      sensor_applied: true,
      persisted: true,
      width: 1600,
      height: 1200,
      jpeg_quality: 15,
      xclk_hz: 8000000,
      settings,
    }),
    nowMs: 60000,
  });
  assert.equal(reconciled.outcome.kind, 'applied_saved');
  assert.match(reconciled.outcome.message, /Reconciled late response/);
  assert.equal(reconciled.unconfirmedTimeoutRequest, null);
  assert.equal(createInitialCameraConfigTrackerState().outcome.kind, 'idle');
});

test('Test capture trial matching ignores Scheduled/Motion/other-session logs and verifies 14-field settings match', () => {
  const expected = getPresetSettings('night');
  const trial = {
    sessionId: 'sess-99',
    baselineLogIds: new Set(['old-1']),
    baselineCaptureIds: new Set(['cap-old']),
  };

  const wrongLogs = [
    {
      id: 'sched-1',
      session_id: 'sess-99',
      capture_source: 'Scheduled' as const,
      capture_id: 'cap-s1',
      image: '/9j/abc',
      camera_settings: expected,
      camera_settings_applied: true,
    },
    {
      id: 'motion-1',
      session_id: 'sess-99',
      capture_source: 'Motion' as const,
      capture_id: 'cap-m1',
      image: '/9j/abc',
      camera_settings: expected,
      camera_settings_applied: true,
    },
    {
      id: 'other-sess',
      session_id: 'sess-98',
      capture_source: 'Manual' as const,
      capture_id: 'cap-x',
      image: '/9j/abc',
      camera_settings: expected,
      camera_settings_applied: true,
    },
  ];
  assert.equal(findTestCaptureTrialMatch(wrongLogs, trial, () => true), null);

  const validManualLog = {
    id: 'manual-new',
    session_id: 'sess-99',
    capture_source: 'Manual' as const,
    capture_id: 'cap-new-1',
    image: '/9j/valid',
    camera_settings: expected,
    camera_settings_applied: true,
  };
  const found = findTestCaptureTrialMatch([...wrongLogs, validManualLog], trial, () => true);
  assert.equal(found?.id, 'manual-new');
  assert.equal(verifyTestCaptureTrialSettings(validManualLog, expected).verified, true);

  // Mismatch or camera_settings_applied: false fails verification
  const mismatched = {
    ...validManualLog,
    camera_settings: { ...expected, gain_ceiling: 64 as const },
  };
  assert.equal(verifyTestCaptureTrialSettings(mismatched, expected).verified, false);
  assert.equal(
    verifyTestCaptureTrialSettings({ ...validManualLog, camera_settings_applied: false }, expected).verified,
    false
  );
});

test('formatCameraProfileSummaryLine formats active firmware profile and stale indicator', () => {
  const status = parseDeviceCameraConfigStatus({
    schema_version: 1,
    request_id: 'req-1',
    request_status: 'applied',
    message: 'OK',
    sensor_applied: true,
    persisted: false,
    width: 1600,
    height: 1200,
    jpeg_quality: 15,
    xclk_hz: 8000000,
    settings: NIGHT_VISION_PRESET,
  });
  const freshSummary = formatCameraProfileSummaryLine(status, true);
  assert.match(freshSummary, /Grayscale/);
  assert.match(freshSummary, /Night Vision/);
  assert.match(freshSummary, /<=32x/);
  assert.match(freshSummary, /2\.0 s/);
  assert.match(freshSummary, /Not Saved/);

  const staleSummary = formatCameraProfileSummaryLine(status, false);
  assert.match(staleSummary, /Last known/);
  assert.match(formatCameraProfileSummaryLine(null, true), /Unavailable/);
});
