# Device and browser API

Base: `https://<your-project>.vercel.app/api`

All responses use `Cache-Control: no-store`. All write bodies are strict JSON, maximum 8KiB. Unknown properties and non-Boolean inputs are rejected. Browser writes require a same-origin `Origin` header. Device writes use a separate bearer token and do not use cookies.

## Operator session

`POST /session` with `{ "password": "<operator password>" }` sets a 15-minute HttpOnly, SameSite=Strict cookie (Secure on Vercel). Failed/attempted sign-ins are limited to eight per 15-minute window per source IP. Credentials and hardware state are never placed in browser localStorage.

`DELETE /session` revokes that server session, releases its control lease and requests all inputs LOW. Another signed-in operator cannot release a different owner's control.

`GET /status` returns a minimal configuration/authentication result when signed out; detailed state and events require a valid session. It never returns database credentials, password hashes, device tokens, JWT secrets or internal lease-owner IDs.

## Browser control

`POST /control` accepts one of:

```json
{ "action": "claim" }
```

```json
{ "action": "heartbeat" }
```

```json
{ "action": "release" }
```

```json
{
  "action": "set",
  "expectedRevision": 2,
  "inputs": { "door": true, "emergency": true, "temperature": true, "overload": true }
}
```

Claiming requires a recent device report. A new claim starts all four inputs LOW. A successful claim/heartbeat/set renews the 20-second lease. The browser sends heartbeats every five seconds while visible. A stale revision or a different owner produces HTTP 409. A saved update returns requested state; it is not an acknowledgement from the hardware.

## ESP32 read/write sync

`POST /device/sync`

Headers:

```text
Content-Type: application/json
Authorization: Bearer <DEVICE_TOKEN>
```

Example request (illustrative values, not real readings):

```json
{
  "deviceId": "ldm-esp32-01",
  "bootId": "fresh_random_boot_id",
  "appliedRevision": 0,
  "inputs": { "door": false, "emergency": false, "temperature": false, "overload": false },
  "andGateHigh": false,
  "outputs": { "green": false, "red": true, "buzzer": true },
  "uptimeMs": 1000,
  "faultReason": "No active control session"
}
```

`bootId` must be fresh on each power-up/reset, use 8–64 ASCII letters/digits/underscores/hyphens. Uptime must be non-decreasing within a boot. On startup, initialize `appliedRevision` to zero and physically drive the four channels LOW. Report the GPIO18 reading, not a software AND calculation substituted for the physical feedback.

Example response:

```json
{
  "deviceId": "ldm-esp32-01",
  "revision": 3,
  "inputs": { "door": true, "emergency": true, "temperature": true, "overload": true },
  "controlActive": true,
  "validForMs": 10000,
  "maxOfflineMs": 10000,
  "pollAfterMs": 2000,
  "serverTime": 1800000000000
}
```

### Firmware processing rules

1. Start the HTTP attempt with a monotonic local timestamp. Use validated TLS (never `setInsecure()` for the deployment).
2. Accept responses only for the configured device and with complete, correctly typed fields. Reject revisions lower than the last applied revision within the current boot.
3. Apply the four returned GPIO values only if `controlActive` is true and the command still has time remaining. Subtract the request round-trip duration from `validForMs`; count validity from the request start so slow responses cannot extend authority.
4. Otherwise drive all four channels LOW. Keep the highest valid received revision as the acknowledgement revision.
5. After applying, allow the gate to settle, read GPIO18, drive green = gate HIGH and red/buzzer = gate LOW, and report those values on the next sync. The API requires matching applied inputs plus the current revision before calling a command acknowledged.
6. When the command lifetime or communication timeout expires, force LOW locally even if no further HTTP response arrives. A blocking network call must not prevent timeout enforcement; use bounded operations and a separate watchdog/control task as needed.
7. Boot changes, lease expiry and device reconnection invalidate previous control. Wait for a new operator claim. Do not store/replay an all-safe command across reset.

`validForMs` is a duration; it does not require the ESP32 clock to agree with the server. TLS certificate validation normally still requires a valid system clock. `serverTime` is for diagnostics, not permission to extend the lease.

Device sync writes the current report and reads the valid command in one API request. Sync around every two seconds initially. The browser status refresh is every three seconds. These are demo defaults, not a real-time guarantee.

## State/storage notes

Redis keys are namespaced by registered device. Every state change uses atomic compare-and-swap with retries to prevent concurrent serverless instances from losing updates. Command revision updates, ownership, events and session changes are stored together. Login counters use independent expiring keys. State expires after 30 days without API activity; it is refreshed by use. The event log retains at most 200 entries.

Reported indicator states do not establish that an LED emitted light or that a buzzer sounded. A disconnected input, broken wire, stalled ESP32 or transistor fault needs physical testing; this API provides no safety certification.
