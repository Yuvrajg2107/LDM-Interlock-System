import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

try {
  process.loadEnvFile('.env.local');
} catch {
  /* No local secrets in clean CI. */
}
const values = Object.entries(process.env)
  .filter(
    ([key, value]) =>
      /TOKEN|SECRET|PASSWORD_HASH|REDIS_REST_URL|KV_REST_API_URL|KV_URL|REDIS_URL/.test(key) &&
      value.length >= 20,
  )
  .map(([, value]) => value);
try {
  const access = await readFile('.local/ACCESS.txt', 'utf8');
  const password = access.match(/Operator password: (.+)/)?.[1]?.trim();
  if (password) values.push(password);
} catch {
  /* No generated access file in a clean checkout. */
}
const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { encoding: 'utf8' },
)
  .split('\0')
  .filter(Boolean);
async function walk(dir) {
  try {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(join(dir, entry.name));
      else files.push(join(dir, entry.name));
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
await walk('dist');
for (const file of files) {
  const text = await readFile(file, 'utf8');
  if (values.some((value) => text.includes(value)))
    throw new Error(`Generated secret found in ${file}. Publication stopped.`);
}
console.log('No generated secrets found in tracked source or built frontend.');
