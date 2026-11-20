# Circuit verification after the GPIO fix

First upload firmware **1.0.1**. Version 1.0.0 used low-level output setup without registering the four pins with Arduino's peripheral manager. On the installed ESP32 3.3.12 core, digitalWrite rejects an unregistered GPIO. A successful compile did not catch that runtime API-contract error.

The live history shows connection-session resets shortly after all four inputs were requested HIGH. The older reports did not preserve the reset cause; they cannot prove the physical wiring is correct or faulty. Version 1.0.1 fixes registration and reports GPIO pad levels plus a saved reset snapshot.

## Before powering

- Disconnect power before changing wires or using a continuity tester.
- Remove old physical-switch wires from the four HC08 input rows. Each row receives its ESP32 output and a 10kΩ resistor to GND.
- Use the ESP32's printed GPIO labels, not physical header positions.
- Viewed from above with the IC notch at the top: pin 1 top-left, pin 7 bottom-left, pin 8 bottom-right, pin 14 top-right.
- Put the IC across the breadboard centre gap; adjacent legs must not share a connected row.
- Check power-rail breaks. A long rail may have separate sections that need a jumper.

## Power and signal connections

If using a multimeter, select DC voltage, put its black probe on common GND and touch one node at a time with the red probe.

| Check          | Connection / expected reading                                 |
| -------------- | ------------------------------------------------------------- |
| Supply         | ESP32 3V3 → positive rail; approximately 3.3V relative to GND |
| Common ground  | ESP32 GND → ground rail → HC08 pin 7                          |
| IC power       | HC08 pin 14 → 3.3V                                            |
| Door A         | GPIO32 → HC08 pin 1                                           |
| Emergency B    | GPIO33 → HC08 pin 2                                           |
| Temperature C  | GPIO25 → HC08 pin 5                                           |
| Overload D     | GPIO26 → HC08 pin 10                                          |
| First cascade  | HC08 pin 3 → pin 4                                            |
| Second cascade | HC08 pin 6 → pin 9                                            |
| Feedback       | HC08 pin 8 → GPIO18                                           |
| Unused gate    | Pins 12/13 → GND; pin 11 unconnected                          |
| Pull-downs     | Separate 10kΩ resistor from each input (1, 2, 5, 10) to GND   |
| Decoupling     | 100nF capacitor across pins 14 and 7                          |

IC pin reference: https://www.ti.com/lit/ds/symlink/sn74hc08.pdf

## Test the logic in stages

Open the website, keep its tab visible, sign in and Take control. Bits below are **door, emergency, temperature, overload**. `1` means ON/safe.

| Inputs | Pin 3 / pin 4 | Pin 6 / pin 9 | Pin 8 / GPIO18 | Indicators               |
| ------ | ------------- | ------------- | -------------- | ------------------------ |
| 0000   | LOW           | LOW           | LOW            | Red and buzzer ON        |
| 1100   | HIGH          | LOW           | LOW            | Red and buzzer ON        |
| 1110   | HIGH          | HIGH          | LOW            | Red and buzzer ON        |
| 1111   | HIGH          | HIGH          | HIGH           | Green ON; red/buzzer OFF |

HIGH should be near 3.3V; LOW near 0V. The first three rows deliberately produce a fault indication. They let you inspect the first two gates while the final output remains LOW.

If 1111 disagrees with the physical gate, firmware resets the inputs LOW. A meter will not continue reading HIGH after the reset. Use the saved reset snapshot and power-off continuity checks rather than bypassing GPIO18.

## Read the new diagnostics

- **Applied 1111, GPIO 0000:** the output pads were LOW despite HIGH software commands. Confirm 1.0.1 is uploaded, then inspect shorts and old switch wires.
- **Applied 1111, GPIO 1111, AND 0:** inspect IC power, orientation, input wires, cascade links and pin-8-to-GPIO18 feedback. A HIGH GPIO pad does not prove the signal reaches the IC leg.
- **AND 1, website green ON, physical green OFF:** inspect the LED path.
- **Cloud command expired / Wi-Fi disconnected:** inspect hotspot internet and Serial Monitor errors.
- **Old firmware warning / GPIO readbacks unavailable:** upload the corrected sketch.

Serial Monitor is **115200 baud**. Firmware 1.0.1 prints its version and `CONTROL RESET:` with the reason, pre-reset input bits, GPIO bits and AND reading. HTTP failures now include a description, elapsed time, Wi-Fi status, RSSI and TLS error detail. No password or device token is printed by these diagnostic lines.

`HTTP -1` is the HTTPClient connection-failure result, not a response such as 401. It does not isolate DNS, TLS, TCP or hotspot failure by itself. `POWERON_RESET` indicates startup; it is not by itself a panic or brownout report. A single garbled character is insufficient to identify a fault; capture the lines after startup at 115200.

## Output wiring

| Output                   | All safe | Any unsafe |
| ------------------------ | -------- | ---------- |
| GPIO19 green             | HIGH     | LOW        |
| GPIO21 red               | LOW      | HIGH       |
| GPIO23 buzzer transistor | LOW      | HIGH       |

- Green: GPIO19 → 1kΩ → LED anode; cathode → GND.
- Red: GPIO21 → 1kΩ → LED anode; cathode → GND.
- Buzzer: GPIO23 → 330Ω → base; 10kΩ base-to-GND; emitter → GND; collector → buzzer negative. Positive uses the buzzer's verified rated supply.
- If GPIO21 is LOW but red is lit, check whether the LED was wired to the positive rail instead of GND.
- If GPIO23 is LOW but the buzzer sounds, inspect transistor lead order, base pull-down and direct ground shorts. Do not assume all 2N2222 packages have the same lead order.

The circuit is not physically verified by the software tests. If a fault remains after uploading 1.0.1, provide the new `CONTROL RESET:` line and a clear overhead photo showing the board labels and IC wiring.
