import { access, writeFile } from 'node:fs/promises';
process.loadEnvFile('.env.local');
if (!process.env.DEVICE_ID || !process.env.DEVICE_TOKEN) {
  throw new Error('Device credentials are missing from .env.local.');
}
const target = 'firmware/InterlockESP32/secrets.h';
try {
  await access(target);
  console.error('secrets.h already exists; it was not overwritten.');
  process.exit(1);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const header = `#pragma once\n\n// PRIVATE: excluded from Git and Vercel. Enter the hotspot password locally.\nstatic const char WIFI_SSID[] = "vivo V29 Pro";\nstatic const char WIFI_PASSWORD[] = "ENTER_YOUR_WIFI_PASSWORD";\nstatic const char DEVICE_ID[] = ${JSON.stringify(process.env.DEVICE_ID)};\nstatic const char DEVICE_TOKEN[] = ${JSON.stringify(process.env.DEVICE_TOKEN)};\n`;
await writeFile(target, header, { flag: 'wx', mode: 0o600 });
console.log(
  'Prepared private firmware secrets.h with the device token. Set the Wi-Fi password locally. No secrets were printed.',
);
