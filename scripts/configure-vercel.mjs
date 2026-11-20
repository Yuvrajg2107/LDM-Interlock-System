import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { configuration } from '../server/controller.mjs';

await access('.env.local');
process.loadEnvFile('.env.local');
const config = configuration({ ...process.env, VERCEL: '1' });
if (!config.ready) {
  console.error(`Missing deployment configuration: ${config.missing.join(', ')}`);
  process.exit(1);
}
const names = [
  'DEVICE_ID',
  'DEVICE_TOKEN',
  'SESSION_SECRET',
  'DASHBOARD_PASSWORD_HASH',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
];
for (const target of ['production,preview']) {
  for (const name of names) {
    await new Promise((resolve, reject) => {
      // Only fixed names enter the command. Secret values travel over stdin, never shell arguments.
      const args = [
        '--yes',
        'vercel',
        'env',
        'add',
        name,
        '--environment',
        target,
        '--force',
        '--sensitive',
        '--yes',
      ];
      const child =
        process.platform === 'win32'
          ? spawn('cmd.exe', ['/d', '/s', '/c', `npx ${args.join(' ')}`], {
              stdio: ['pipe', 'pipe', 'pipe'],
              windowsHide: true,
            })
          : spawn('npx', args, { stdio: ['pipe', 'pipe', 'pipe'] });
      child.stdout.resume();
      child.stderr.resume();
      child.stdin.end(process.env[name]);
      child.on('error', () => reject(new Error(`Could not configure ${name}`)));
      child.on('close', (code) =>
        code === 0
          ? resolve()
          : reject(new Error(`Could not configure ${name}; Vercel exit ${code}`)),
      );
    });
    console.log(`Configured ${name} for ${target}.`);
  }
}
console.log('Server environment configured. Redeploy to apply. No secrets were printed.');
