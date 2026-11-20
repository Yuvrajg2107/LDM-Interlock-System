# Firmware verification

Date: 21 November 2026, Asia/Kolkata.

- Installed target: `esp32:esp32:esp32`, Espressif Arduino core 3.3.12.
- Dependencies: built-in WiFi, HTTPClient, NetworkClientSecure, cJSON and FreeRTOS. No additional Arduino libraries installed.
- Installed SDK verified to enable `CONFIG_MBEDTLS_CERTIFICATE_BUNDLE` and `CONFIG_MBEDTLS_CERTIFICATE_BUNDLE_DEFAULT_FULL`.
- Same ControlPolicy.h as the sketch compiled with `g++ -std=c++17 -Wall -Wextra -Werror`; 33 assertions passed. Coverage includes all 16 input combinations, startup, precise expiry, late replies, superseded sessions, stale revisions, Wi-Fi loss, gate mismatch, release, invalid responses and uptime beyond the 32-bit millis rollover.
- Initial sketch compilation passed with the private configuration's unfilled password. The final isolated build with non-placeholder test credentials also passed, including the full Wi-Fi, HTTPS, certificate-bundle and cJSON paths: 1,121,052 bytes of flash (85% of 1,310,720), and 48,912 bytes of static global RAM (14% of 327,680). Runtime heap use was not measured on hardware.
- Test credentials do not replace the real private secrets.h. No Wi-Fi password was retrieved or guessed.
- Live API routing/authentication check: one POST to the exact production `/api/device/sync` URL with an intentionally invalid token returned HTTP 401 and `Invalid device credentials.` No real token was sent and no device state was written by that test.
- No sketch was uploaded to a physical ESP32. No GPIO voltages, LEDs, transistor or buzzer were physically tested.

## GPIO correction, firmware 1.0.1

- Confirmed against the installed 3.3.12 `esp32-hal-gpio.c`: Arduino digitalWrite rejects GPIOs that were not registered by pinMode. The old sketch's gpio_set_direction-only setup was incompatible with that requirement.
- GpioSetup.h now preloads LOW, calls pinMode(OUTPUT), then uses digitalWrite. OUTPUT in this installed core also enables input sampling, allowing GPIO pad readbacks.
- Host regression: the original registration failure was reproduced by a model of the SDK guard; the shared corrected initializer permits all four output writes.
- 33 control-policy assertions continue to pass.
- Updated backend: 23 tests pass, including persistent reset diagnostics, GPIO mismatch acknowledgement rejection and heartbeat renewals beyond a minute.
- Isolated Chrome test: control stayed active for 72 seconds with 15 real browser heartbeat requests; diagnostics displayed correctly at 1440/390/320px, without captured runtime errors or overflow. Software device reports only; the real circuit was untouched.
- Final firmware 1.0.1, including GPIO diagnostics and descriptive HTTP/TLS/physical-reset logging, compiled for `esp32:esp32:esp32`: 1,123,008 flash bytes (85%) and 48,952 static RAM bytes (14%). The shipping .ino and both helper headers match the isolated compile inputs; only the private test configuration differs.

Do not treat a successful compile as proof of physical wiring or runtime networking. The user must supply the hotspot password and perform the upload/bench test.
