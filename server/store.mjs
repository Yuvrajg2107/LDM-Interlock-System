import { randomUUID } from 'node:crypto';

// Compare-and-swap makes concurrent serverless invocations safe. Never store live state in a module variable.
const CAS =
  "local v=redis.call('GET',KEYS[1]); if (not v and ARGV[1]=='__missing__') or v==ARGV[1] then redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]); return 1 end; return 0";
export class RedisStore {
  constructor(url, token) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.upstash.io'))
      throw new Error('Use an HTTPS Upstash REST URL.');
    this.url = parsed.origin;
    this.token = token;
  }
  async send(args) {
    const response = await fetch(this.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Storage unavailable');
    const result = await response.json();
    if (result.error) throw new Error('Storage command failed');
    return result.result;
  }
  async update(key, create, mutate, ttl = 60 * 60 * 24 * 30) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const raw = await this.send(['GET', key]);
      const value = raw ? JSON.parse(raw).data : create();
      const result = mutate(value);
      const next = JSON.stringify({ version: randomUUID(), data: value });
      if (await this.send(['EVAL', CAS, 1, key, raw ?? '__missing__', next, ttl])) return result;
    }
    throw new Error('Storage busy. Please retry.');
  }
}

export class MemoryStore {
  constructor() {
    this.data = new Map();
  }
  async update(key, create, mutate) {
    const value = structuredClone(this.data.has(key) ? this.data.get(key) : create());
    const result = mutate(value);
    this.data.set(key, value);
    return result;
  }
}

// Local-only file store. A cloud deployment refuses this adapter.
export class FileStore extends MemoryStore {
  constructor(path) {
    super();
    this.path = path;
    this.queue = Promise.resolve();
  }
  async update(key, create, mutate) {
    const task = this.queue.then(async () => {
      const fs = await import('node:fs/promises');
      const { dirname } = await import('node:path');
      try {
        this.data = new Map(Object.entries(JSON.parse(await fs.readFile(this.path, 'utf8'))));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const result = await super.update(key, create, mutate);
      await fs.mkdir(dirname(this.path), { recursive: true });
      await fs.writeFile(`${this.path}.tmp`, JSON.stringify(Object.fromEntries(this.data)), {
        mode: 0o600,
      });
      await fs.rename(`${this.path}.tmp`, this.path);
      return result;
    });
    this.queue = task.catch(() => {});
    return task;
  }
}

let instance;
export function getStore(env = process.env) {
  if (instance) return instance;
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN)
    instance = new RedisStore(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN);
  else if (env.LOCAL_STORE === '1' && !env.VERCEL && env.NODE_ENV !== 'production')
    instance = new FileStore('.local/state.json');
  else throw new Error('Cloud storage is not configured.');
  return instance;
}
