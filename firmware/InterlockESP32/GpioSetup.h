#pragma once
#include <stddef.h>
#include <stdint.h>
#ifdef ARDUINO
#include <Arduino.h>
#include <driver/gpio.h>
#endif

// pinMode registers each pin with the Arduino 3.x peripheral manager.
// A raw gpio_set_direction call alone does NOT permit Arduino digitalWrite.
inline void initializeInterlockInputs(const uint8_t* pins, size_t count) {
  for (size_t i = 0; i < count; i++) {
    gpio_set_level(static_cast<gpio_num_t>(pins[i]), 0);
    pinMode(pins[i], OUTPUT);
    digitalWrite(pins[i], LOW);
  }
}
