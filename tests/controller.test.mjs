import test from 'node:test';
import assert from 'node:assert/strict';
import { Controller, configuration } from '../server/controller.mjs';
import { MemoryStore, RedisStore, FileStore } from '../server/store.mjs';
import {
  CHANNELS,
  EMPTY_INPUTS,
  OFFLINE_MS,
  derive,
  initialState,
} from '../server/domain.mjs';
import { createHandler } from '../server/http.mjs';
import { mkdtemp, readFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const env = {
  DEVICE_ID: 'test-esp32',
  DEVICE_TOKEN: 'd'.repeat(48),
  LOCAL_STORE: '1',
};
async function fixture() {
  let clock = 1800000000000;
  const store = new MemoryStore();
  const controller = new Controller({ store, env, now: () => clock });
  const report = {
    deviceId: env.DEVICE_ID,
    bootId: 'boot_session_1',
    appliedRevision: 0,
    inputs: { ...EMPTY_INPUTS },
    andGateHigh: false,
    outputs: { green: false, red: true, buzzer: true },
    uptimeMs: 1000,
  };
  const sync = async (overrides = {}) =>
    controller.sync(env.DEVICE_TOKEN, { ...report, ...overrides });
  return {
    controller,
    store,
    report,
    sync,
    advance: (ms) => {
      clock += ms;
    },
  };
}
test('configuration refuses missing or weak credentials and local storage on Vercel', () => {
  assert.equal(configuration({}).ready, false);
  assert.equal(configuration(env).ready, true);
  assert.equal(configuration({ ...env, VERCEL: '1' }).ready, false);
  assert.equal(configuration({ ...env, DEVICE_TOKEN: 'short' }).ready, false);
});
test('device write with invalid credentials fails closed', async () => {
  const f = await fixture();
  await assert.rejects(f.controller.sync('wrong', f.report), { status: 401 });
  await assert.rejects(f.controller.sync(env.DEVICE_TOKEN, { ...f.report, deviceId: 'other' }), {
    status: 403,
  });
});
test('unknown and invalid device fields cannot change state', async () => {
  const f = await fixture();
  await assert.rejects(f.sync({ inputs: { ...EMPTY_INPUTS, door: 1 } }));
  await assert.rejects(f.sync({ outputs: { green: false, red: true, buzzer: true, extra: true } }));
  assert.equal((await f.controller.status()).device.online, false);
});
test('cannot take control without a live device', async () => {
  const f = await fixture();
  await assert.rejects(f.controller.control({ action: 'claim' }), { status: 409 });
});
test('command progresses from requested to acknowledged with actual input matching', async () => {
  const f = await fixture();
  await f.sync();
  const claim = await f.controller.control({ action: 'claim' });
  const inputs = Object.fromEntries(CHANNELS.map((key) => [key, true]));
  const requested = await f.controller.control({
    action: 'set',
    expectedRevision: claim.revision,
    inputs,
  });
  assert.equal(requested.acknowledged, false);
  await f.sync({ appliedRevision: requested.revision });
  assert.equal(
    (await f.controller.status()).acknowledged,
    false,
    'Revision alone is insufficient',
  );
  assert.equal((await f.controller.status()).mismatch, true);
  assert.equal(
    (await f.controller.status()).events.some(
      (item) => item.message === `ESP32 acknowledged command #${requested.revision}.`,
    ),
    false,
  );
  const response = await f.sync({
    appliedRevision: requested.revision,
    inputs,
    andGateHigh: true,
    outputs: { green: true, red: false, buzzer: false },
  });
  assert.deepEqual(response.inputs, inputs);
  const status = await f.controller.status();
  assert.equal(status.acknowledged, true);
  assert.equal(status.mismatch, false);
});
test('stale command revisions cannot overwrite a newer command', async () => {
  const f = await fixture();
  await f.sync();
  const claim = await f.controller.control({ action: 'claim' });
  await f.controller.control({
    action: 'set',
    expectedRevision: claim.revision,
    inputs: { ...EMPTY_INPUTS, door: true },
  });
  await assert.rejects(
    f.controller.control({
      action: 'set',
      expectedRevision: claim.revision,
      inputs: { ...EMPTY_INPUTS, overload: true },
    }),
    { status: 409 },
  );
});
test('device stays controllable without browser heartbeats while online', async () => {
  const f = await fixture();
  await f.sync();
  const initial = await f.controller.status();
  await f.controller.control({
    action: 'set',
    expectedRevision: initial.revision,
    inputs: { ...EMPTY_INPUTS, door: true },
  });
  f.advance(9000);
  await f.sync();
  f.advance(9000);
  await f.sync();
  f.advance(9000);
  const response = await f.sync();
  assert.equal(response.controlActive, true);
  assert.deepEqual(response.inputs, { ...EMPTY_INPUTS, door: true });
  assert.equal(response.validForMs, OFFLINE_MS);
});
test('device disconnection resets inputs LOW and cannot replay an all-safe state', async () => {
  const f = await fixture();
  await f.sync();
  const initial = await f.controller.status();
  await f.controller.control({
    action: 'set',
    expectedRevision: initial.revision,
    inputs: Object.fromEntries(CHANNELS.map((key) => [key, true])),
  });
  f.advance(OFFLINE_MS + 1);
  const response = await f.sync();
  assert.deepEqual(response.inputs, EMPTY_INPUTS);
});
test('device restart resets inputs LOW; out-of-order reports are rejected', async () => {
  const f = await fixture();
  await f.sync();
  const initial = await f.controller.status();
  await f.controller.control({
    action: 'set',
    expectedRevision: initial.revision,
    inputs: Object.fromEntries(CHANNELS.map((key) => [key, true])),
  });
  const response = await f.sync({ bootId: 'new_boot_123', uptimeMs: 100 });
  assert.deepEqual(response.inputs, EMPTY_INPUTS);
  await assert.rejects(f.sync({ bootId: 'new_boot_123', uptimeMs: 90 }), { status: 409 });
});
test('release clears inputs LOW', async () => {
  const f = await fixture();
  await f.sync();
  const initial = await f.controller.status();
  await f.controller.control({
    action: 'set',
    expectedRevision: initial.revision,
    inputs: { ...EMPTY_INPUTS, door: true },
  });
  await f.controller.control({ action: 'release' });
  assert.deepEqual((await f.sync()).inputs, EMPTY_INPUTS);
});
test('all 16 hardware combinations satisfy the four-input truth table', () => {
  for (let bits = 0; bits < 16; bits++) {
    const state = initialState();
    const inputs = Object.fromEntries(CHANNELS.map((key, i) => [key, !!(bits & (1 << i))]));
    const high = bits === 15;
    state.desired = inputs;
    state.device = {
      lastSeen: 100,
      bootId: 'boot_12345',
      report: {
        appliedRevision: 0,
        inputs,
        andGateHigh: high,
        outputs: { green: high, red: !high, buzzer: !high },
      },
    };
    assert.equal(derive(state, 100).mismatch, false);
    state.device.report.andGateHigh = !high;
    assert.equal(derive(state, 100).mismatch, true);
  }
});
test('events are bounded to 200 entries', async () => {
  const f = await fixture();
  await f.sync();
  let status = await f.controller.control({ action: 'claim' });
  for (let i = 0; i < 220; i++)
    status = await f.controller.control({
      action: 'set',
      expectedRevision: status.revision,
      inputs: { ...EMPTY_INPUTS, door: i % 2 === 0 },
    });
  assert.equal(status.events.length, 200);
});
test('Redis retries a conflicting CAS instead of losing a write', async () => {
  const store = new RedisStore('https://example.upstash.io', 'test');
  let reads = 0;
  store.send = async (args) => {
    if (args[0] === 'GET') return ++reads === 1 ? null : JSON.stringify({ data: { count: 5 } });
    return reads === 1 ? 0 : 1;
  };
  const count = await store.update(
    'key',
    () => ({ count: 0 }),
    (value) => ++value.count,
  );
  assert.equal(count, 6);
  assert.equal(reads, 2);
});
test('file store persists data and serializes concurrent updates', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'interlock-test-'));
  const file = join(dir, 'state.json');
  try {
    const store = new FileStore(file);
    await Promise.all(
      Array.from({ length: 20 }, () =>
        store.update(
          'test',
          () => ({ count: 0 }),
          (value) => ++value.count,
        ),
      ),
    );
    assert.equal(JSON.parse(await readFile(file, 'utf8')).test.count, 20);
  } finally {
    await unlink(file);
    await rmdir(dir);
  }
});
async function http(
  handler,
  route,
  { method = 'GET', body, cookie, origin, authorization, contentType = 'application/json' } = {},
) {
  const req = {
    url: `/api/${route}`,
    method,
    body,
    headers: {
      host: '127.0.0.1:5173',
      'content-type': contentType,
      ...(origin ? { origin } : {}),
      ...(cookie ? { cookie } : {}),
      ...(authorization ? { authorization } : {}),
    },
    socket: { remoteAddress: 'test' },
  };
  const headers = {};
  let result;
  const res = {
    setHeader: (key, value) => {
      headers[key] = value;
    },
    end: (text) => {
      result = JSON.parse(text);
    },
  };
  await handler(req, res);
  return { status: res.statusCode, result, headers };
}
test('HTTP rejects cross-origin control and invalid payloads', async () => {
  const handler = createHandler({ env, store: new MemoryStore() });
  assert.equal(
    (
      await http(handler, 'control', {
        method: 'POST',
        body: { action: 'claim' },
        origin: 'https://evil.example',
      })
    ).status,
    403,
  );
  assert.equal(
    (await http(handler, 'control', { method: 'POST', body: { action: 'claim' } })).status,
    403,
  );
  assert.equal(
    (
      await http(handler, 'control', {
        method: 'POST',
        body: { action: 'claim' },
        origin: 'http://127.0.0.1:5173',
        contentType: 'text/plain',
      })
    ).status,
    415,
  );
  assert.equal(
    (
      await http(handler, 'control', {
        method: 'POST',
        body: '{bad',
        origin: 'http://127.0.0.1:5173',
      })
    ).status,
    400,
  );
});
test('HTTP status works directly and does not expose credentials', async () => {
  const handler = createHandler({ env, store: new MemoryStore() });
  const status = await http(handler, 'status');
  assert.equal(status.status, 200);
  assert.equal(status.result.authenticated, true);
  assert.equal(JSON.stringify(status.result).includes(env.DEVICE_TOKEN), false);
});
test('cloud deployments without storage stay unconfigured instead of pretending to save', async () => {
  const handler = createHandler({ env: { ...env, VERCEL: '1' }, store: new MemoryStore() });
  assert.equal((await http(handler, 'status')).result.configured, false);
  const result = await http(handler, 'device/sync', { method: 'POST', body: {} });
  assert.equal(result.status, 503);
});

test('firmware reset diagnostics persist after a later healthy report', async () => {
  const f = await fixture();
  await f.sync();
  await f.controller.control({ action: 'claim' });
  const detail = {
    reason: 'Physical HC08 output disagrees with applied inputs',
    uptimeMs: 1200,
    revision: 2,
    inputs: { door: true, emergency: true, temperature: true, overload: true },
    gpioLevels: { ...EMPTY_INPUTS },
    andGateHigh: false,
  };
  await f.sync({
    bootId: 'new_gpio_fault_session',
    diagnostics: { firmware: '1.0.1', gpioLevels: { ...EMPTY_INPUTS }, lastReset: detail },
    uptimeMs: 1300,
  });
  let status = await f.controller.status();
  assert.deepEqual(status.desired, EMPTY_INPUTS);
  assert.deepEqual(status.lastDeviceFault.detail, detail);
  assert.match(status.lastControlRelease.message, /HC08/);
  assert(status.events.some((item) => item.message.includes('Applied 1111, GPIO 0000, AND 0')));
  const faults = status.events.filter((item) =>
    item.message.startsWith('Device control reset:'),
  ).length;
  await f.sync({
    bootId: 'new_gpio_fault_session',
    appliedRevision: status.revision,
    uptimeMs: 1400,
    diagnostics: { firmware: '1.0.1', gpioLevels: { ...EMPTY_INPUTS }, lastReset: detail },
  });
  status = await f.controller.status();
  assert.deepEqual(status.lastDeviceFault.detail, detail);
  assert.equal(
    status.events.filter((item) => item.message.startsWith('Device control reset:')).length,
    faults,
  );
});

test('GPIO pad disagreement cannot be acknowledged as applied', async () => {
  const f = await fixture();
  await f.sync();
  const claim = await f.controller.control({ action: 'claim' });
  const desired = { ...EMPTY_INPUTS, door: true };
  const command = await f.controller.control({
    action: 'set',
    expectedRevision: claim.revision,
    inputs: desired,
  });
  await f.sync({
    appliedRevision: command.revision,
    inputs: desired,
    diagnostics: { firmware: '1.0.1', gpioLevels: { ...EMPTY_INPUTS }, lastReset: null },
  });
  const status = await f.controller.status();
  assert.equal(status.acknowledged, false);
  assert.equal(status.mismatch, true);
});

test('visible browser heartbeats keep control beyond one minute', async () => {
  const f = await fixture();
  await f.sync();
  await f.controller.control({ action: 'claim' });
  for (let i = 0; i < 18; i++) {
    f.advance(5000);
    await f.sync({ uptimeMs: 1000 + (i + 1) * 5000 });
    const state = await f.controller.control({ action: 'heartbeat' });
    assert.equal(state.control.owned, true);
  }
  const status = await f.controller.status();
  assert.equal(status.control.active, true);
  assert.equal(status.lastControlRelease, null);
});
