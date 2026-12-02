/*
 * EnclosureGuard IoT Monitor - Corrected ESP32-CAM Firmware
 * Hardware:
 *   - AI-Thinker ESP32-CAM (OV2640, PSRAM)
 *   - Flash LED: GPIO 4
 *   - RCWL-0516 Microwave Motion Sensor OUT: GPIO 13
 *   - INA219 I2C: SDA = GPIO 14, SCL = GPIO 15 (microSD slot unused)
 *
 * Libraries required (Arduino Library Manager):
 *   - Adafruit INA219 (by Adafruit)
 *   - Standard ESP32 Arduino Core (>= 2.0.x / 3.x) built-in libraries:
 *     WiFi, WiFiClientSecure, HTTPClient, Wire, esp_camera, mbedtls/base64
 *
 * Board settings in Arduino IDE:
 *   - Board: AI Thinker ESP32-CAM
 *   - PSRAM: Enabled
 *   - Partition Scheme: Huge APP (3MB No OTA / 1MB SPIFFS)
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <Adafruit_INA219.h>
#include <time.h>
#include "esp_camera.h"
#include "esp_heap_caps.h"
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"
#include "mbedtls/base64.h"

// ==================== USER CONFIGURATION ====================
const char* WIFI_SSID = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

// Firebase Realtime Database host URL (no trailing slash)
const char* FIREBASE_DB_URL = "https://enclosure-monitor-default-rtdb.asia-southeast1.firebasedatabase.app";

// Optional Firebase Database Secret or short-lived ID token if rules require auth != null.
// Leave empty ("") only during open/scoped development rules testing.
const char* FIREBASE_AUTH_TOKEN = "";

// ==================== HARDWARE PIN DEFINITIONS ====================
// Preserve exact project pin assignments (microSD interface unused)
#define FLASH_LED_PIN       4
#define RCWL_MOTION_PIN     13
#define INA219_SDA_PIN      14
#define INA219_SCL_PIN      15

// AI-Thinker ESP32-CAM OV2640 Pin Map
#define PWDN_GPIO_NUM       32
#define RESET_GPIO_NUM      -1
#define XCLK_GPIO_NUM       0
#define SIOD_GPIO_NUM       26
#define SIOC_GPIO_NUM       27
#define Y9_GPIO_NUM         35
#define Y8_GPIO_NUM         34
#define Y7_GPIO_NUM         39
#define Y6_GPIO_NUM         36
#define Y5_GPIO_NUM         21
#define Y4_GPIO_NUM         19
#define Y3_GPIO_NUM         18
#define Y2_GPIO_NUM         5
#define VSYNC_GPIO_NUM      25
#define HREF_GPIO_NUM       23
#define PCLK_GPIO_NUM       22

// ==================== TIMING & THRESHOLDS ====================
const unsigned long CONTROL_POLL_INTERVAL_MS      = 1500UL;    // Poll /device_control every 1.5s
const unsigned long LIVE_STATUS_INTERVAL_MS       = 2000UL;    // Publish /live_status every 2.0s
const unsigned long SCHEDULED_CAPTURE_INTERVAL_MS = 300000UL;  // Scheduled check every 5 min
const unsigned long MOTION_COOLDOWN_MS            = 15000UL;   // Min 15s between motion uploads
const unsigned long WIFI_RECONNECT_INTERVAL_MS    = 10000UL;

const int   INA219_SAMPLES_PER_READ  = 10;
const int   CALIBRATION_SAMPLE_COUNT = 5;
const float MIN_VALID_VOLTAGE_V      = 0.05f;
const float MIN_VALID_CURRENT_MA     = 1.0f;   // Prevents V/I division by zero / open-circuit noise
const float MIN_VALID_RESISTANCE_OHM = 0.01f;
const float MAX_VALID_RESISTANCE_OHM = 100.0f;
const size_t MAX_JPEG_BYTES          = 65536;  // 64 KB cap for reliable RTDB Base64 upload

// ==================== GLOBAL STATE ====================
Adafruit_INA219 ina219;
WiFiClientSecure secureClient;

bool cameraInitialized = false;
bool ina219Initialized = false;
bool captureInProgress = false;
bool flashState = false;

bool hasBaseline = false;
float baselineOhms = 0.0f;

bool probeConnected = false;
float currentResistanceOhms = 0.0f;
float lastValidResistanceOhms = 0.0f;
bool hasValidResistanceHistory = false;
float currentDriftPct = 0.0f;

bool motionActive = false;
bool lastMotionPinState = false;

unsigned long lastControlPollMs = 0;
unsigned long lastLiveStatusMs = 0;
unsigned long lastScheduledCaptureMs = 0;
unsigned long lastMotionCaptureMs = 0;
unsigned long lastWifiAttemptMs = 0;

// ==================== DIAGNOSTIC HELPERS ====================
void printHeapDiagnostics(const char* context) {
  Serial.printf("[HEAP:%s] Free=%u bytes | MinFree=%u bytes | FreePSRAM=%u bytes\n",
                context,
                ESP.getFreeHeap(),
                ESP.getMinFreeHeap(),
                psramFound() ? ESP.getFreePsram() : 0);
}

unsigned long getUnixTimestamp() {
  time_t now = time(nullptr);
  if (now > 1700000000) {
    return static_cast<unsigned long>(now);
  }
  return 0;
}

String buildFirebaseUrl(const char* path) {
  String url = String(FIREBASE_DB_URL) + String(path) + ".json";
  if (strlen(FIREBASE_AUTH_TOKEN) > 0) {
    url += "?auth=" + String(FIREBASE_AUTH_TOKEN);
  }
  return url;
}

// ==================== CAMERA INITIALIZATION & CAPTURE ====================
bool initCamera() {
  Serial.println("[CAM] Checking PSRAM availability...");
  if (psramFound()) {
    Serial.printf("[CAM] PSRAM detected: %u bytes total, %u bytes free\n",
                  ESP.getPsramSize(), ESP.getFreePsram());
  } else {
    Serial.println("[CAM] WARNING: PSRAM not detected; using DRAM fallback");
  }

  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer   = LEDC_TIMER_0;
  config.pin_d0       = Y2_GPIO_NUM;
  config.pin_d1       = Y3_GPIO_NUM;
  config.pin_d2       = Y4_GPIO_NUM;
  config.pin_d3       = Y5_GPIO_NUM;
  config.pin_d4       = Y6_GPIO_NUM;
  config.pin_d5       = Y7_GPIO_NUM;
  config.pin_d6       = Y8_GPIO_NUM;
  config.pin_d7       = Y9_GPIO_NUM;
  config.pin_xclk     = XCLK_GPIO_NUM;
  config.pin_pclk     = PCLK_GPIO_NUM;
  config.pin_vsync    = VSYNC_GPIO_NUM;
  config.pin_href     = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn     = PWDN_GPIO_NUM;
  config.pin_reset    = RESET_GPIO_NUM;

  // Stable configuration to prevent FB-OVF frame buffer overflow
  config.xclk_freq_hz = 8000000;        // 8 MHz XCLK lowers DMA bus pressure
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size   = FRAMESIZE_QVGA; // 320x240 reliable size for RTDB + heap
  config.jpeg_quality = 20;             // Balanced quality/size (~6-14 KB)
  config.fb_count     = 1;
  config.fb_location  = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
  config.grab_mode    = CAMERA_GRAB_LATEST;

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("[CAM] ERROR: esp_camera_init failed with code 0x%x\n", err);
    return false;
  }

  sensor_t* s = esp_camera_sensor_get();
  if (s != nullptr) {
    s->set_framesize(s, FRAMESIZE_QVGA);
    s->set_quality(s, 20);
  }

  // Discard initial warm-up frame so first capture is fresh
  camera_fb_t* warmup = esp_camera_fb_get();
  if (warmup != nullptr) {
    esp_camera_fb_return(warmup);
  }

  Serial.println("[CAM] OV2640 initialized successfully (QVGA, Q=20, 8MHz XCLK, GRAB_LATEST)");
  return true;
}

// ==================== INA219 MEASUREMENT & DRIFT ====================
bool readSensorResistance(float& outResistanceOhms) {
  if (!ina219Initialized) {
    probeConnected = false;
    Serial.println("[INA219] ERROR: Sensor not initialized");
    return false;
  }

  double sumResistance = 0.0;
  int validCount = 0;

  for (int i = 0; i < INA219_SAMPLES_PER_READ; i++) {
    float busVoltageV = ina219.getBusVoltage_V();
    float shuntVoltageMV = ina219.getShuntVoltage_mV();
    float currentMA = ina219.getCurrent_mA();
    float loadVoltageV = busVoltageV + (shuntVoltageMV / 1000.0f);

    if (!isnan(loadVoltageV) && !isnan(currentMA) &&
        loadVoltageV >= MIN_VALID_VOLTAGE_V &&
        currentMA >= MIN_VALID_CURRENT_MA) {
      float currentA = currentMA / 1000.0f;
      float r = loadVoltageV / currentA;
      if (isfinite(r) && r >= MIN_VALID_RESISTANCE_OHM && r <= MAX_VALID_RESISTANCE_OHM) {
        sumResistance += static_cast<double>(r);
        validCount++;
      }
    }
    delay(10);
  }

  if (validCount < 3) {
    probeConnected = false;
    currentDriftPct = 0.0f;
    Serial.printf("[INA219] Probe Disconnected / Invalid reading (valid samples=%d/%d)\n",
                  validCount, INA219_SAMPLES_PER_READ);
    return false;
  }

  outResistanceOhms = static_cast<float>(sumResistance / validCount);
  currentResistanceOhms = outResistanceOhms;
  lastValidResistanceOhms = outResistanceOhms;
  hasValidResistanceHistory = true;
  probeConnected = true;

  if (hasBaseline && baselineOhms > 0.0f) {
    float rawDrift = ((outResistanceOhms - baselineOhms) / baselineOhms) * 100.0f;
    currentDriftPct = (rawDrift > 0.0f) ? rawDrift : 0.0f;
  } else {
    currentDriftPct = 0.0f;
  }

  Serial.printf("[INA219] R=%.4f Ohm | R0=%s | Drift=%.2f%%\n",
                currentResistanceOhms,
                hasBaseline ? String(baselineOhms, 4).c_str() : "UNSET",
                currentDriftPct);
  return true;
}

// ==================== FIREBASE HTTP CLIENT HELPERS ====================
bool firebaseRequest(const char* method, const char* path, const String& payload, String& responseOut) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[FIREBASE] Skipped request: Wi-Fi disconnected");
    return false;
  }

  HTTPClient http;
  String url = buildFirebaseUrl(path);
  if (!http.begin(secureClient, url)) {
    Serial.printf("[FIREBASE] http.begin failed for %s\n", path);
    return false;
  }

  http.setTimeout(8000);
  http.addHeader("Content-Type", "application/json");

  int httpCode = -1;
  if (strcmp(method, "GET") == 0) {
    httpCode = http.GET();
  } else if (strcmp(method, "PUT") == 0) {
    httpCode = http.PUT(payload);
  } else if (strcmp(method, "PATCH") == 0) {
    httpCode = http.PATCH(payload);
  } else if (strcmp(method, "POST") == 0) {
    httpCode = http.POST(payload);
  }

  responseOut = (httpCode > 0) ? http.getString() : "";
  http.end();

  bool success = (httpCode >= 200 && httpCode < 300);
  if (!success) {
    Serial.printf("[FIREBASE] %s %s FAILED -> HTTP %d (%s)\n",
                  method, path, httpCode, responseOut.c_str());
  }
  return success;
}

bool extractJsonBool(const String& json, const char* key, bool defaultVal) {
  String pattern = String("\"") + key + "\":";
  int idx = json.indexOf(pattern);
  if (idx < 0) return defaultVal;
  int valStart = idx + pattern.length();
  while (valStart < (int)json.length() && json[valStart] == ' ') valStart++;
  if (json.startsWith("true", valStart)) return true;
  if (json.startsWith("false", valStart)) return false;
  return defaultVal;
}

bool acknowledgeControlKey(const char* key, bool value) {
  String resp;
  String body = String("{\"") + key + "\":" + (value ? "true" : "false") + "}";
  bool ok = firebaseRequest("PATCH", "/device_control", body, resp);
  if (ok) {
    Serial.printf("[CMD] Acknowledged /device_control/%s = %s\n", key, value ? "true" : "false");
  }
  return ok;
}

// ==================== FIREBASE TELEMETRY & CONFIG OPERATIONS ====================
void loadBaselineFromFirebase() {
  String resp;
  if (!firebaseRequest("GET", "/device_config/baseline_ohms", "", resp)) {
    Serial.println("[CONFIG] Could not fetch /device_config/baseline_ohms from Firebase");
    return;
  }

  resp.trim();
  if (resp == "null" || resp.length() == 0) {
    hasBaseline = false;
    baselineOhms = 0.0f;
    Serial.println("[CONFIG] System is NOT calibrated yet (/device_config/baseline_ohms is null)");
    return;
  }

  float parsed = resp.toFloat();
  if (isfinite(parsed) && parsed > 0.0f) {
    baselineOhms = parsed;
    hasBaseline = true;
    Serial.printf("[CONFIG] Loaded persisted baseline R0 = %.4f Ohm\n", baselineOhms);
  } else {
    hasBaseline = false;
    baselineOhms = 0.0f;
    Serial.printf("[CONFIG] Invalid baseline value in Firebase: %s\n", resp.c_str());
  }
}

bool publishLiveStatus() {
  unsigned long ts = getUnixTimestamp();
  if (ts == 0) {
    Serial.println("[LIVE] Skipped /live_status publish: NTP time not synced yet");
    return false;
  }

  String json = "{";
  json += "\"timestamp\":" + String(ts) + ",";
  if (probeConnected) {
    json += "\"resistance_ohms\":" + String(currentResistanceOhms, 4) + ",";
  } else {
    json += "\"resistance_ohms\":null,";
  }
  if (hasBaseline && baselineOhms > 0.0f) {
    json += "\"baseline_ohms\":" + String(baselineOhms, 4) + ",";
  } else {
    json += "\"baseline_ohms\":null,";
  }
  if (probeConnected && hasBaseline && baselineOhms > 0.0f) {
    json += "\"corrosion_drift_pct\":" + String(currentDriftPct, 2) + ",";
  } else {
    json += "\"corrosion_drift_pct\":null,";
  }
  json += "\"probe_connected\":" + String(probeConnected ? "true" : "false") + ",";
  json += "\"motion\":" + String(motionActive ? "true" : "false") + ",";
  json += "\"device_online\":true";
  json += "}";

  String resp;
  bool ok = firebaseRequest("PUT", "/live_status", json, resp);
  if (ok) {
    Serial.printf("[LIVE] Updated /live_status (ts=%lu, connected=%s)\n",
                  ts, probeConnected ? "true" : "false");
  }
  return ok;
}

bool runFiveSampleCalibration() {
  Serial.println("[CALIBRATE] Starting 5-sample INA219 baseline calibration...");
  double total = 0.0;

  for (int i = 0; i < CALIBRATION_SAMPLE_COUNT; i++) {
    float sampleR = 0.0f;
    if (!readSensorResistance(sampleR)) {
      Serial.printf("[CALIBRATE] Aborted at sample %d/5: probe disconnected or invalid\n", i + 1);
      publishLiveStatus();
      return false;
    }
    total += static_cast<double>(sampleR);
    Serial.printf("[CALIBRATE] Sample %d/5 = %.4f Ohm\n", i + 1, sampleR);
    delay(250);
  }

  float averageBaseline = static_cast<float>(total / CALIBRATION_SAMPLE_COUNT);
  String patchBody = "{\"baseline_ohms\":" + String(averageBaseline, 4) + "}";
  String resp;

  if (!firebaseRequest("PATCH", "/device_config", patchBody, resp)) {
    Serial.println("[CALIBRATE] ERROR: Failed to save baseline_ohms to /device_config");
    return false;
  }

  baselineOhms = averageBaseline;
  hasBaseline = true;
  float latestR = 0.0f;
  readSensorResistance(latestR);
  publishLiveStatus();

  Serial.printf("[CALIBRATE] Saved calibrated baseline R0 = %.4f Ohm\n", baselineOhms);
  return true;
}

bool captureAndUploadLog(bool isMotionTrigger) {
  if (!cameraInitialized) {
    Serial.println("[CAPTURE] ERROR: Camera not initialized");
    return false;
  }
  if (captureInProgress) {
    Serial.println("[CAPTURE] Skipped: another capture is already in progress");
    return false;
  }

  captureInProgress = true;
  printHeapDiagnostics("BeforeCapture");

  // Refresh sensor measurement immediately before attaching telemetry to the log record
  float measuredR = 0.0f;
  bool sensorValid = readSensorResistance(measuredR);

  // Flush one potentially stale queued buffer before grabbing fresh frame
  camera_fb_t* staleFb = esp_camera_fb_get();
  if (staleFb != nullptr) {
    esp_camera_fb_return(staleFb);
  }

  camera_fb_t* fb = esp_camera_fb_get();
  if (fb == nullptr) {
    Serial.println("[CAPTURE] ERROR: esp_camera_fb_get returned NULL (check FB-OVF)");
    captureInProgress = false;
    return false;
  }

  Serial.printf("[CAPTURE] Captured JPEG size = %u bytes (motion=%s)\n",
                static_cast<unsigned int>(fb->len),
                isMotionTrigger ? "true" : "false");

  if (fb->len == 0 || fb->len > MAX_JPEG_BYTES) {
    Serial.printf("[CAPTURE] ERROR: Invalid JPEG length %u bytes (limit=%u)\n",
                  static_cast<unsigned int>(fb->len),
                  static_cast<unsigned int>(MAX_JPEG_BYTES));
    esp_camera_fb_return(fb);
    captureInProgress = false;
    return false;
  }

  size_t b64Cap = 4 * ((fb->len + 2) / 3) + 1;
  uint8_t* b64Buf = nullptr;
  if (psramFound()) {
    b64Buf = static_cast<uint8_t*>(ps_malloc(b64Cap));
  }
  if (b64Buf == nullptr) {
    b64Buf = static_cast<uint8_t*>(malloc(b64Cap));
  }

  if (b64Buf == nullptr) {
    Serial.println("[CAPTURE] ERROR: Failed to allocate Base64 buffer");
    esp_camera_fb_return(fb);
    captureInProgress = false;
    return false;
  }

  size_t b64Len = 0;
  int encodeRc = mbedtls_base64_encode(b64Buf, b64Cap, &b64Len, fb->buf, fb->len);

  // Return camera frame buffer immediately after encoding
  esp_camera_fb_return(fb);
  fb = nullptr;

  if (encodeRc != 0 || b64Len == 0) {
    Serial.printf("[CAPTURE] ERROR: Base64 encoding failed (rc=%d)\n", encodeRc);
    free(b64Buf);
    captureInProgress = false;
    return false;
  }
  b64Buf[b64Len] = '\0';

  unsigned long ts = getUnixTimestamp();
  if (ts == 0) {
    Serial.println("[CAPTURE] ERROR: NTP time unavailable, aborting log upload");
    free(b64Buf);
    captureInProgress = false;
    return false;
  }

  float uploadR = sensorValid ? currentResistanceOhms : 0.0f;
  float uploadDrift = (sensorValid && hasBaseline) ? currentDriftPct : 0.0f;

  String header = "{";
  header += "\"timestamp\":" + String(ts) + ",";
  header += "\"motion\":" + String(isMotionTrigger ? "true" : "false") + ",";
  header += "\"resistance_ohms\":" + String(uploadR, 4) + ",";
  header += "\"corrosion_drift_pct\":" + String(uploadDrift, 2) + ",";
  header += "\"image\":\"";

  String footer = "\"}";

  String payload;
  if (!payload.reserve(header.length() + b64Len + footer.length() + 16)) {
    Serial.println("[CAPTURE] ERROR: Insufficient heap for JSON payload string");
    free(b64Buf);
    captureInProgress = false;
    return false;
  }

  payload += header;
  payload += reinterpret_cast<const char*>(b64Buf);
  payload += footer;
  free(b64Buf);
  b64Buf = nullptr;

  String resp;
  bool uploaded = firebaseRequest("POST", "/enclosure_logs", payload, resp);
  if (uploaded) {
    Serial.printf("[CAPTURE] Uploaded /enclosure_logs record (%u chars)\n",
                  static_cast<unsigned int>(payload.length()));
    publishLiveStatus();
  }

  printHeapDiagnostics("AfterCapture");
  captureInProgress = false;
  return uploaded;
}

// ==================== REMOTE COMMAND POLLING ====================
void pollDeviceControl() {
  String resp;
  if (!firebaseRequest("GET", "/device_control", "", resp)) {
    return;
  }

  resp.trim();
  if (resp == "null" || resp.length() == 0) {
    return;
  }

  // 1. Flash LED control (GPIO 4)
  bool remoteFlash = extractJsonBool(resp, "flash", flashState);
  if (remoteFlash != flashState) {
    flashState = remoteFlash;
    digitalWrite(FLASH_LED_PIN, flashState ? HIGH : LOW);
    Serial.printf("[CMD] Flash LED set to %s\n", flashState ? "ON" : "OFF");
  }

  // 2. Immediate camera capture command
  if (extractJsonBool(resp, "capture_now", false)) {
    Serial.println("[CMD] Received capture_now=true");
    bool ok = captureAndUploadLog(false);
    if (!ok) {
      Serial.println("[CMD] capture_now failed; resetting flag to prevent command lockup");
    }
    acknowledgeControlKey("capture_now", false);
  }

  // 3. Immediate INA219 sensor sweep command
  if (extractJsonBool(resp, "read_sensor_now", false)) {
    Serial.println("[CMD] Received read_sensor_now=true");
    float r = 0.0f;
    readSensorResistance(r);
    publishLiveStatus();
    acknowledgeControlKey("read_sensor_now", false);
  }

  // 4. 5-sample baseline calibration command
  if (extractJsonBool(resp, "calibrate_baseline", false)) {
    Serial.println("[CMD] Received calibrate_baseline=true");
    runFiveSampleCalibration();
    acknowledgeControlKey("calibrate_baseline", false);
  }
}

// ==================== CONNECTIVITY & SETUP ====================
void ensureWifiConnected() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }
  unsigned long nowMs = millis();
  if (nowMs - lastWifiAttemptMs < WIFI_RECONNECT_INTERVAL_MS) {
    return;
  }
  lastWifiAttemptMs = nowMs;
  Serial.printf("[WIFI] Connecting to %s...\n", WIFI_SSID);
  WiFi.reconnect();
}

void setup() {
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0); // Prevent spurious brownout resets during Wi-Fi/Flash peaks
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== EnclosureGuard ESP32-CAM Boot ===");

  pinMode(FLASH_LED_PIN, OUTPUT);
  digitalWrite(FLASH_LED_PIN, LOW);
  pinMode(RCWL_MOTION_PIN, INPUT);

  // Initialize I2C on GPIO 14 (SDA) and GPIO 15 (SCL) for INA219
  Wire.begin(INA219_SDA_PIN, INA219_SCL_PIN);
  Wire.setClock(100000);
  ina219Initialized = ina219.begin(&Wire);
  Serial.printf("[INA219] Initialization on SDA=%d SCL=%d: %s\n",
                INA219_SDA_PIN, INA219_SCL_PIN,
                ina219Initialized ? "OK" : "FAILED");

  // Initialize OV2640 camera
  cameraInitialized = initCamera();
  printHeapDiagnostics("AfterBootInit");

  // Connect Wi-Fi without blocking endlessly
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.printf("[WIFI] Connecting to %s", WIFI_SSID);
  unsigned long startWait = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startWait < 20000) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[WIFI] Connected! IP=%s RSSI=%d dBm\n",
                  WiFi.localIP().toString().c_str(), WiFi.RSSI());
  } else {
    Serial.println("[WIFI] Initial connection timed out; loop will retry non-blockingly");
  }

  // TLS client setup (for production strict TLS, replace setInsecure with Firebase Root CA)
  secureClient.setInsecure();

  // Sync NTP UTC Unix timestamps
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  Serial.print("[NTP] Waiting for Unix time sync");
  unsigned long ntpStart = millis();
  while (getUnixTimestamp() == 0 && millis() - ntpStart < 15000) {
    delay(250);
    Serial.print(".");
  }
  Serial.println();
  Serial.printf("[NTP] Unix Timestamp = %lu\n", getUnixTimestamp());

  // Load persisted baseline R0 from /device_config/baseline_ohms
  if (WiFi.status() == WL_CONNECTED) {
    loadBaselineFromFirebase();
    float initialR = 0.0f;
    readSensorResistance(initialR);
    publishLiveStatus();
  }

  lastScheduledCaptureMs = millis();
}

void loop() {
  ensureWifiConnected();

  unsigned long nowMs = millis();

  // 1. Monitor RCWL-0516 motion pin (GPIO 13)
  bool pinState = (digitalRead(RCWL_MOTION_PIN) == HIGH);
  motionActive = pinState;
  if (pinState && !lastMotionPinState) {
    Serial.println("[MOTION] RCWL-0516 motion detected on GPIO 13!");
    if (nowMs - lastMotionCaptureMs >= MOTION_COOLDOWN_MS) {
      lastMotionCaptureMs = nowMs;
      captureAndUploadLog(true);
    } else {
      Serial.println("[MOTION] Cooldown active — updating /live_status motion flag");
      publishLiveStatus();
    }
  }
  lastMotionPinState = pinState;

  // 2. Poll /device_control for remote commands
  if (nowMs - lastControlPollMs >= CONTROL_POLL_INTERVAL_MS) {
    lastControlPollMs = nowMs;
    pollDeviceControl();
  }

  // 3. Measure INA219 & publish /live_status every 2 seconds
  if (nowMs - lastLiveStatusMs >= LIVE_STATUS_INTERVAL_MS) {
    lastLiveStatusMs = nowMs;
    float r = 0.0f;
    readSensorResistance(r);
    publishLiveStatus();
  }

  // 4. Periodic scheduled diagnostic capture
  if (nowMs - lastScheduledCaptureMs >= SCHEDULED_CAPTURE_INTERVAL_MS) {
    lastScheduledCaptureMs = nowMs;
    captureAndUploadLog(false);
  }

  delay(25);
}
