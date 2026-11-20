/*
 * LDM website-only interlock demonstration.
 * Board: ESP32 Dev Module (classic ESP32 DevKit V1).
 * API: https://ldm-interlock.vercel.app/api/device/sync
 * All dependencies are included with the Espressif ESP32 Arduino core.
 * This is not an industrial safety controller.
 */
#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <esp_system.h>
#include <esp_timer.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/task.h>
#include <driver/gpio.h>
#include <cJSON.h>
#include <math.h>
#include <time.h>
#include <string.h>
#include <esp_arduino_version.h>
#include "ControlPolicy.h"
#include "GpioSetup.h"

#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif

#if !defined(ARDUINO_ARCH_ESP32)
#error "Select ESP32 Dev Module from the esp32 by Espressif Systems board package."
#endif
#if ESP_ARDUINO_VERSION < ESP_ARDUINO_VERSION_VAL(3, 3, 12)
#error "Use esp32 by Espressif Systems version 3.3.12 or newer for the built-in CA bundle API."
#endif

static const char API_URL[] = "https://ldm-interlock.vercel.app/api/device/sync";
static const char FIRMWARE_VERSION[] = "1.0.1";
static const char* CHANNEL_NAMES[4] = {"door", "emergency", "temperature", "overload"};
static const uint8_t INPUT_PINS[4] = {32, 33, 25, 26};
static const uint8_t AND_PIN = 18;
static const uint8_t GREEN_PIN = 19;
static const uint8_t RED_PIN = 21;
static const uint8_t BUZZER_PIN = 23;
static const uint32_t POLL_MS = 2000;
static const uint32_t WIFI_RETRY_MS = 15000;
static const size_t RESPONSE_LIMIT = 4096;
static const double MAX_SAFE_INTEGER = 9007199254740991.0;

struct ResetDiagnostic {
  ControlFault reason;
  uint64_t uptimeMs;
  uint64_t revision;
  bool inputs[4];
  bool gpioLevels[4];
  bool andHigh;
};

struct DeviceReport {
  uint32_t session;
  char bootId[33];
  uint64_t revision;
  uint64_t uptimeMs;
  bool inputs[4];
  bool andHigh;
  bool green;
  bool red;
  bool buzzer;
  ControlFault fault;
  bool gpioLevels[4];
  bool hasReset;
  ResetDiagnostic lastReset;
};

struct CommandPacket {
  DeviceCommand command;
  bool valid;
};

// One-element queues transfer complete snapshots between tasks.
static QueueHandle_t reportQueue = nullptr;
static QueueHandle_t commandQueue = nullptr;
static ControlPolicy policy;
static char currentBootId[33];
static uint32_t bootGeneration = 1;
static bool hasResetDiagnostic = false;
static ResetDiagnostic lastResetDiagnostic = {};

static uint64_t monotonicMs() {
  return static_cast<uint64_t>(esp_timer_get_time()) / 1000ULL;
}

static const char* faultText(ControlFault fault) {
  switch (fault) {
    case ControlFault::None: return "";
    case ControlFault::Expired: return "Cloud command expired; fresh control required";
    case ControlFault::Disconnected: return "Wi-Fi disconnected; fresh control required";
    case ControlFault::InvalidResponse: return "Invalid cloud response; fresh control required";
    case ControlFault::HardwareMismatch: return "Physical HC08 output disagrees with applied inputs";
    default: return "No active website control session";
  }
}

static void newBootId() {
  // Also rotate after authority loss: this makes the server revoke the old lease.
  snprintf(currentBootId, sizeof(currentBootId), "%08lx%08lx%08lx%08lx",
    static_cast<unsigned long>(esp_random()), static_cast<unsigned long>(esp_random()),
    static_cast<unsigned long>(esp_random()), static_cast<unsigned long>(esp_random()));
  bootGeneration = policy.session;
}

static void writeInputs() {
  for (int i = 0; i < 4; i++) digitalWrite(INPUT_PINS[i], policy.inputs[i] ? HIGH : LOW);
}

static void recordReset(const bool* inputs, uint64_t revision, const bool* levels, bool andHigh) {
  lastResetDiagnostic.reason = policy.fault;
  lastResetDiagnostic.uptimeMs = monotonicMs();
  lastResetDiagnostic.revision = revision;
  lastResetDiagnostic.andHigh = andHigh;
  for (int i = 0; i < 4; i++) {
    lastResetDiagnostic.inputs[i] = inputs[i];
    lastResetDiagnostic.gpioLevels[i] = levels[i];
  }
  hasResetDiagnostic = true;
  Serial.printf("CONTROL RESET: %s | applied=%d%d%d%d GPIO=%d%d%d%d AND=%d\n",
    faultText(policy.fault), inputs[0], inputs[1], inputs[2], inputs[3],
    levels[0], levels[1], levels[2], levels[3], andHigh);
}

static void publishReport() {
  if (bootGeneration != policy.session) newBootId();
  writeInputs();
  delayMicroseconds(30);
  bool measuredHigh = digitalRead(AND_PIN) == HIGH;
  bool beforeInputs[4];
  bool beforeLevels[4];
  for (int i = 0; i < 4; i++) {
    beforeInputs[i] = policy.inputs[i];
    beforeLevels[i] = gpio_get_level(static_cast<gpio_num_t>(INPUT_PINS[i])) != 0;
  }
  const uint64_t beforeRevision = policy.revision;
  const uint32_t beforeSession = policy.session;
  policy.checkGate(measuredHigh);
  if (beforeSession != policy.session) recordReset(beforeInputs, beforeRevision, beforeLevels, measuredHigh);
  if (bootGeneration != policy.session) {
    newBootId();
    writeInputs();
    delayMicroseconds(30);
    measuredHigh = digitalRead(AND_PIN) == HIGH;
  }
  const bool green = policy.green(measuredHigh);
  digitalWrite(GREEN_PIN, green ? HIGH : LOW);
  digitalWrite(RED_PIN, green ? LOW : HIGH);
  digitalWrite(BUZZER_PIN, green ? LOW : HIGH);

  DeviceReport report = {};
  report.session = policy.session;
  memcpy(report.bootId, currentBootId, sizeof(currentBootId));
  report.revision = policy.revision;
  report.uptimeMs = monotonicMs();
  for (int i = 0; i < 4; i++) report.inputs[i] = policy.inputs[i];
  report.andHigh = measuredHigh;
  report.green = green;
  report.red = !green;
  report.buzzer = !green;
  report.fault = policy.fault;
  for (int i = 0; i < 4; i++) report.gpioLevels[i] = gpio_get_level(static_cast<gpio_num_t>(INPUT_PINS[i])) != 0;
  report.hasReset = hasResetDiagnostic;
  report.lastReset = lastResetDiagnostic;
  xQueueOverwrite(reportQueue, &report);
}

// Limit response memory even if a proxy returns a large HTML error page.
class LimitedResponse : public Stream {
 public:
  char data[RESPONSE_LIMIT + 1] = {};
  size_t length = 0;
  size_t write(uint8_t value) override { return write(&value, 1); }
  size_t write(const uint8_t* buffer, size_t size) override {
    if (size > RESPONSE_LIMIT - length) return 0;
    memcpy(data + length, buffer, size);
    length += size;
    data[length] = '\0';
    return size;
  }
  int available() override { return 0; }
  int read() override { return -1; }
  int peek() override { return -1; }
  void flush() override {}
};

static bool integerField(const cJSON* object, const char* name, double minimum, double maximum, uint64_t& value) {
  const cJSON* field = cJSON_GetObjectItemCaseSensitive(object, name);
  if (!cJSON_IsNumber(field) || !isfinite(field->valuedouble) ||
      field->valuedouble < minimum || field->valuedouble > maximum ||
      floor(field->valuedouble) != field->valuedouble) return false;
  value = static_cast<uint64_t>(field->valuedouble);
  return true;
}

static bool parseCommand(const char* data, size_t size, const DeviceReport& report,
                         uint64_t requestStartedMs, DeviceCommand& command) {
  cJSON* root = cJSON_ParseWithLengthOpts(data, size + 1, nullptr, true);
  if (!root) return false;
  bool valid = false;
  do {
    const cJSON* id = cJSON_GetObjectItemCaseSensitive(root, "deviceId");
    const cJSON* active = cJSON_GetObjectItemCaseSensitive(root, "controlActive");
    const cJSON* inputs = cJSON_GetObjectItemCaseSensitive(root, "inputs");
    uint64_t revision, lifetime, offline, poll, serverTime;
    if (!cJSON_IsObject(root) || !cJSON_IsString(id) || strcmp(id->valuestring, DEVICE_ID) != 0 ||
        !cJSON_IsBool(active) || !cJSON_IsObject(inputs) || cJSON_GetArraySize(inputs) != 4 ||
        !integerField(root, "revision", 0, MAX_SAFE_INTEGER, revision) ||
        !integerField(root, "validForMs", 0, 10000, lifetime) ||
        !integerField(root, "maxOfflineMs", 1000, 10000, offline) ||
        !integerField(root, "pollAfterMs", 1000, 5000, poll) ||
        !integerField(root, "serverTime", 1, MAX_SAFE_INTEGER, serverTime)) break;
    command.session = report.session;
    command.revision = revision;
    command.active = cJSON_IsTrue(active);
    command.requestStartedMs = requestStartedMs;
    command.validForMs = static_cast<uint32_t>(lifetime);
    bool allTyped = true;
    for (int i = 0; i < 4; i++) {
      const cJSON* value = cJSON_GetObjectItemCaseSensitive(inputs, CHANNEL_NAMES[i]);
      if (!cJSON_IsBool(value)) { allTyped = false; break; }
      command.inputs[i] = cJSON_IsTrue(value);
    }
    if (!allTyped || lifetime > offline) break;
    if (!command.active && (lifetime != 0 || command.inputs[0] || command.inputs[1] || command.inputs[2] || command.inputs[3])) break;
    if (command.active && lifetime == 0) break;
    valid = true;
  } while (false);
  cJSON_Delete(root);
  return valid;
}

static char* serializeReport(const DeviceReport& report) {
  cJSON* root = cJSON_CreateObject();
  cJSON* inputs = cJSON_CreateObject();
  cJSON* outputs = cJSON_CreateObject();
  if (!root || !inputs || !outputs) {
    cJSON_Delete(root); cJSON_Delete(inputs); cJSON_Delete(outputs); return nullptr;
  }
  cJSON_AddStringToObject(root, "deviceId", DEVICE_ID);
  cJSON_AddStringToObject(root, "bootId", report.bootId);
  cJSON_AddNumberToObject(root, "appliedRevision", static_cast<double>(report.revision));
  cJSON_AddNumberToObject(root, "uptimeMs", static_cast<double>(report.uptimeMs));
  for (int i = 0; i < 4; i++) cJSON_AddBoolToObject(inputs, CHANNEL_NAMES[i], report.inputs[i]);
  cJSON_AddItemToObject(root, "inputs", inputs);
  cJSON_AddBoolToObject(root, "andGateHigh", report.andHigh);
  cJSON_AddBoolToObject(outputs, "green", report.green);
  cJSON_AddBoolToObject(outputs, "red", report.red);
  cJSON_AddBoolToObject(outputs, "buzzer", report.buzzer);
  cJSON_AddItemToObject(root, "outputs", outputs);
  cJSON_AddStringToObject(root, "faultReason", faultText(report.fault));
  cJSON* diagnostics = cJSON_AddObjectToObject(root, "diagnostics");
  cJSON_AddStringToObject(diagnostics, "firmware", FIRMWARE_VERSION);
  cJSON* levels = cJSON_AddObjectToObject(diagnostics, "gpioLevels");
  for (int i = 0; i < 4; i++) cJSON_AddBoolToObject(levels, CHANNEL_NAMES[i], report.gpioLevels[i]);
  if (report.hasReset) {
    cJSON* reset = cJSON_AddObjectToObject(diagnostics, "lastReset");
    cJSON_AddStringToObject(reset, "reason", faultText(report.lastReset.reason));
    cJSON_AddNumberToObject(reset, "uptimeMs", static_cast<double>(report.lastReset.uptimeMs));
    cJSON_AddNumberToObject(reset, "revision", static_cast<double>(report.lastReset.revision));
    cJSON_AddBoolToObject(reset, "andGateHigh", report.lastReset.andHigh);
    cJSON* applied = cJSON_AddObjectToObject(reset, "inputs");
    cJSON* pads = cJSON_AddObjectToObject(reset, "gpioLevels");
    for (int i = 0; i < 4; i++) {
      cJSON_AddBoolToObject(applied, CHANNEL_NAMES[i], report.lastReset.inputs[i]);
      cJSON_AddBoolToObject(pads, CHANNEL_NAMES[i], report.lastReset.gpioLevels[i]);
    }
  } else cJSON_AddNullToObject(diagnostics, "lastReset");
  char* text = cJSON_PrintUnformatted(root);
  cJSON_Delete(root);
  return text;
}

static void syncDevice() {
  DeviceReport report = {};
  if (xQueuePeek(reportQueue, &report, 0) != pdTRUE) return;
  char* body = serializeReport(report);
  if (!body) { Serial.println("Not enough memory to build the device report."); return; }
  const uint64_t requestStarted = monotonicMs();
  NetworkClientSecure secure;
  secure.useBuiltinCACertBundle();
  secure.setHandshakeTimeout(5);
  HTTPClient http;
  http.setConnectTimeout(4000);
  http.setTimeout(4000);
  http.setReuse(false);
  http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
  if (!http.begin(secure, API_URL)) {
    cJSON_free(body);
    Serial.println("Could not initialize the HTTPS request.");
    return;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Accept", "application/json");
  http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
  const int code = http.POST(reinterpret_cast<uint8_t*>(body), strlen(body));
  cJSON_free(body);
  if (code == HTTP_CODE_OK) {
    CommandPacket packet = {};
    packet.command.session = report.session;
    LimitedResponse response;
    const int length = http.getSize();
    if (length <= static_cast<int>(RESPONSE_LIMIT) && http.writeToStream(&response) >= 0) {
      packet.valid = parseCommand(response.data, response.length, report, requestStarted, packet.command);
    }
    xQueueOverwrite(commandQueue, &packet);
    if (!packet.valid) Serial.println("Rejected malformed API response. Inputs will be forced LOW.");
  } else {
    Serial.printf("Device sync failed: HTTP=%d (%s), elapsed=%llu ms, WiFi=%d, RSSI=%d dBm, freeHeap=%lu.\n",
      code, code < 0 ? HTTPClient::errorToString(code).c_str() : "server response",
      static_cast<unsigned long long>(monotonicMs() - requestStarted), static_cast<int>(WiFi.status()),
      WiFi.RSSI(), static_cast<unsigned long>(ESP.getFreeHeap()));
    if (code < 0) {
      char tlsError[160] = {};
      const int tlsCode = secure.lastError(tlsError, sizeof(tlsError));
      Serial.printf("TLS lastError=%d: %s\n", tlsCode, tlsError[0] ? tlsError : "No TLS detail; inspect Wi-Fi, DNS and connectivity.");
    }
    if (code == 401 || code == 403 || code == 409 || (code >= 300 && code < 400)) {
      CommandPacket invalid = {};
      invalid.command.session = report.session;
      xQueueOverwrite(commandQueue, &invalid);
      if (code == 401) Serial.println("Check DEVICE_TOKEN in secrets.h.");
      if (code == 403) Serial.println("Check DEVICE_ID and production-domain access.");
      if (code == 409) Serial.println("Controller session reset requested.");
    }
    // Transient errors cannot renew the command. loop() enforces its deadline.
  }
  http.end();
  secure.stop();
}

static void networkTask(void*) {
  if (strncmp(WIFI_SSID, "YOUR_", 5) == 0 || strncmp(WIFI_PASSWORD, "ENTER_", 6) == 0 || strlen(DEVICE_TOKEN) < 32) {
    Serial.println("Edit secrets.h: Wi-Fi name/password and actual device token are required.");
    vTaskDelete(nullptr);
    return;
  }
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTime(0, 0, "time.cloudflare.com", "pool.ntp.org", "time.google.com");
  uint64_t nextSync = 0;
  uint64_t retryAt = monotonicMs() + WIFI_RETRY_MS;
  uint64_t lastNotice = 0;
  bool printedConnected = false;
  for (;;) {
    const uint64_t now = monotonicMs();
    if (WiFi.status() != WL_CONNECTED) {
      printedConnected = false;
      if (now >= retryAt) {
        WiFi.reconnect();
        retryAt = now + WIFI_RETRY_MS;
        Serial.println("Waiting for Wi-Fi. Check hotspot name/password and 2.4 GHz band.");
      }
    } else if (time(nullptr) < 1704067200) {
      if (now - lastNotice > 10000) {
        Serial.println("Wi-Fi connected; waiting for internet time before validated HTTPS.");
        lastNotice = now;
      }
    } else {
      if (!printedConnected) {
        Serial.print("Wi-Fi connected. IP: "); Serial.println(WiFi.localIP());
        Serial.println("HTTPS time check ready. Open website, sign in, then Take control.");
        printedConnected = true;
      }
      if (now >= nextSync) { syncDevice(); nextSync = monotonicMs() + POLL_MS; }
    }
    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

void setup() {
  initializeInterlockInputs(INPUT_PINS, 4);
  pinMode(AND_PIN, INPUT_PULLDOWN);
  pinMode(GREEN_PIN, OUTPUT);
  pinMode(RED_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(GREEN_PIN, LOW);
  digitalWrite(RED_PIN, HIGH);
  digitalWrite(BUZZER_PIN, HIGH);
  Serial.begin(115200);
  reportQueue = xQueueCreate(1, sizeof(DeviceReport));
  commandQueue = xQueueCreate(1, sizeof(CommandPacket));
  if (!reportQueue || !commandQueue) {
    Serial.println("Queue allocation failed. Outputs remain in fault state.");
    for (;;) delay(1000);
  }
  newBootId();
  publishReport();
  Serial.println("\nLDM INTERLOCK: website-only control, all inputs start LOW.");
  Serial.print("Wi-Fi SSID: "); Serial.println(WIFI_SSID);
  Serial.print("API: "); Serial.println(API_URL);
  Serial.print("Firmware: "); Serial.println(FIRMWARE_VERSION);
  Serial.printf("Physical boot reset reason: %d (see ESP-IDF esp_reset_reason_t).\n", static_cast<int>(esp_reset_reason()));
  if (xTaskCreatePinnedToCore(networkTask, "cloud-sync", 12288, nullptr, 1, nullptr, 0) != pdPASS) {
    Serial.println("Network task could not start. Outputs remain in fault state.");
  }
}

void loop() {
  const uint32_t beforeSession = policy.session;
  const uint64_t beforeRevision = policy.revision;
  bool beforeInputs[4];
  bool beforeLevels[4];
  for (int i = 0; i < 4; i++) {
    beforeInputs[i] = policy.inputs[i];
    beforeLevels[i] = gpio_get_level(static_cast<gpio_num_t>(INPUT_PINS[i])) != 0;
  }
  const bool beforeGate = digitalRead(AND_PIN) == HIGH;
  const bool wifiConnected = WiFi.status() == WL_CONNECTED;
  policy.tick(monotonicMs(), wifiConnected);
  CommandPacket packet;
  if (xQueueReceive(commandQueue, &packet, 0) == pdTRUE) {
    if (packet.valid && wifiConnected) policy.accept(packet.command, monotonicMs());
    else policy.invalidResponse(packet.command.session);
  }
  if (beforeSession != policy.session) recordReset(beforeInputs, beforeRevision, beforeLevels, beforeGate);
  publishReport();
  // Network blocking never holds this GPIO-control loop.
  delay(2);
}
