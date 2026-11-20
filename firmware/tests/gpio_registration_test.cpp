#include <assert.h>
#include <stdint.h>
#include <iostream>

// Host model of the registration guard verified in esp32-hal-gpio.c 3.3.12.
// These are NOT physical pin measurements.
using gpio_num_t = int;
static const int OUTPUT = 3;
static const int LOW = 0;
static bool registered[40] = {};
static bool levels[40] = {};
static int rejectedWrites = 0;
static void gpio_set_level(gpio_num_t pin, int level) { levels[pin] = level != 0; }
static void pinMode(uint8_t pin, int mode) { assert(mode == OUTPUT); registered[pin] = true; }
static void digitalWrite(uint8_t pin, int level) {
  if (registered[pin]) levels[pin] = level != 0;
  else rejectedWrites++;
}
#include "../InterlockESP32/GpioSetup.h"

int main() {
  const uint8_t pins[4] = {32, 33, 25, 26};
  // Reproduce why raw-IDF-only initialization could not be followed by digitalWrite.
  for (auto pin : pins) { gpio_set_level(pin, 0); digitalWrite(pin, 1); }
  assert(rejectedWrites == 4);
  for (auto pin : pins) assert(!levels[pin]);
  rejectedWrites = 0;
  initializeInterlockInputs(pins, 4);
  for (auto pin : pins) assert(registered[pin] && !levels[pin]);
  for (auto pin : pins) digitalWrite(pin, 1);
  assert(rejectedWrites == 0);
  for (auto pin : pins) assert(levels[pin]);
  std::cout << "GPIO registration regression passed: original writes rejected; corrected setup permits HIGH on all four pins. Host model only.\n";
}
