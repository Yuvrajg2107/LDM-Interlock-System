import { randomBytes } from 'node:crypto';
import { writeFile, mkdir, access } from 'node:fs/promises';
import bcrypt from 'bcryptjs';

try {
  await access('.env.local');
  console.error('.env.local already exists. It was not changed.');
  process.exit(1);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const password = randomBytes(18).toString('base64url');
const deviceToken = randomBytes(32).toString('base64url');
const hash = await bcrypt.hash(password, 12);
const env = `# Private credentials. Never commit this file.\nLOCAL_STORE=1\nDEVICE_ID=ldm-esp32-01\nDEVICE_TOKEN=${deviceToken}\nSESSION_SECRET=${randomBytes(48).toString('base64url')}\nDASHBOARD_PASSWORD_HASH='${hash}'\n`;
await writeFile('.env.local', env, { flag: 'wx', mode: 0o600 });
await mkdir('.local', { recursive: true });
await writeFile(
  '.local/ACCESS.txt',
  `INTERLOCK — PRIVATE ACCESS\n\nOperator password: ${password}\nDevice ID: ldm-esp32-01\nDevice token: ${deviceToken}\n\nLocal website: http://127.0.0.1:5173\nCopy server variables from .env.local into Vercel.\nAdd Upstash REST URL/token for cloud storage; never deploy LOCAL_STORE=1.\nThe browser never needs the device token or database token.\n`,
  { flag: 'wx', mode: 0o600 },
);
console.log('Created .env.local and .local/ACCESS.txt. Credentials were not printed.');
