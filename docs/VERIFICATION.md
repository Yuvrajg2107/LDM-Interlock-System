# Verification

This file records software checks, not validation of physical hardware.

- Node unit/API/storage tests: 20 passed, including all 16 truth-table combinations.
- TypeScript check and Vite production build: passed.
- ESLint and Prettier: passed.
- Chrome browser: 42 checks passed at 1440, 768, 390 and 320 pixel widths; no page overflow or captured runtime/console errors. Scenarios include navigation, keyboard dialog dismissal, incorrect/correct sign-in, ownership, all 16 website/API/software-device round trips, faults, CSV export, disconnection and sign-out.
- Desktop and mobile screenshots were inspected. Text contrast was adjusted after inspecting rendered labels. Representative final screenshots are in ignored `artifacts/`.
- Production dependency audit: zero reported vulnerabilities at verification time.
- Actual cloud Redis: authenticated write, device command read, acknowledgement, status read and session revocation passed using isolated software-test records. Temporary cloud test keys were removed.
- GitHub: published to the private repository [Yuvrajg2107/LDM-Interlock-System](https://github.com/Yuvrajg2107/LDM-Interlock-System). GitHub Actions passed the project checks for the application commit.
- Vercel: deployment status Ready, production alias [ldm-interlock.vercel.app](https://ldm-interlock.vercel.app). The project is connected to the same GitHub repository and has its server environment and free Upstash database configured. Vercel inspection confirmed the `api/index` function was built. The deployed website was not fetched for an additional end-to-end test; the browser checks ran locally, and cloud storage was tested directly.
- Physical ESP32, wiring, transistor and buzzer: not tested in this session.

The ESP32 firmware is not installed by this website project. The exact protocol and required local timeout behavior are in API.md.

Local software-generated device state was removed after testing. The production device namespace has not been populated with fabricated hardware readings.

Verified on 21 November 2026 (Asia/Kolkata).

## GPIO fix and persistent diagnostics

Firmware 1.0.1 corrects the initial Arduino GPIO registration error. Hardware runtime measurements were not part of the original compile checks; a host regression now reproduces the SDK guard that rejected the old setup. The corrected sketch compiles, and the 33 control-policy assertions pass. The private device credential header and binaries remain excluded from Git.

The updated API passes 23 tests, including GPIO-pad acknowledgement checks, persistent reset snapshots and heartbeat renewals beyond a minute. An isolated Chrome session stayed active for 72 seconds with 15 heartbeat requests. Reset-cause panels were inspected at desktop/mobile widths. These checks used in-memory software reports, not the connected physical ESP32.

Live diagnosis used read-only cloud snapshots. Successful physical-device reports were present, along with repeated connection-session resets after all-four-HIGH requests. The older firmware did not retain the underlying reset cause. No live input commands or physical uploads were sent during diagnosis.
