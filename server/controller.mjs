import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import {
  CHANNELS,
  EMPTY_INPUTS,
  HttpError,
  LEASE_MS,
  OFFLINE_MS,
  SESSION_MS,
  command,
  derive,
  event,
  expire,
  initialState,
  inputsSchema,
  isOnline,
  syncSchema,
} from './domain.mjs';

const controlSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('claim') }).strict(),
  z.object({ action: z.literal('heartbeat') }).strict(),
  z.object({ action: z.literal('release') }).strict(),
  z
    .object({
      action: z.literal('set'),
      inputs: inputsSchema,
      expectedRevision: z.number().int().min(0),
    })
    .strict(),
]);
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export function equalSecret(a, b) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)))
  );
}
export function configuration(env) {
  const missing = ['DASHBOARD_PASSWORD_HASH', 'SESSION_SECRET', 'DEVICE_TOKEN', 'DEVICE_ID'].filter(
    (key) => !env[key],
  );
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
    if (env.LOCAL_STORE !== '1' || env.VERCEL || env.NODE_ENV === 'production')
      missing.push('UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN');
  }
  if (env.SESSION_SECRET && env.SESSION_SECRET.length < 32)
    missing.push('SESSION_SECRET (minimum 32 characters)');
  if (env.DEVICE_TOKEN && env.DEVICE_TOKEN.length < 32)
    missing.push('DEVICE_TOKEN (minimum 32 characters)');
  if (env.DASHBOARD_PASSWORD_HASH && !/^\$2[aby]\$\d{2}\$/.test(env.DASHBOARD_PASSWORD_HASH))
    missing.push('DASHBOARD_PASSWORD_HASH (bcrypt hash required)');
  return { ready: missing.length === 0, missing: [...new Set(missing)] };
}
export class Controller {
  constructor({ store, env, now = Date.now }) {
    this.store = store;
    this.env = env;
    this.now = now;
    this.key = `interlock:v1:${env.DEVICE_ID}`;
  }
  async session(cookie) {
    const raw = cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('interlock_session='))
      ?.slice(18);
    if (!raw) return null;
    try {
      const { payload } = await jwtVerify(raw, new TextEncoder().encode(this.env.SESSION_SECRET), {
        algorithms: ['HS256'],
        issuer: 'interlock',
        audience: 'dashboard',
        currentDate: new Date(this.now()),
      });
      return typeof payload.sub === 'string' ? payload.sub : null;
    } catch {
      return null;
    }
  }
  async login(body, ip) {
    const { password } = z
      .object({ password: z.string().min(1).max(200) })
      .strict()
      .parse(body);
    const now = this.now();
    const allowed = await this.store.update(
      `${this.key}:login:${digest(ip)}`,
      () => ({ count: 0, resetAt: now + 900000 }),
      (entry) => {
        if (entry.resetAt <= now) {
          entry.count = 0;
          entry.resetAt = now + 900000;
        }
        entry.count++;
        return entry.count <= 8;
      },
      900,
    );
    if (!allowed) throw new HttpError(429, 'Too many sign-in attempts. Try again in 15 minutes.');
    if (!(await bcrypt.compare(password, this.env.DASHBOARD_PASSWORD_HASH)))
      throw new HttpError(401, 'Incorrect operator password.');
    const id = randomUUID();
    await this.store.update(this.key, initialState, (state) => {
      expire(state, now);
      if (Object.keys(state.sessions).length >= 20)
        throw new HttpError(429, 'Too many active operator sessions. Try again later.');
      state.sessions[id] = { expiresAt: now + SESSION_MS };
      event(state, 'session', 'Operator signed in.', now);
    });
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(id)
      .setIssuer('interlock')
      .setAudience('dashboard')
      .setIssuedAt(Math.floor(now / 1000))
      .setExpirationTime(Math.floor((now + SESSION_MS) / 1000))
      .sign(new TextEncoder().encode(this.env.SESSION_SECRET));
    return { token, expiresAt: now + SESSION_MS };
  }
  async operator(sessionId, mutate) {
    return this.store.update(this.key, initialState, (state) => {
      const now = this.now();
      expire(state, now);
      if (!sessionId || !state.sessions[sessionId])
        throw new HttpError(401, 'Sign in to access the controller.');
      return mutate(state, now);
    });
  }
  async status(id) {
    return this.operator(id, (state, now) => derive(state, id, now));
  }
  async logout(id) {
    return this.operator(id, (state, now) => {
      if (state.lease?.owner === id) {
        state.lease = null;
        command(state, EMPTY_INPUTS, now);
        event(state, 'fault', 'Operator signed out. All inputs requested LOW.', now);
        state.lastControlRelease = { message: 'Operator signed out.', at: now };
      }
      delete state.sessions[id];
      return { ok: true };
    });
  }
  async control(id, body) {
    const value = controlSchema.parse(body);
    return this.operator(id, (state, now) => {
      if (value.action === 'claim') {
        if (!isOnline(state, now))
          throw new HttpError(409, 'Connect the ESP32 before taking control.');
        if (state.lease && state.lease.owner !== id)
          throw new HttpError(409, 'Another operator has control.');
        if (!state.lease) {
          state.lease = { owner: id, expiresAt: now + LEASE_MS };
          command(state, EMPTY_INPUTS, now);
          event(state, 'session', 'Control acquired. All inputs start LOW.', now);
        }
      } else {
        if (!state.lease || state.lease.owner !== id)
          throw new HttpError(409, 'Take control before sending commands.');
        if (value.action === 'release') {
          state.lease = null;
          command(state, EMPTY_INPUTS, now);
          event(state, 'fault', 'Control released. All inputs requested LOW.', now);
          state.lastControlRelease = { message: 'Operator released control.', at: now };
        } else if (value.action === 'set') {
          if (value.expectedRevision !== state.revision)
            throw new HttpError(
              409,
              'The command changed in another request. Refresh and try again.',
            );
          const changed = CHANNELS.filter((key) => state.desired[key] !== value.inputs[key]);
          if (changed.length) {
            command(state, value.inputs, now);
            event(
              state,
              changed.some((key) => !value.inputs[key]) ? 'fault' : 'command',
              changed.map((key) => `${key}: ${value.inputs[key] ? 'HIGH' : 'LOW'}`).join(' · '),
              now,
            );
          }
        }
      }
      if (state.lease) state.lease.expiresAt = now + LEASE_MS;
      return derive(state, id, now);
    });
  }
  async sync(token, body) {
    if (!equalSecret(token, this.env.DEVICE_TOKEN))
      throw new HttpError(401, 'Invalid device credentials.');
    const report = syncSchema.parse(body);
    if (report.deviceId !== this.env.DEVICE_ID)
      throw new HttpError(403, 'Device is not registered.');
    return this.store.update(this.key, initialState, (state) => {
      const now = this.now();
      expire(state, now);
      const newBoot = state.device.bootId !== report.bootId;
      const wasOnline = isOnline(state, now);
      const previous = state.device.report;
      if (!newBoot && previous && report.uptimeMs < previous.uptimeMs)
        throw new HttpError(409, 'Out-of-order device report.');
      if (newBoot) {
        if (state.lease)
          state.lastControlRelease = {
            message:
              report.diagnostics?.lastReset?.reason ||
              'ESP32 connection session reset. The old firmware did not preserve a detailed reset cause.',
            at: now,
          };
        state.lease = null;
        command(state, EMPTY_INPUTS, now);
        event(
          state,
          'device',
          'ESP32 connected with a new boot session. Fresh control required.',
          now,
        );
      } else if (!wasOnline) event(state, 'device', 'ESP32 connection restored.', now);
      if (report.appliedRevision > state.revision)
        throw new HttpError(409, 'Device revision is ahead of the server. Restart the device.');
      state.device = { bootId: report.bootId, lastSeen: now, report };
      const reset = report.diagnostics?.lastReset;
      if (
        reset &&
        (state.lastDeviceFault?.bootId !== report.bootId ||
          JSON.stringify(state.lastDeviceFault?.detail) !== JSON.stringify(reset))
      ) {
        state.lastDeviceFault = { bootId: report.bootId, detail: reset, at: now };
        const bits = (values) => CHANNELS.map((key) => Number(values[key])).join('');
        event(
          state,
          'fault',
          `Device control reset: ${reset.reason}. Applied ${bits(reset.inputs)}, GPIO ${bits(reset.gpioLevels)}, AND ${Number(reset.andGateHigh)}.`,
          now,
        );
      }
      if (
        report.appliedRevision === state.revision &&
        CHANNELS.every((key) => report.inputs[key] === state.desired[key]) &&
        (previous?.appliedRevision !== report.appliedRevision ||
          CHANNELS.some((key) => previous.inputs[key] !== state.desired[key]))
      )
        event(state, 'applied', `ESP32 acknowledged command #${state.revision}.`, now);
      if (previous && report.andGateHigh !== previous.andGateHigh)
        event(
          state,
          report.andGateHigh ? 'applied' : 'fault',
          `Hardware AND output changed to ${report.andGateHigh ? 'HIGH' : 'LOW'}.`,
          now,
        );
      const active = !!state.lease && state.lease.expiresAt > now;
      return {
        deviceId: this.env.DEVICE_ID,
        revision: state.revision,
        inputs: active ? state.desired : { ...EMPTY_INPUTS },
        controlActive: active,
        validForMs: active ? Math.min(OFFLINE_MS, state.lease.expiresAt - now) : 0,
        maxOfflineMs: OFFLINE_MS,
        pollAfterMs: 2000,
        serverTime: now,
      };
    });
  }
}
