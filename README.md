# Interlock control console

A React + TypeScript dashboard for a four-input, website-controlled ESP32 / SN74HC08N classroom prototype. White surfaces, forest-green accents, responsive laptop/mobile layouts, and a visible path from requested inputs to measured AND-gate feedback.

Website: [ldm-interlock.vercel.app](https://ldm-interlock.vercel.app). Source: [Yuvrajg2107/LDM-Interlock-System](https://github.com/Yuvrajg2107/LDM-Interlock-System).

**React with Vite, not Next.js.** Node.js Vercel Functions provide the API. Upstash Redis stores commands, acknowledgements, operator sessions, login limits and the latest 200 events. Local development can use an ignored JSON file.

## What works

- Four named safety-condition switches; `true` always means safe.
- Password sign-in with bcrypt and a 15-minute HttpOnly, SameSite session cookie.
- One controlling operator at a time; other signed-in sessions can monitor.
- Atomic storage updates and revision checks to prevent lost/stale writes.
- Separate requested values, reported applied inputs and measured GPIO18 feedback.
- Pending/acknowledged commands, hardware disagreement detection and stale feedback states.
- Control lease renewed every five seconds while the page is visible; expires after 20 seconds.
- Ten-second device offline limit; device reboot or reconnection requires fresh control.
- Activity filters, CSV export, wiring reference, full truth table and connection documentation.
- Cloud deployments remain unconfigured when secrets/storage are missing. They never pretend to save commands.

The four conditions are **simulated website inputs**. There is no real temperature or door measurement, no physical-switch mode and no physical confirmation that an LED lit or a buzzer sounded. Reported output states describe firmware GPIO commands. This is an educational prototype, not an industrial safety controller.

## Run locally

Use Node.js 24. The Vercel runtime and GitHub checks use the same major version.

```powershell
npm ci
npm run credentials
npm run dev
```

Open `http://127.0.0.1:5173`. The credentials command creates `.env.local` and `.local/ACCESS.txt` and refuses to overwrite an existing credential file. Open the access file locally to find the operator password and device token. Both paths are ignored by Git. The development API listens on `127.0.0.1:3001`; Vite proxies `/api` requests.

The page starts without fabricated readings. Until a real ESP32 sends a report, the device is disconnected and switches cannot be changed. The hardware communication protocol is documented in [docs/API.md](docs/API.md).

## Vercel deployment

1. Push this repository to your GitHub account.
2. Import that same repository into Vercel. Choose **Vite**, build command `npm run build`, output directory `dist`.
3. Create a free Upstash Redis resource from Vercel's Storage/Marketplace page. Disable automatic paid upgrades. Connect it to this Vercel project.
4. Add the environment variables below for production and any preview environment you use. Generate the project secrets with `npm run credentials`, then transfer them privately. Never use a `VITE_` prefix for secrets.
5. Deploy/redeploy. Sign in with the generated operator password.
6. Configure ESP32 firmware with the deployed origin, device ID and device token. The frontend does not require any API key.

| Variable                   | Purpose                                           |
| -------------------------- | ------------------------------------------------- |
| `DEVICE_ID`                | Registered device, initially `ldm-esp32-01`       |
| `DEVICE_TOKEN`             | Random token, minimum 32 characters; ESP32 only   |
| `SESSION_SECRET`           | Random secret, minimum 32 characters; server only |
| `DASHBOARD_PASSWORD_HASH`  | bcrypt hash of the operator password; server only |
| `UPSTASH_REDIS_REST_URL`   | HTTPS REST endpoint from Upstash                  |
| `UPSTASH_REDIS_REST_TOKEN` | Read/write REST token; server only                |

`LOCAL_STORE=1` is development-only. The API refuses the file adapter on Vercel and in production. Upstash integrations sometimes supply `KV_REST_API_URL` / `KV_REST_API_TOKEN`; copy those values to the corresponding `UPSTASH_REDIS_REST_*` names when necessary.

The single Vercel function is `api/index.js`. `vercel.json` maps `/api/*` to that function and adds frontend security headers. Other application pages use hash navigation; direct refresh works.

## Physical integration

The complete ESP32 Arduino sketch and upload instructions are in [firmware/README.md](firmware/README.md). The locally prepared `firmware/InterlockESP32/secrets.h` contains the device token and SSID; enter the Wi-Fi password before upload. That private file is excluded from Git and Vercel.

The ESP32 connects to internet-capable 2.4GHz Wi-Fi and sends authenticated HTTPS POST requests to `/api/device/sync`. No router port forwarding, relay or extra Wi-Fi hardware is needed for the existing logic demonstration. Website control needs power, internet connectivity and compatible firmware on the ESP32.

| Function          | ESP32 GPIO             | HC08 pin |
| ----------------- | ---------------------- | -------- |
| Door safe         | 32 output              | 1        |
| Emergency healthy | 33 output              | 2        |
| Temperature safe  | 25 output              | 5        |
| Overload clear    | 26 output              | 10       |
| Hardware feedback | 18 input               | 8        |
| Green LED         | 19 output through 1kΩ  | —        |
| Red LED           | 21 output through 1kΩ  | —        |
| Buzzer transistor | 23 output through 330Ω | —        |

HC08 pin 14 → 3.3V; pin 7 → GND. Link 3→4 and 6→9. Ground pins 12 and 13; leave pin 11 open. Use a 10kΩ pull-down on each of pins 1, 2, 5 and 10, plus a 100nF decoupling capacitor. All grounds must be common. Transistor leg positions and buzzer supply still depend on their exact markings; this repository does not guess those details.

Firmware must start with all inputs LOW, read the physical gate, handle command expiry **locally**, use a fresh boot ID after reset, ignore stale revisions, validate TLS certificates and avoid blocking the watchdog behind HTTPS requests. Server-side timeout handling cannot stop disconnected or stalled firmware by itself.

## Checks

```powershell
npm test
npm run lint
npm run build
npm run format:check
```

Tests cover all truth-table combinations, authentication, session revocation/expiry, control ownership, stale writes, hardware acknowledgement, boot resets, connection loss, strict request validation, CSRF rejection, bounded events, storage compare-and-swap and local persistence.

Browser verification covers laptop, tablet and mobile layouts with software-generated reports against an isolated local store. It does not validate physical wiring or firmware. Evidence and deployment status are recorded in [docs/VERIFICATION.md](docs/VERIFICATION.md).

Polling uses database commands and Vercel requests even when no switch changes. Stop the device/cloud test when not needed, monitor provider quotas and never enable automatic paid upgrades without deciding on a budget.
