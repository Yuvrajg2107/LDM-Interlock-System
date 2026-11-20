import { z } from 'zod';
import { Controller, configuration } from './controller.mjs';
import { HttpError } from './domain.mjs';
import { getStore } from './store.mjs';

async function bodyOf(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json'))
    throw new HttpError(415, 'Send application/json.');
  if (Number(req.headers['content-length'] || 0) > 8192)
    throw new HttpError(413, 'Request is too large.');
  if (req.body !== undefined) {
    const text = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(text) > 8192) throw new HttpError(413, 'Request is too large.');
    try {
      return JSON.parse(text);
    } catch {
      throw new HttpError(400, 'Invalid JSON.');
    }
  }
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > 8192) throw new HttpError(413, 'Request is too large.');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON.');
  }
}
function originCheck(req) {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) throw new HttpError(403, 'Same-origin request required.');
  const parsed = new URL(origin);
  if (parsed.host !== host || (process.env.VERCEL && parsed.protocol !== 'https:'))
    throw new HttpError(403, 'Origin is not allowed.');
}
export function createHandler({ env = process.env, store, now } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const send = (code, data) => {
      res.statusCode = code;
      res.end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const route = url.searchParams.get('route') || url.pathname.replace(/^\/api\/?/, '');
      const config = configuration(env);
      if (route === 'health' && req.method === 'GET')
        return send(200, { service: 'interlock', configured: config.ready });
      if (!config.ready) {
        if (route === 'status' && req.method === 'GET')
          return send(200, { configured: false, authenticated: false, missing: config.missing });
        throw new HttpError(503, 'Controller setup is incomplete. See Connection settings.');
      }
      const controller = new Controller({ env, store: store || getStore(env), now });
      if (route === 'device/sync' && req.method === 'POST') {
        const token = req.headers.authorization?.replace(/^Bearer /, '');
        return send(200, await controller.sync(token, await bodyOf(req)));
      }
      if (req.method !== 'GET') originCheck(req);
      const session = await controller.session(req.headers.cookie);
      const secure = env.VERCEL || env.NODE_ENV === 'production' ? '; Secure' : '';
      if (route === 'session' && req.method === 'POST') {
        const { token, expiresAt } = await controller.login(
          await bodyOf(req),
          req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown',
        );
        res.setHeader(
          'Set-Cookie',
          `interlock_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=900${secure}`,
        );
        return send(200, { ok: true, expiresAt });
      }
      if (route === 'session' && req.method === 'DELETE') {
        await controller.logout(session);
        res.setHeader(
          'Set-Cookie',
          `interlock_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`,
        );
        return send(200, { ok: true });
      }
      if (route === 'status' && req.method === 'GET') {
        if (!session) return send(200, { configured: true, authenticated: false });
        return send(200, await controller.status(session));
      }
      if (route === 'control' && req.method === 'POST')
        return send(200, await controller.control(session, await bodyOf(req)));
      throw new HttpError(404, 'API endpoint not found.');
    } catch (error) {
      if (error instanceof z.ZodError)
        return send(400, {
          error: 'Invalid request fields.',
          details: error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        });
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      // Never send provider responses, credentials or stack traces to a browser.
      console.error('API request failed:', error.name);
      return send(503, {
        error: 'Controller service unavailable. Your command was not confirmed. Please retry.',
      });
    }
  };
}
