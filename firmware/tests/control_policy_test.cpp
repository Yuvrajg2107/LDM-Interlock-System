#include <assert.h>
#include <iostream>
#include "../InterlockESP32/ControlPolicy.h"

static DeviceCommand safeCommand(const ControlPolicy& policy, uint64_t start = 100) {
  DeviceCommand command;
  command.session = policy.session;
  command.revision = 4;
  command.active = true;
  command.requestStartedMs = start;
  command.validForMs = 10000;
  for (int i = 0; i < 4; i++) command.inputs[i] = true;
  return command;
}
int main() {
  int checks = 0;
  {
    ControlPolicy policy;
    assert(!policy.active && !policy.expectedAnd() && !policy.green(true)); checks++;
    auto command = safeCommand(policy);
    assert(policy.accept(command, 200) && policy.green(true)); checks++;
    policy.tick(10099, true); assert(policy.active); checks++;
    policy.tick(10100, true); assert(!policy.active && !policy.expectedAnd() && policy.session == 2); checks++;
    assert(!policy.accept(command, 10101) && !policy.active); checks++;
  }
  {
    ControlPolicy policy;
    auto command = safeCommand(policy);
    assert(!policy.accept(command, 10100) && !policy.active); checks++;
    command = safeCommand(policy, 20000);
    assert(!policy.accept(command, 19999)); checks++;
  }
  {
    ControlPolicy policy;
    policy.tick(100, true);
    auto command = safeCommand(policy);
    policy.accept(command, 110);
    policy.tick(120, false);
    assert(!policy.active && policy.session == 2 && policy.fault == ControlFault::Disconnected); checks++;
    assert(!policy.accept(command, 130)); checks++;
  }
  {
    ControlPolicy policy;
    auto command = safeCommand(policy);
    policy.accept(command, 120);
    policy.checkGate(false);
    assert(!policy.active && !policy.expectedAnd() && policy.fault == ControlFault::HardwareMismatch); checks++;
  }
  {
    ControlPolicy policy;
    auto command = safeCommand(policy);
    policy.accept(command, 120);
    command.revision = 3;
    assert(!policy.accept(command, 130) && !policy.active); checks++;
  }
  {
    ControlPolicy policy;
    auto command = safeCommand(policy);
    policy.accept(command, 120);
    command.active = false;
    command.validForMs = 0;
    command.revision = 5;
    policy.accept(command, 130);
    assert(!policy.active && !policy.expectedAnd() && policy.revision == 5); checks++;
  }
  for (int bits = 0; bits < 16; bits++) {
    ControlPolicy policy;
    auto command = safeCommand(policy);
    for (int i = 0; i < 4; i++) command.inputs[i] = (bits & (1 << i)) != 0;
    policy.accept(command, 120);
    const bool high = bits == 15;
    policy.checkGate(high);
    assert(policy.expectedAnd() == high && policy.green(high) == high && policy.active); checks++;
  }
  {
    ControlPolicy policy;
    auto command = safeCommand(policy, 4294967200ULL);
    policy.accept(command, 4294967300ULL);
    policy.tick(4294977199ULL, true);
    assert(policy.active); checks++;
    policy.tick(4294977200ULL, true);
    assert(!policy.active); checks++;
  }
  {
    ControlPolicy policy;
    auto command = safeCommand(policy);
    command.validForMs = 10001;
    assert(!policy.accept(command, 101)); checks++;
    command = safeCommand(policy);
    policy.accept(command, 120);
    policy.invalidResponse(policy.session - 1);
    assert(policy.active); checks++;
    policy.invalidResponse(policy.session);
    assert(!policy.active && policy.fault == ControlFault::InvalidResponse); checks++;
  }
  std::cout << checks << " control-policy checks passed. No physical hardware tested.\n";
}
