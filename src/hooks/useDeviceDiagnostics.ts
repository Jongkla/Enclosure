import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  database,
  isFirebaseConfigured,
  ref,
  onValue,
  update,
  serverTimestamp,
} from '../firebase.js';
import { type LiveStatusData } from '../utils/telemetry';
import {
  type BrowserHandshakeState,
  type CameraDecodeStatus,
  type DecodedDiagnosticImage,
  type DeviceHealthData,
  type DiagnosticCaptureData,
  type DiagnosticProgressInfo,
  type HardwareCapabilities,
  type HeartbeatFreshness,
  DIAGNOSTIC_IMAGE_WAIT_TIMEOUT_MS,
  HEARTBEAT_FRESH_MS,
  WEBSITE_HANDSHAKE_INTERVAL_MS,
  WEBSITE_HANDSHAKE_TIMEOUT_MS,
  buildDiagnosticImageDataUrl,
  computeDiagnosticProgress,
  createDefaultHandshakeState,
  evaluateHardwareCapabilities,
  evaluateHeartbeatFreshness,
  isDiagnosticCaptureMatchingSession,
  parseDeviceHealth,
  parseDiagnosticCapture,
} from '../utils/diagnostics';
import {
  type SerialBufferState,
  appendSerialSnapshot,
  buildSerialExportText,
  clearSerialBuffer,
  createSerialBufferState,
  setSerialPaused,
} from '../utils/serialMonitor';

const LEASE_CHANNEL_NAME = 'enclosureguard_handshake_lease';
const LEASE_STORAGE_KEY = 'enclosureguard_handshake_lease_v1';
const LEASE_TTL_MS = 12000;
const LEASE_HEARTBEAT_MS = 4000;

function generateUniqueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `eg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

interface InflightHandshakeTest {
  id: string;
  sessionId: string;
  startedAtPerfMs: number;
  startedAtEpochMs: number;
  phase: 'probing' | 'acking';
  rttMs: number | null;
  ackedCameraCaptureId: string | null;
}

export interface UseDeviceDiagnosticsOptions {
  liveStatus: LiveStatusData | null;
  onSessionChange?: (newSessionId: string) => void;
  hasPendingManualCapture?: boolean;
  hasPendingCameraConfig?: boolean;
  hasUnsavedCameraDraft?: boolean;
  cameraDraftValid?: boolean;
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
  handshake: BrowserHandshakeState;
  capabilities: HardwareCapabilities;
  healthError: string | null;
  captureError: string | null;
  serialBuffer: SerialBufferState;
  autoScrollSerial: boolean;
  setAutoScrollSerial: (next: boolean) => void;
  toggleSerialPause: () => void;
  clearSerialLogs: () => void;
  exportSerialText: () => string;
}

export function useDeviceDiagnostics({
  liveStatus,
  onSessionChange,
  hasPendingManualCapture = false,
  hasPendingCameraConfig = false,
  hasUnsavedCameraDraft = false,
  cameraDraftValid = true,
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

  const [isVisible, setIsVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  );
  const [isLeaderTab, setIsLeaderTab] = useState(false);
  const [handshake, setHandshake] = useState<BrowserHandshakeState>(() =>
    createDefaultHandshakeState(false)
  );
  const [handshakeTick, setHandshakeTick] = useState(0);

  const [serialBuffer, setSerialBuffer] = useState<SerialBufferState>(() =>
    createSerialBufferState()
  );
  const [autoScrollSerial, setAutoScrollSerial] = useState(true);

  const tabIdRef = useRef<string>(generateUniqueId());
  const onSessionChangeRef = useRef(onSessionChange);
  onSessionChangeRef.current = onSessionChange;

  const activeSessionIdRef = useRef<string | null>(null);
  const activeCaptureIdRef = useRef<string | null>(null);
  const decodeGenerationRef = useRef(0);
  const lastEvaluatedCaptureKeyRef = useRef<string | null>(null);
  const verifiedCaptureCacheRef = useRef<{
    sessionId: string;
    captureId: string | null;
    image: DecodedDiagnosticImage;
  } | null>(null);
  const imageWaitTimerRef = useRef<number | null>(null);

  const firebaseConnectedRef = useRef(firebaseConnected);
  firebaseConnectedRef.current = firebaseConnected;
  const serverTimeOffsetRef = useRef(serverTimeOffsetMs);
  serverTimeOffsetRef.current = serverTimeOffsetMs;
  const healthRef = useRef<DeviceHealthData | null>(health);
  healthRef.current = health;
  const isLeaderTabRef = useRef(isLeaderTab);
  isLeaderTabRef.current = isLeaderTab;

  const inflightTestRef = useRef<InflightHandshakeTest | null>(null);
  const sentAckIdsRef = useRef<Set<string>>(new Set());
  const nextProbeAfterMsRef = useRef<number>(0);
  const lastAckedCameraCaptureKeyRef = useRef<string | null>(null);

  const clearImageWaitTimer = () => {
    if (imageWaitTimerRef.current !== null) {
      window.clearTimeout(imageWaitTimerRef.current);
      imageWaitTimerRef.current = null;
    }
  };

  // 1-second timer for live heartbeat age, uptime estimation, and handshake timeouts
  useEffect(() => {
    const timer = window.setInterval(() => {
      setLocalNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Track tab visibility
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => {
      setIsVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  // Foreground tab lease coordination (BroadcastChannel + localStorage fallback; no RTDB onDisconnect writes)
  useEffect(() => {
    if (typeof window === 'undefined' || !isFirebaseConfigured) {
      setIsLeaderTab(false);
      return;
    }

    const tabId = tabIdRef.current;
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(LEASE_CHANNEL_NAME);
      } catch {
        channel = null;
      }
    }

    const readLease = (): { tabId: string; updatedAtMs: number } | null => {
      try {
        const raw = window.localStorage.getItem(LEASE_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { tabId?: unknown; updatedAtMs?: unknown };
        if (typeof parsed.tabId === 'string' && typeof parsed.updatedAtMs === 'number') {
          return { tabId: parsed.tabId, updatedAtMs: parsed.updatedAtMs };
        }
        return null;
      } catch {
        return null;
      }
    };

    const writeLease = (ownerTabId: string) => {
      try {
        window.localStorage.setItem(
          LEASE_STORAGE_KEY,
          JSON.stringify({ tabId: ownerTabId, updatedAtMs: Date.now() })
        );
      } catch {
        // Ignore storage restrictions
      }
    };

    const releaseLease = () => {
      try {
        const current = readLease();
        if (current && current.tabId === tabId) {
          window.localStorage.removeItem(LEASE_STORAGE_KEY);
          channel?.postMessage({ type: 'released', tabId });
        }
      } catch {
        // Ignore storage errors
      }
      setIsLeaderTab(false);
    };

    const tryAcquireOrRenew = () => {
      if (!isVisible || !firebaseConnected) {
        releaseLease();
        return;
      }
      const now = Date.now();
      const existing = readLease();
      const expired = !existing || now - existing.updatedAtMs > LEASE_TTL_MS;
      if (expired || existing.tabId === tabId) {
        writeLease(tabId);
        channel?.postMessage({ type: 'claimed', tabId, updatedAtMs: now });
        setIsLeaderTab(true);
      } else {
        setIsLeaderTab(false);
      }
    };

    tryAcquireOrRenew();

    const renewTimer = window.setInterval(tryAcquireOrRenew, LEASE_HEARTBEAT_MS);

    const handleStorage = (e: StorageEvent) => {
      if (e.key === LEASE_STORAGE_KEY) {
        tryAcquireOrRenew();
      }
    };

    const handleChannelMessage = () => {
      tryAcquireOrRenew();
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('pagehide', releaseLease);
    window.addEventListener('beforeunload', releaseLease);
    channel?.addEventListener('message', handleChannelMessage);

    return () => {
      window.clearInterval(renewTimer);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('pagehide', releaseLease);
      window.removeEventListener('beforeunload', releaseLease);
      channel?.removeEventListener('message', handleChannelMessage);
      channel?.close();
      releaseLease();
    };
  }, [isVisible, firebaseConnected]);

  // Sync leader flag into exposed handshake state and cancel any inflight local test on lease loss
  useEffect(() => {
    if (!isLeaderTab) {
      inflightTestRef.current = null;
      setHandshake((prev) => ({
        ...prev,
        isLeaderTab: false,
        currentTestId: null,
        status: prev.confirmedTestId ? prev.status : 'idle',
      }));
    } else {
      setHandshake((prev) => ({
        ...prev,
        isLeaderTab: true,
      }));
      setHandshakeTick((t) => t + 1);
    }
  }, [isLeaderTab]);

  // Subscribe to /.info/connected, /.info/serverTimeOffset, /device_health, and /device_diagnostic_capture
  useEffect(() => {
    if (!isFirebaseConfigured || !database) {
      return;
    }

    const db = database;

    const unsubscribeConnected = onValue(
      ref(db, '.info/connected'),
      (snapshot) => {
        const connected = Boolean(snapshot.val());
        setFirebaseConnected(connected);
        if (!connected) {
          inflightTestRef.current = null;
        }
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
        const prevCaptureId = activeCaptureIdRef.current;
        const nextCaptureId = parsed?.camera_capture_id ?? null;

        if (nextSessionId !== prevSessionId) {
          activeSessionIdRef.current = nextSessionId;
          activeCaptureIdRef.current = nextCaptureId;
          decodeGenerationRef.current += 1;
          lastEvaluatedCaptureKeyRef.current = null;
          verifiedCaptureCacheRef.current = null;
          inflightTestRef.current = null;
          sentAckIdsRef.current.clear();
          nextProbeAfterMsRef.current = 0;
          lastAckedCameraCaptureKeyRef.current = null;
          clearImageWaitTimer();
          setDecodedImage(null);
          setCameraDecodeError(null);
          setCameraDecodeStatus(parsed ? 'pending' : 'idle');
          setHandshake((prev) => ({
            ...createDefaultHandshakeState(prev.isLeaderTab),
          }));

          if (nextSessionId) {
            onSessionChangeRef.current?.(nextSessionId);
          }
        } else if (nextCaptureId !== prevCaptureId) {
          // Camera retried diagnostic capture with a new capture_id inside the same session
          activeCaptureIdRef.current = nextCaptureId;
          lastEvaluatedCaptureKeyRef.current = null;
          verifiedCaptureCacheRef.current = null;
          clearImageWaitTimer();
        }

        if (parsed?.serial_tail) {
          setSerialBuffer((prev) =>
            appendSerialSnapshot(
              prev,
              parsed.serial_tail,
              parsed.heartbeat_at,
              parsed.uptime_ms ?? 0
            )
          );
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

  // Verify matching current-session diagnostic JPEG via browser Image load/decode with (session_id, capture_id) cache
  useEffect(() => {
    if (!isFirebaseConfigured || !health) {
      clearImageWaitTimer();
      decodeGenerationRef.current += 1;
      lastEvaluatedCaptureKeyRef.current = null;
      verifiedCaptureCacheRef.current = null;
      setDecodedImage(null);
      setCameraDecodeError(null);
      setCameraDecodeStatus('idle');
      return;
    }

    if (health.camera_upload === 'fail' || health.camera_upload === 'unverified') {
      clearImageWaitTimer();
      decodeGenerationRef.current += 1;
      lastEvaluatedCaptureKeyRef.current = null;
      verifiedCaptureCacheRef.current = null;
      setDecodedImage(null);
      setCameraDecodeError(
        health.camera_local === 'pass'
          ? 'Camera capture passed; image transfer/reception unverified or failed.'
          : 'ESP32-CAM local capture check failed.'
      );
      setCameraDecodeStatus('failed');
      return;
    }

    if (health.camera_local === 'fail' && health.camera === 'fail') {
      clearImageWaitTimer();
      decodeGenerationRef.current += 1;
      lastEvaluatedCaptureKeyRef.current = null;
      verifiedCaptureCacheRef.current = null;
      setDecodedImage(null);
      setCameraDecodeError('ESP32-CAM reported local camera capture or initialization failure.');
      setCameraDecodeStatus('failed');
      return;
    }

    const matchesSession = isDiagnosticCaptureMatchingSession(capture, health);

    if (matchesSession && capture) {
      // Serve immediately from verified (session_id, capture_id) cache to avoid re-decoding identical verified JPEGs every heartbeat
      const cached = verifiedCaptureCacheRef.current;
      if (
        cached &&
        cached.sessionId === health.session_id &&
        cached.captureId === capture.capture_id
      ) {
        clearImageWaitTimer();
        setDecodedImage(cached.image);
        setCameraDecodeError(null);
        setCameraDecodeStatus('verified');
        return;
      }

      const dataUrl = buildDiagnosticImageDataUrl(capture.image);
      if (!dataUrl) {
        clearImageWaitTimer();
        setDecodedImage(null);
        setCameraDecodeError('Diagnostic image payload is empty or invalid Base64.');
        setCameraDecodeStatus('failed');
        return;
      }

      const captureKey = `${health.session_id}:${capture.capture_id ?? 'none'}:${capture.captured_at}:${capture.jpeg_bytes}:${capture.image.length}`;
      if (lastEvaluatedCaptureKeyRef.current === captureKey) {
        return;
      }
      lastEvaluatedCaptureKeyRef.current = captureKey;

      clearImageWaitTimer();
      const token = ++decodeGenerationRef.current;
      const expectedSessionId = health.session_id;
      const expectedCaptureId = capture.capture_id;
      const capturedAt = capture.captured_at;
      const jpegBytes = capture.jpeg_bytes;

      setCameraDecodeStatus('decoding');
      setCameraDecodeError(null);

      const img = new Image();
      let settled = false;

      const isCurrentAttempt = () =>
        !settled &&
        decodeGenerationRef.current === token &&
        activeSessionIdRef.current === expectedSessionId &&
        activeCaptureIdRef.current === health.camera_capture_id;

      img.onload = () => {
        const commitLoaded = () => {
          if (!isCurrentAttempt()) {
            return;
          }
          settled = true;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            const verifiedImg: DecodedDiagnosticImage = {
              session_id: expectedSessionId,
              capture_id: expectedCaptureId,
              captured_at: capturedAt,
              dataUrl,
              naturalWidth: img.naturalWidth,
              naturalHeight: img.naturalHeight,
              jpegBytes,
            };
            verifiedCaptureCacheRef.current = {
              sessionId: expectedSessionId,
              captureId: expectedCaptureId,
              image: verifiedImg,
            };
            setDecodedImage(verifiedImg);
            setCameraDecodeError(null);
            setCameraDecodeStatus('verified');
            setHandshakeTick((t) => t + 1);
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

    // No matching capture for current session / capture_id yet
    lastEvaluatedCaptureKeyRef.current = null;
    decodeGenerationRef.current += 1;
    setDecodedImage(null);

    if (health.camera_upload === 'pass') {
      setCameraDecodeStatus((curr) => (curr === 'failed' ? 'failed' : 'pending'));
      setCameraDecodeError((curr) => (curr && curr.includes('Timed out') ? curr : null));

      if (imageWaitTimerRef.current === null) {
        const waitSessionId = health.session_id;
        const waitCaptureId = health.camera_capture_id;
        imageWaitTimerRef.current = window.setTimeout(() => {
          imageWaitTimerRef.current = null;
          if (
            activeSessionIdRef.current !== waitSessionId ||
            activeCaptureIdRef.current !== waitCaptureId
          ) {
            return;
          }
          setCameraDecodeStatus('failed');
          setCameraDecodeError(
            'Timed out waiting for matching current-session JPEG capture after upload pass.'
          );
        }, DIAGNOSTIC_IMAGE_WAIT_TIMEOUT_MS);
      }
    } else {
      clearImageWaitTimer();
      setCameraDecodeError(null);
      setCameraDecodeStatus('pending');
    }
  }, [health, capture]);

  // End-to-end website communication handshake controller (runs app-wide in active leader tab)
  useEffect(() => {
    if (!isFirebaseConfigured || !database) {
      return;
    }
    const db = database;
    const currentHealth = health;
    const nowPerf = performance.now();
    const nowEpoch = Date.now();
    const serverNow = nowEpoch + serverTimeOffsetMs;

    if (!firebaseConnected || !isLeaderTab || !currentHealth || !currentHealth.isOptimizedFirmware) {
      return;
    }

    const heartbeatFreshness = evaluateHeartbeatFreshness(
      currentHealth,
      serverNow,
      HEARTBEAT_FRESH_MS
    );

    if (!heartbeatFreshness.isFresh) {
      return;
    }

    const inflight = inflightTestRef.current;
    const verifiedCapKey =
      cameraDecodeStatus === 'verified' &&
      decodedImage &&
      decodedImage.session_id === currentHealth.session_id &&
      decodedImage.capture_id
        ? `${decodedImage.session_id}:${decodedImage.capture_id}`
        : null;
    const verifiedCaptureIdForAck =
      verifiedCapKey && decodedImage?.capture_id ? decodedImage.capture_id : null;

    if (inflight) {
      // Cancel cleanly if session changed
      if (inflight.sessionId !== currentHealth.session_id) {
        inflightTestRef.current = null;
        return;
      }

      // Check 30s handshake timeout
      if (nowEpoch - inflight.startedAtEpochMs > WEBSITE_HANDSHAKE_TIMEOUT_MS) {
        inflightTestRef.current = null;
        nextProbeAfterMsRef.current = nowEpoch + 1000;
        setHandshake((prev) => ({
          ...prev,
          status: 'timed_out',
          currentTestId: null,
          lastError: 'Website communication handshake timed out after 30s — retrying.',
        }));
        return;
      }

      // Step D: Check for ESP32 confirmation of our website_ack
      if (
        inflight.phase === 'acking' &&
        currentHealth.website_ack_id === inflight.id &&
        currentHealth.website_state === 'connected'
      ) {
        const confirmedId = inflight.id;
        const confirmedSession = inflight.sessionId;
        const measuredRtt = inflight.rttMs;
        if (inflight.ackedCameraCaptureId) {
          lastAckedCameraCaptureKeyRef.current = `${confirmedSession}:${inflight.ackedCameraCaptureId}`;
        }
        inflightTestRef.current = null;
        nextProbeAfterMsRef.current = nowEpoch + WEBSITE_HANDSHAKE_INTERVAL_MS;
        setHandshake((prev) => ({
          ...prev,
          status: 'connected',
          isLeaderTab: true,
          currentTestId: null,
          confirmedTestId: confirmedId,
          confirmedSessionId: confirmedSession,
          confirmedAtServerMs: nowEpoch + serverTimeOffsetRef.current,
          rttMs: measuredRtt ?? prev.rttMs,
          lastError: null,
        }));
        return;
      }

      // Step B -> C: Check if ESP32 echoed our inflight probe ID
      if (inflight.phase === 'probing' && currentHealth.website_echo_id === inflight.id) {
        const rttMs = Math.round(nowPerf - inflight.startedAtPerfMs);
        if (!Number.isFinite(rttMs) || rttMs < 0 || rttMs > WEBSITE_HANDSHAKE_TIMEOUT_MS) {
          inflightTestRef.current = null;
          nextProbeAfterMsRef.current = nowEpoch + 1000;
          setHandshake((prev) => ({
            ...prev,
            status: 'timed_out',
            currentTestId: null,
            lastError: 'Rejected out-of-range website handshake RTT — retrying.',
          }));
          return;
        }

        if (sentAckIdsRef.current.has(inflight.id)) {
          return;
        }
        sentAckIdsRef.current.add(inflight.id);
        inflight.phase = 'acking';
        inflight.rttMs = rttMs;
        inflight.ackedCameraCaptureId = verifiedCaptureIdForAck;

        setHandshake((prev) => ({
          ...prev,
          status: 'acking',
          rttMs,
        }));

        const ackPayload: Record<string, unknown> = {
          id: inflight.id,
          session_id: inflight.sessionId,
          rtt_ms: rttMs,
          received_at: serverTimestamp(),
        };
        if (verifiedCaptureIdForAck) {
          ackPayload.camera_capture_id = verifiedCaptureIdForAck;
        }

        const expectedId = inflight.id;
        void update(ref(db, 'device_control'), { website_ack: ackPayload }).catch(() => {
          // Only allow retrying ack write for this ID if Firebase write failed
          if (inflightTestRef.current?.id === expectedId) {
            sentAckIdsRef.current.delete(expectedId);
            inflightTestRef.current.phase = 'probing';
          }
        });
      }
      return;
    }

    // No inflight test: check if we should start a new Step A probe
    const needsCaptureAck = Boolean(
      verifiedCapKey &&
        !currentHealth.camera_received &&
        lastAckedCameraCaptureKeyRef.current !== verifiedCapKey
    );
    const notYetConfirmedThisSession =
      handshake.confirmedSessionId !== currentHealth.session_id;

    if (!notYetConfirmedThisSession && !needsCaptureAck && nowEpoch < nextProbeAfterMsRef.current) {
      return;
    }

    const testId = generateUniqueId();
    const newTest: InflightHandshakeTest = {
      id: testId,
      sessionId: currentHealth.session_id,
      startedAtPerfMs: performance.now(),
      startedAtEpochMs: nowEpoch,
      phase: 'probing',
      rttMs: null,
      ackedCameraCaptureId: null,
    };
    inflightTestRef.current = newTest;
    nextProbeAfterMsRef.current = nowEpoch + WEBSITE_HANDSHAKE_INTERVAL_MS;

    setHandshake((prev) => ({
      ...prev,
      isLeaderTab: true,
      currentTestId: testId,
      status: prev.confirmedSessionId === currentHealth.session_id ? prev.status : 'probing',
    }));

    void update(ref(db, 'device_control'), {
      website_probe: {
        id: testId,
        session_id: currentHealth.session_id,
        sent_at: serverTimestamp(),
      },
    }).catch((err) => {
      if (inflightTestRef.current?.id === testId) {
        inflightTestRef.current = null;
        nextProbeAfterMsRef.current = Date.now() + 2000;
        setHandshake((prev) => ({
          ...prev,
          status: 'unverified',
          currentTestId: null,
          lastError:
            err instanceof Error ? err.message : 'Failed to write website_probe to Firebase.',
        }));
      }
    });
  }, [
    firebaseConnected,
    isLeaderTab,
    health,
    cameraDecodeStatus,
    decodedImage,
    serverTimeOffsetMs,
    localNowMs,
    handshake.confirmedSessionId,
    handshakeTick,
  ]);

  const serverNowMs = localNowMs + serverTimeOffsetMs;

  const freshness = useMemo(
    () => evaluateHeartbeatFreshness(health, serverNowMs, HEARTBEAT_FRESH_MS),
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
        handshake,
        hasPendingManualCapture,
        hasPendingCameraConfig,
        hasUnsavedCameraDraft,
        cameraDraftValid,
      }),
    [
      firebaseConnected,
      health,
      liveStatus,
      cameraDecodeStatus,
      serverNowMs,
      handshake,
      hasPendingManualCapture,
      hasPendingCameraConfig,
      hasUnsavedCameraDraft,
      cameraDraftValid,
    ]
  );

  const toggleSerialPause = useCallback(() => {
    setSerialBuffer((prev) => setSerialPaused(prev, !prev.paused));
  }, []);

  const clearSerialLogs = useCallback(() => {
    setSerialBuffer((prev) => clearSerialBuffer(prev, healthRef.current?.serial_tail ?? null));
  }, []);

  const exportSerialText = useCallback(() => {
    return buildSerialExportText(serialBuffer.lines, {
      sessionId: healthRef.current?.session_id ?? null,
      bootId: healthRef.current?.boot_id ?? serialBuffer.lastBootId,
      exportedAtMs: Date.now() + serverTimeOffsetRef.current,
    });
  }, [serialBuffer.lines, serialBuffer.lastBootId]);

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
    handshake,
    capabilities,
    healthError,
    captureError,
    serialBuffer,
    autoScrollSerial,
    setAutoScrollSerial,
    toggleSerialPause,
    clearSerialLogs,
    exportSerialText,
  };
}
