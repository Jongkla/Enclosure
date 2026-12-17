import { useEffect, useMemo, useRef, useState } from 'react';
import { database, isFirebaseConfigured, ref, onValue } from '../firebase.js';
import { type LiveStatusData } from '../utils/telemetry';
import {
  type CameraDecodeStatus,
  type DecodedDiagnosticImage,
  type DeviceHealthData,
  type DiagnosticCaptureData,
  type DiagnosticProgressInfo,
  type HardwareCapabilities,
  type HeartbeatFreshness,
  DIAGNOSTIC_IMAGE_WAIT_TIMEOUT_MS,
  buildDiagnosticImageDataUrl,
  computeDiagnosticProgress,
  evaluateHardwareCapabilities,
  evaluateHeartbeatFreshness,
  isDiagnosticCaptureMatchingSession,
  parseDeviceHealth,
  parseDiagnosticCapture,
} from '../utils/diagnostics';

export interface UseDeviceDiagnosticsOptions {
  liveStatus: LiveStatusData | null;
  onSessionChange?: (newSessionId: string) => void;
}

export interface UseDeviceDiagnosticsResult {
  firebaseConnected: boolean;
  serverTimeOffsetMs: number;
  serverNowMs: number;
  health: DeviceHealthData | null;
  capture: DiagnosticCaptureData | null;
  decodedImage: DecodedDiagnosticImage | null;
  cameraDecodeStatus: CameraDecodeStatus;
  cameraDecodeError: string | null;
  freshness: HeartbeatFreshness;
  progress: DiagnosticProgressInfo;
  capabilities: HardwareCapabilities;
  healthError: string | null;
  captureError: string | null;
}

export function useDeviceDiagnostics({
  liveStatus,
  onSessionChange,
}: UseDeviceDiagnosticsOptions): UseDeviceDiagnosticsResult {
  const [firebaseConnected, setFirebaseConnected] = useState(false);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [localNowMs, setLocalNowMs] = useState(() => Date.now());

  const [health, setHealth] = useState<DeviceHealthData | null>(null);
  const [capture, setCapture] = useState<DiagnosticCaptureData | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);

  const [cameraDecodeStatus, setCameraDecodeStatus] = useState<CameraDecodeStatus>('idle');
  const [decodedImage, setDecodedImage] = useState<DecodedDiagnosticImage | null>(null);
  const [cameraDecodeError, setCameraDecodeError] = useState<string | null>(null);

  const onSessionChangeRef = useRef(onSessionChange);
  onSessionChangeRef.current = onSessionChange;

  const activeSessionIdRef = useRef<string | null>(null);
  const decodeGenerationRef = useRef(0);
  const lastEvaluatedCaptureKeyRef = useRef<string | null>(null);
  const imageWaitTimerRef = useRef<number | null>(null);

  const clearImageWaitTimer = () => {
    if (imageWaitTimerRef.current !== null) {
      window.clearTimeout(imageWaitTimerRef.current);
      imageWaitTimerRef.current = null;
    }
  };

  // Re-evaluate heartbeat freshness and progress interpolation once per second
  useEffect(() => {
    const timer = window.setInterval(() => {
      setLocalNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Subscribe to /.info/connected, /.info/serverTimeOffset, /device_health, and /device_diagnostic_capture
  useEffect(() => {
    if (!isFirebaseConfigured || !database) {
      return;
    }

    const db = database;

    const unsubscribeConnected = onValue(
      ref(db, '.info/connected'),
      (snapshot) => {
        setFirebaseConnected(Boolean(snapshot.val()));
      }
    );

    const unsubscribeOffset = onValue(
      ref(db, '.info/serverTimeOffset'),
      (snapshot) => {
        const rawOffset = Number(snapshot.val());
        if (Number.isFinite(rawOffset)) {
          setServerTimeOffsetMs(rawOffset);
        }
      }
    );

    const unsubscribeHealth = onValue(
      ref(db, 'device_health'),
      (snapshot) => {
        const parsed = parseDeviceHealth(snapshot.val());
        setHealthError(null);

        const prevSessionId = activeSessionIdRef.current;
        const nextSessionId = parsed?.session_id ?? null;

        if (nextSessionId !== prevSessionId) {
          activeSessionIdRef.current = nextSessionId;
          decodeGenerationRef.current += 1;
          lastEvaluatedCaptureKeyRef.current = null;
          clearImageWaitTimer();
          setDecodedImage(null);
          setCameraDecodeError(null);
          setCameraDecodeStatus(parsed ? 'pending' : 'idle');

          if (nextSessionId) {
            onSessionChangeRef.current?.(nextSessionId);
          }
        }

        setHealth(parsed);
        setLocalNowMs(Date.now());
      },
      (error) => {
        setHealthError(
          error.message || 'Permission or network error reading /device_health from Firebase RTDB.'
        );
      }
    );

    const unsubscribeCapture = onValue(
      ref(db, 'device_diagnostic_capture'),
      (snapshot) => {
        const parsed = parseDiagnosticCapture(snapshot.val());
        setCaptureError(null);
        setCapture(parsed);
      },
      (error) => {
        setCaptureError(
          error.message ||
            'Permission or network error reading /device_diagnostic_capture from Firebase RTDB.'
        );
      }
    );

    return () => {
      unsubscribeConnected();
      unsubscribeOffset();
      unsubscribeHealth();
      unsubscribeCapture();
      clearImageWaitTimer();
      decodeGenerationRef.current += 1;
    };
  }, []);

  // Verify matching current-session diagnostic JPEG via browser Image load/decode
  useEffect(() => {
    if (!isFirebaseConfigured || !health) {
      clearImageWaitTimer();
      decodeGenerationRef.current += 1;
      lastEvaluatedCaptureKeyRef.current = null;
      setDecodedImage(null);
      setCameraDecodeError(null);
      setCameraDecodeStatus('idle');
      return;
    }

    if (health.camera_upload === 'fail' || health.camera_upload === 'unverified') {
      clearImageWaitTimer();
      decodeGenerationRef.current += 1;
      lastEvaluatedCaptureKeyRef.current = null;
      setDecodedImage(null);
      setCameraDecodeError(
        health.camera_local === 'pass'
          ? 'Camera capture passed — Firebase image upload failed/not verified.'
          : 'ESP32-CAM check failed and no diagnostic image was uploaded.'
      );
      setCameraDecodeStatus('failed');
      return;
    }

    if (health.camera === 'fail' && health.camera_local === 'fail') {
      clearImageWaitTimer();
      decodeGenerationRef.current += 1;
      lastEvaluatedCaptureKeyRef.current = null;
      setDecodedImage(null);
      setCameraDecodeError('ESP32-CAM reported local camera capture or initialization failure.');
      setCameraDecodeStatus('failed');
      return;
    }

    const matchesSession = isDiagnosticCaptureMatchingSession(capture, health);

    if (matchesSession && capture) {
      const dataUrl = buildDiagnosticImageDataUrl(capture.image);
      if (!dataUrl) {
        clearImageWaitTimer();
        setDecodedImage(null);
        setCameraDecodeError('Diagnostic image payload is empty or invalid Base64.');
        setCameraDecodeStatus('failed');
        return;
      }

      const captureKey = `${health.session_id}:${capture.captured_at}:${capture.jpeg_bytes}:${capture.image.length}`;
      if (lastEvaluatedCaptureKeyRef.current === captureKey) {
        return;
      }
      lastEvaluatedCaptureKeyRef.current = captureKey;

      clearImageWaitTimer();
      const token = ++decodeGenerationRef.current;
      const expectedSessionId = health.session_id;
      const capturedAt = capture.captured_at;
      const jpegBytes = capture.jpeg_bytes;

      setCameraDecodeStatus('decoding');
      setCameraDecodeError(null);

      const img = new Image();
      let settled = false;

      const isCurrentAttempt = () =>
        !settled &&
        decodeGenerationRef.current === token &&
        activeSessionIdRef.current === expectedSessionId;

      img.onload = () => {
        const commitLoaded = () => {
          if (!isCurrentAttempt()) {
            return;
          }
          settled = true;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            setDecodedImage({
              session_id: expectedSessionId,
              captured_at: capturedAt,
              dataUrl,
              naturalWidth: img.naturalWidth,
              naturalHeight: img.naturalHeight,
              jpegBytes,
            });
            setCameraDecodeError(null);
            setCameraDecodeStatus('verified');
          } else {
            setDecodedImage(null);
            setCameraDecodeError('Diagnostic JPEG decoded with invalid zero dimensions.');
            setCameraDecodeStatus('failed');
          }
        };

        if (typeof img.decode === 'function') {
          img
            .decode()
            .then(commitLoaded)
            .catch(() => {
              if (!isCurrentAttempt()) {
                return;
              }
              settled = true;
              setDecodedImage(null);
              setCameraDecodeError('Browser failed to decode diagnostic JPEG image.');
              setCameraDecodeStatus('failed');
            });
        } else {
          commitLoaded();
        }
      };

      img.onerror = () => {
        if (!isCurrentAttempt()) {
          return;
        }
        settled = true;
        setDecodedImage(null);
        setCameraDecodeError('Browser failed to load diagnostic JPEG image.');
        setCameraDecodeStatus('failed');
      };

      img.src = dataUrl;
      return;
    }

    // No matching capture for current session yet
    lastEvaluatedCaptureKeyRef.current = null;
    decodeGenerationRef.current += 1;
    setDecodedImage(null);

    if (health.camera === 'pass' || health.camera_upload === 'pass') {
      setCameraDecodeStatus((curr) => (curr === 'failed' ? 'failed' : 'pending'));
      setCameraDecodeError((curr) => (curr && curr.includes('Timed out') ? curr : null));

      if (imageWaitTimerRef.current === null) {
        const waitSessionId = health.session_id;
        imageWaitTimerRef.current = window.setTimeout(() => {
          imageWaitTimerRef.current = null;
          if (activeSessionIdRef.current !== waitSessionId) {
            return;
          }
          setCameraDecodeStatus('failed');
          setCameraDecodeError(
            'Timed out waiting for matching current-session JPEG upload after camera pass.'
          );
        }, DIAGNOSTIC_IMAGE_WAIT_TIMEOUT_MS);
      }
    } else {
      clearImageWaitTimer();
      setCameraDecodeError(null);
      setCameraDecodeStatus('pending');
    }
  }, [health, capture]);

  const serverNowMs = localNowMs + serverTimeOffsetMs;

  const freshness = useMemo(
    () => evaluateHeartbeatFreshness(health, serverNowMs),
    [health, serverNowMs]
  );

  const progress = useMemo(
    () => computeDiagnosticProgress(health, serverNowMs, freshness.isFresh),
    [health, serverNowMs, freshness.isFresh]
  );

  const capabilities = useMemo(
    () =>
      evaluateHardwareCapabilities({
        isFirebaseConfigured,
        firebaseConnected,
        health,
        liveStatus,
        cameraDecodeStatus,
        serverNowMs,
      }),
    [firebaseConnected, health, liveStatus, cameraDecodeStatus, serverNowMs]
  );

  return {
    firebaseConnected,
    serverTimeOffsetMs,
    serverNowMs,
    health,
    capture,
    decodedImage,
    cameraDecodeStatus,
    cameraDecodeError,
    freshness,
    progress,
    capabilities,
    healthError,
    captureError,
  };
}
