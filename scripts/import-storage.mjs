import { readFile, appendFile } from 'node:fs/promises';
process.loadEnvFile('.env.cloud');
const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
if (!url || !token) throw new Error('The cloud file does not contain Redis REST credentials.');
const current = await readFile('.env.local', 'utf8');
if (/^UPSTASH_REDIS_REST_URL=/m.test(current))
  throw new Error('Storage configuration already exists; file was not changed.');
await appendFile(
  '.env.local',
  `\nUPSTASH_REDIS_REST_URL=${url}\nUPSTASH_REDIS_REST_TOKEN=${token}\n`,
);
console.log('Imported cloud storage into ignored .env.local. No secrets were printed.');
