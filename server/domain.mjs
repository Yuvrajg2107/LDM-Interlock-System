import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const CHANNELS = ['door', 'emergency', 'temperature', 'overload'];
export const EMPTY_INPUTS = Object.freeze({
  door: false,
  emergency: false,
  temperature: false,
  overload: false,
});
export const LEASE_MS = 20000;
export const OFFLINE_MS = 10000;
export const SESSION_MS = 15 * 60 * 1000;
export const inputsSchema = z
  .object(Object.fromEntries(CHANNELS.map((key) => [key, z.boolean()])))
  .strict();
export const resetDiagnosticSchema = z
  .object({
    reason: z.string().min(1).max(160),
    uptimeMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    inputs: inputsSchema,
    gpioLevels: inputsSchema,
    andGateHigh: z.boolean(),
  })
  .strict();
export const syncSchema = z
  .object({
    deviceId: z.string().min(1).max(64),
    bootId: z.string().regex(/^[a-zA-Z0-9_-]{8,64}$/),
    appliedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    inputs: inputsSchema,
    andGateHigh: z.boolean(),
    outputs: z.object({ green: z.boolean(), red: z.boolean(), buzzer: z.boolean() }).strict(),
    uptimeMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    faultReason: z.string().max(160).optional(),
    diagnostics: z
      .object({
        firmware: z.string().min(1).max(32),
        gpioLevels: inputsSchema,
        lastReset: resetDiagnosticSchema.nullable(),
      })
      .strict()
      .optional(),
  })
  .strict();
export function initialState() {
  return {
    revision: 0,
    desired: { ...EMPTY_INPUTS },
    commandedAt: null,
    lease: null,
    device: { bootId: null, lastSeen: null, report: null },
    events: [],
    sessions: {},
    lastDeviceFault: null,
    lastControlRelease: null,
  };
}
export function event(state, type, message, now) {
  state.events.unshift({ id: randomUUID(), type, message, at: now });
  state.events = state.events.slice(0, 200);
}
export function command(state, inputs, now) {
  state.revision += 1;
  state.desired = { ...inputs };
  state.commandedAt = now;
}
export function expire(state, now) {
  for (const [id, session] of Object.entries(state.sessions)) {
    if (session.expiresAt <= now) delete state.sessions[id];
  }
  if (state.lease && (state.lease.expiresAt <= now || !state.sessions[state.lease.owner])) {
    state.lease = null;
    command(state, EMPTY_INPUTS, now);
    event(state, 'fault', 'Control session expired. All inputs requested LOW.', now);
    state.lastControlRelease = {
      message: 'Browser control heartbeat or operator session expired.',
      at: now,
    };
  }
  if (state.lease && (!state.device.lastSeen || now - state.device.lastSeen > OFFLINE_MS)) {
    state.lease = null;
    command(state, EMPTY_INPUTS, now);
    event(state, 'fault', 'Device connection lost. Control released.', now);
    state.lastControlRelease = {
      message: 'ESP32 stopped reporting for more than 10 seconds.',
      at: now,
    };
  }
}
export function isOnline(state, now) {
  return state.device.lastSeen !== null && now - state.device.lastSeen <= OFFLINE_MS;
}
export function derive(state, sessionId, now) {
  const online = isOnline(state, now);
  const report = state.device.report;
  const active = !!state.lease && state.lease.expiresAt > now && online;
  const acknowledged =
    online &&
    report?.appliedRevision === state.revision &&
    CHANNELS.every((key) => report.inputs[key] === state.desired[key]) &&
    (!report.diagnostics ||
      CHANNELS.every((key) => report.diagnostics.gpioLevels[key] === state.desired[key]));
  const mismatch =
    !!report &&
    ((report.diagnostics &&
      CHANNELS.some((key) => report.diagnostics.gpioLevels[key] !== report.inputs[key])) ||
      (report.appliedRevision === state.revision &&
        CHANNELS.some((key) => report.inputs[key] !== state.desired[key])) ||
      report.andGateHigh !== CHANNELS.every((key) => report.inputs[key]) ||
      report.outputs.green !== report.andGateHigh ||
      report.outputs.red === report.andGateHigh ||
      report.outputs.buzzer === report.andGateHigh);
  return {
    configured: true,
    authenticated: !!sessionId,
    serverTime: now,
    desired: state.desired,
    revision: state.revision,
    commandedAt: state.commandedAt,
    device: { ...state.device, online },
    control: {
      active,
      owned: active && state.lease.owner === sessionId,
      expiresAt: active ? state.lease.expiresAt : null,
    },
    acknowledged,
    mismatch,
    events: state.events,
    lastDeviceFault: state.lastDeviceFault ?? null,
    lastControlRelease: state.lastControlRelease ?? null,
    limits: { leaseMs: LEASE_MS, offlineMs: OFFLINE_MS, pollMs: 2000 },
  };
}
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
