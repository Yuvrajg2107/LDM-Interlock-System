# ESP32 firmware

This is the complete website-only firmware for the existing ESP32 DevKit V1 and SN74HC08N circuit. It has no physical-switch or sensor mode.

Current firmware: **1.0.1**, which fixes Arduino ESP32 3.x GPIO registration. Upload it even if the earlier sketch compiled successfully. See [CIRCUIT_CHECKLIST.md](CIRCUIT_CHECKLIST.md) for staged measurements and reset diagnosis.

## Open and configure

1. Open `InterlockESP32/InterlockESP32.ino` in Arduino IDE. Keep `ControlPolicy.h` and the configuration header in that same folder.
2. Open the local **secrets.h** tab. The prepared file already contains your actual device ID and device token. The SSID was set from the computer's current 2.4GHz connection: **vivo V29 Pro**.
3. Replace only `ENTER_YOUR_WIFI_PASSWORD` with that hotspot's actual password. Change the SSID too if you want to use another 2.4GHz network. Internet access is required.
4. A fresh GitHub checkout contains `secrets.example.h`, not the real token. Copy it to `secrets.h` and fill the values from the ignored `.local/ACCESS.txt` / `.env.local` files. Do not publish secrets.h or compiled firmware containing its token.

Prepared local configuration:

```cpp
static const char WIFI_SSID[] = "vivo V29 Pro";
static const char WIFI_PASSWORD[] = "ENTER_YOUR_WIFI_PASSWORD";
```

The Wi-Fi password was not retrieved or guessed. Enter it locally.

## Board and libraries

- Arduino IDE: use **esp32 by Espressif Systems 3.3.12 or newer** in Boards Manager.
- Board: **ESP32 Dev Module** (the classic ESP32 option), not Arduino Nano ESP32.
- Port: select the port that appears when your ESP32 USB cable is connected. The COM number is not hardcoded.
- Serial Monitor: **115200 baud**.
- Extra Arduino libraries: **none**. WiFi, HTTPClient, NetworkClientSecure, cJSON and FreeRTOS are supplied by the Espressif board package.
- HTTPS validates the hostname and the built-in trusted CA bundle; the sketch does not use `setInsecure()`.

## Website/API

Website: https://ldm-interlock.vercel.app

The sketch uses this exact public production endpoint:

```text
POST https://ldm-interlock.vercel.app/api/device/sync
Content-Type: application/json
Authorization: Bearer <DEVICE_TOKEN from secrets.h>
```

The same request writes the latest hardware report and reads the current valid website command. You do not need a database API key or the dashboard password inside the Arduino sketch.

## GPIO mapping

| Function             | ESP32        | Destination              |
| -------------------- | ------------ | ------------------------ |
| Door                 | GPIO32       | HC08 pin 1               |
| Emergency healthy    | GPIO33       | HC08 pin 2               |
| Temperature safe     | GPIO25       | HC08 pin 5               |
| Overload clear       | GPIO26       | HC08 pin 10              |
| Physical AND result  | GPIO18 input | HC08 pin 8               |
| Green LED            | GPIO19       | 1kΩ resistor → LED anode |
| Red LED              | GPIO21       | 1kΩ resistor → LED anode |
| Active buzzer driver | GPIO23       | 330Ω → transistor base   |

Keep the existing HC08 links and power: 3→4, 6→9, pin 14→3.3V, pin 7→GND, pins 12/13→GND, pin 11 unconnected. Use the four 10kΩ input pull-downs and the 100nF decoupling capacitor. Buzzer supply and transistor lead positions still require their actual markings; software cannot establish those details.

## Upload and use

1. Finish/check the circuit with power disconnected. Leave the unverified buzzer branch disconnected if its hardware details have not been confirmed.
2. Enter the Wi-Fi password in secrets.h. Click **Verify**, then **Upload** in Arduino IDE. If the board remains at `Connecting...`, hold BOOT while the IDE connects and release it once writing starts.
3. Open Serial Monitor at 115200. Wait for the Wi-Fi IP and the HTTPS-ready message. The sketch also prints HTTP failures without printing passwords or tokens.
4. Open the website and sign in using the operator password in `.local/ACCESS.txt`.
5. Wait for **Device online**, press **Take control**, then turn all four website switches ON.
6. With a correctly connected gate, green turns ON; red and buzzer turn OFF. Turn any switch OFF to request LOW and produce the fault indication.

**At startup, all inputs are LOW, green is OFF, and red/buzzer are commanded ON.** This remains the expected state until the website has control and all four conditions are safe.

## Timeout behavior

The GPIO/control loop runs separately from the HTTPS task. A blocked network request cannot renew a command or prevent the control loop from checking its deadline.

- Each command's deadline is measured from the start of its HTTP request, including network time.
- Expiry, Wi-Fi loss, an invalid response or a hardware-logic mismatch forces all four inputs LOW.
- After local authority is lost, a fresh connection-session ID makes the server revoke the old website lease. A response from before that reset cannot reactivate outputs.
- Reconnect, sign in again if necessary, and press Take control again. The code never restores an all-safe state from storage.
- For a physical gate disagreement, green stays OFF and the fault indicators stay ON even if the measured gate line is stuck HIGH.

This is an educational demonstration. Compile checks and software policy tests do not validate physical wiring, timing under every failure, or industrial safety performance.

## Verification commands

```powershell
& 'C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe' compile --fqbn esp32:esp32:esp32 --build-path .local/arduino-build firmware/InterlockESP32
g++ -std=c++17 -Wall -Wextra -Werror firmware/tests/control_policy_test.cpp -o .local/policy-tests.exe
.local/policy-tests.exe
```

The policy test compiles the same ControlPolicy.h used by the sketch. It checks startup, deadline expiry, delayed responses, stale sessions/revisions, Wi-Fi loss, hardware disagreement, release and all 16 AND combinations.

The additional gpio_registration_test.cpp uses a host-side model of the installed SDK's registration guard and exercises the same GpioSetup.h as the sketch. It reproduces rejected writes without pinMode and verifies that the corrected initializer registers the outputs first. It does not measure physical voltages.
