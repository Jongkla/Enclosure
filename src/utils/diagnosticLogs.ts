import {
  type CameraDecodeStatus,
  type DeviceHealthData,
  type HardwareCapabilities,
  type HeartbeatFreshness,
} from './diagnostics';
import { formatTimestamp, type LiveStatusData } from './telemetry';

export type DiagnosticEventSeverity = 'error' | 'warning' | 'info';

export interface DiagnosticLogEntry {
  id: string;
  timestampMs: number;
  component: string;
  severity: DiagnosticEventSeverity;
  message: string;
  sessionId: string | null;
  bootId: string | null;
}

export interface DiagnosticLogCandidate {
  component: string;
  severity: DiagnosticEventSeverity;
  message: string;
  sessionId: string | null;
  bootId: string | null;
}

export function extractDiagnosticEvents(params: {
  health: DeviceHealthData | null;
  freshness: HeartbeatFreshness;
  capabilities: HardwareCapabilities;
  cameraDecodeStatus: CameraDecodeStatus;
  cameraDecodeError: string | null;
  healthError: string | null;
  captureError: string | null;
  liveStatus: LiveStatusData | null;
}): DiagnosticLogCandidate[] {
  const {
    health,
    freshness,
    capabilities,
    cameraDecodeStatus,
    cameraDecodeError,
    healthError,
    captureError,
    liveStatus,
  } = params;

  const events: DiagnosticLogCandidate[] = [];
  const sessionId = health?.session_id ?? null;
  const bootId = health?.boot_id ?? null;

  if (healthError) {
    events.push({
      component: 'Firebase RTDB',
      severity: 'error',
      message: `/device_health listener error: ${healthError}`,
      sessionId,
      bootId,
    });
  }

  if (captureError) {
    events.push({
      component: 'Firebase RTDB',
      severity: 'error',
      message: `/device_diagnostic_capture listener error: ${captureError}`,
      sessionId,
      bootId,
    });
  }

  if (!capabilities.firebaseConnected) {
    events.push({
      component: 'Firebase Connection',
      severity: 'error',
      message: 'Browser disconnected from Firebase Realtime Database',
      sessionId,
      bootId,
    });
    return events;
  }

  if (freshness.isFutureInvalid) {
    events.push({
      component: 'Heartbeat',
      severity: 'warning',
      message: freshness.reason ?? 'Device heartbeat timestamp is ahead of server clock',
      sessionId,
      bootId,
    });
  } else if (freshness.isDelayed && health) {
    const ageSec = freshness.ageMs !== null ? Math.floor(freshness.ageMs / 1000) : 0;
    events.push({
      component: 'Heartbeat',
      severity: 'warning',
      message: `ESP32 heartbeat delayed (${ageSec}s since last update)`,
      sessionId,
      bootId,
    });
  } else if (!freshness.isFresh && health) {
    events.push({
      component: 'Heartbeat',
      severity: 'error',
      message: freshness.reason ?? 'ESP32 offline / heartbeat stale (>60s)',
      sessionId,
      bootId,
    });
  }

  if (!health) {
    return events;
  }

  if (!health.isOptimizedFirmware) {
    events.push({
      component: 'Firmware',
      severity: 'warning',
      message: `Legacy or unverified firmware (${health.firmware_version ?? 'unknown'}) — expected optimized-1.1`,
      sessionId,
      bootId,
    });
  } else {
    if (health.camera_local === 'fail' || health.camera === 'fail') {
      events.push({
        component: 'ESP32-CAM',
        severity: 'error',
        message: 'Diagnostic UXGA JPEG capture failed on ESP32-CAM',
        sessionId,
        bootId,
      });
    }
    if (health.camera_upload === 'fail') {
      events.push({
        component: 'ESP32-CAM',
        severity: 'error',
        message: 'Diagnostic JPEG upload to Firebase failed',
        sessionId,
        bootId,
      });
    } else if (health.camera_upload === 'unverified') {
      events.push({
        component: 'ESP32-CAM',
        severity: 'warning',
        message: 'Diagnostic JPEG upload unverified',
        sessionId,
        bootId,
      });
    }
    if (cameraDecodeStatus === 'failed' || cameraDecodeError) {
      events.push({
        component: 'ESP32-CAM',
        severity: 'error',
        message: cameraDecodeError ?? 'Website failed to decode diagnostic JPEG',
        sessionId,
        bootId,
      });
    }
    if (health.last_capture_status === 'fail') {
      events.push({
        component: 'ESP32-CAM',
        severity: 'error',
        message: `Latest ${health.last_capture_source} capture failed${
          health.last_capture_id ? ` (#${health.last_capture_id})` : ''
        }`,
        sessionId,
        bootId,
      });
    }
    if (health.supportsCameraTuning && health.camera_config) {
      if (!health.camera_config.sensor_applied) {
        events.push({
          component: 'Camera Tuning',
          severity: 'warning',
          message:
            'Camera profile not verified on sensor (camera may be using driver defaults)',
          sessionId,
          bootId,
        });
      } else if (
        health.camera_config.request_status === 'rejected' ||
        health.camera_config.request_status === 'failed'
      ) {
        events.push({
          component: 'Camera Tuning',
          severity: health.camera_config.request_status === 'failed' ? 'error' : 'warning',
          message:
            health.camera_config.message ||
            `Camera configuration request ${health.camera_config.request_status}`,
          sessionId,
          bootId,
        });
      }
    }

    if (health.corrosion_sensor === 'fail') {
      events.push({
        component: 'Copper Corrosion Sensor',
        severity: 'error',
        message: `Startup sensor check failed (${health.probe_samples}/5 valid out of ${health.attempts}/5 attempts)`,
        sessionId,
        bootId,
      });
    } else if (health.corrosion_sensor === 'unverified') {
      events.push({
        component: 'Copper Corrosion Sensor',
        severity: 'warning',
        message: 'Startup sensor check unverified',
        sessionId,
        bootId,
      });
    }

    if (
      health.corrosion_live === 'fail' ||
      health.probe_connected === false ||
      (liveStatus !== null && !liveStatus.probe_connected)
    ) {
      events.push({
        component: 'Copper Corrosion Sensor',
        severity: 'warning',
        message: 'Copper ER probe disconnected / invalid live reading',
        sessionId,
        bootId,
      });
    }

    if (capabilities.diagnosticsComplete && !health.controls_ready) {
      events.push({
        component: 'ESP32 Controls',
        severity: 'warning',
        message: 'Diagnostics completed; waiting for ESP32 controls_ready confirmation',
        sessionId,
        bootId,
      });
    }

    if (capabilities.diagnosticsComplete && freshness.isFresh) {
      if (capabilities.websiteLink.state === 'stale') {
        events.push({
          component: 'Website Link',
          severity: 'warning',
          message: 'Website handshake acknowledgement stale',
          sessionId,
          bootId,
        });
      } else if (!capabilities.websiteLink.isVerified) {
        events.push({
          component: 'Website Link',
          severity: 'warning',
          message: 'Website-to-ESP32 communication link unverified',
          sessionId,
          bootId,
        });
      }
    }

    if (
      health.state === 'ready' &&
      freshness.isFresh &&
      capabilities.websiteLink.isVerified &&
      health.controls_ready &&
      events.length === 0
    ) {
      events.push({
        component: 'System Diagnostics',
        severity: 'info',
        message: 'All startup diagnostics passed and controls are ready',
        sessionId,
        bootId,
      });
    }
  }

  return events;
}

export function buildDiagnosticFingerprint(candidate: DiagnosticLogCandidate): string {
  return `${candidate.sessionId ?? 'none'}|${candidate.component}|${candidate.severity}|${candidate.message}`;
}

export function appendDiagnosticLogEntries(
  prev: DiagnosticLogEntry[],
  candidates: DiagnosticLogCandidate[],
  activeFingerprints: Set<string>,
  timestampMs: number,
  maxEntries = 200
): {
  entries: DiagnosticLogEntry[];
  nextActiveFingerprints: Set<string>;
} {
  const nextActiveFingerprints = new Set<string>();
  const additions: DiagnosticLogEntry[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const fp = buildDiagnosticFingerprint(candidate);
    nextActiveFingerprints.add(fp);

    if (!activeFingerprints.has(fp)) {
      additions.push({
        id: `${timestampMs}-${i}-${fp}`,
        timestampMs,
        component: candidate.component,
        severity: candidate.severity,
        message: candidate.message,
        sessionId: candidate.sessionId,
        bootId: candidate.bootId,
      });
    }
  }

  if (additions.length === 0) {
    return { entries: prev, nextActiveFingerprints };
  }

  const combined = [...additions.reverse(), ...prev];
  const entries = combined.length > maxEntries ? combined.slice(0, maxEntries) : combined;
  return { entries, nextActiveFingerprints };
}

export function buildDiagnosticLogCsv(entries: DiagnosticLogEntry[]): string {
  const headers = ['Timestamp', 'Severity', 'Component', 'Session ID', 'Boot ID', 'Message'];
  const rows = entries.map((entry) => {
    const formatted = formatTimestamp(entry.timestampMs).full;
    const escapedMessage = `"${entry.message.replace(/"/g, '""')}"`;
    return [
      formatted,
      entry.severity.toUpperCase(),
      entry.component,
      entry.sessionId ?? '—',
      entry.bootId ?? '—',
      escapedMessage,
    ].join(',');
  });
  return [headers.join(','), ...rows].join('\n');
}
