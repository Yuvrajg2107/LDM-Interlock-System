#pragma once
#include <stdint.h>

// Pure control policy: the network task never writes GPIOs.
struct DeviceCommand {
  uint32_t session = 0;
  uint64_t revision = 0;
  bool inputs[4] = {false, false, false, false};
  bool active = false;
  uint64_t requestStartedMs = 0;
  uint32_t validForMs = 0;
};

enum class ControlFault : uint8_t {
  AwaitingControl,
  None,
  Expired,
  Disconnected,
  InvalidResponse,
  HardwareMismatch
};

class ControlPolicy {
 public:
  bool inputs[4] = {false, false, false, false};
  uint64_t revision = 0;
  uint32_t session = 1;
  bool active = false;
  ControlFault fault = ControlFault::AwaitingControl;

  void resetSession(ControlFault reason) {
    for (int i = 0; i < 4; i++) inputs[i] = false;
    active = false;
    validUntilMs_ = 0;
    revision = 0;
    if (++session == 0) session = 1;
    fault = reason;
  }

  void tick(uint64_t nowMs, bool wifiConnected) {
    if (!wifiConnected && wasConnected_) resetSession(ControlFault::Disconnected);
    wasConnected_ = wifiConnected;
    if (active && nowMs >= validUntilMs_) resetSession(ControlFault::Expired);
  }

  bool accept(const DeviceCommand& command, uint64_t nowMs) {
    // Ignore a response from before a disconnect, expiry or hardware fault.
    if (command.session != session) return false;
    if (command.revision < revision) {
      resetSession(ControlFault::InvalidResponse);
      return false;
    }
    if (command.active && (command.validForMs == 0 || command.validForMs > 10000 ||
        command.requestStartedMs > nowMs || nowMs - command.requestStartedMs >= command.validForMs)) {
      resetSession(ControlFault::Expired);
      return false;
    }
    revision = command.revision;
    active = command.active;
    validUntilMs_ = active ? command.requestStartedMs + command.validForMs : 0;
    for (int i = 0; i < 4; i++) inputs[i] = active && command.inputs[i];
    fault = active ? ControlFault::None : ControlFault::AwaitingControl;
    return true;
  }

  void invalidResponse(uint32_t responseSession) {
    if (responseSession == session) resetSession(ControlFault::InvalidResponse);
  }

  bool expectedAnd() const {
    return inputs[0] && inputs[1] && inputs[2] && inputs[3];
  }

  void checkGate(bool measuredHigh) {
    if (measuredHigh != expectedAnd()) {
      if (active) resetSession(ControlFault::HardwareMismatch);
      else fault = ControlFault::HardwareMismatch;
    }
  }

  bool green(bool measuredHigh) const {
    return active && expectedAnd() && measuredHigh;
  }

 private:
  uint64_t validUntilMs_ = 0;
  bool wasConnected_ = false;
};
