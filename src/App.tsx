import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  Bell,
  BookOpen,
  Check,
  CheckCheck,
  ChevronRight,
  Circle,
  CircleHelp,
  CircuitBoard,
  Clock3,
  Copy,
  DoorOpen,
  ExternalLink,
  FileText,
  LayoutDashboard,
  Link2,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Menu,
  Monitor,
  PlugZap,
  Power,
  Radio,
  RefreshCw,
  Settings2,
  ShieldCheck,
  ShieldOff,
  Thermometer,
  TriangleAlert,
  X,
  Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Channel, Inputs, LogEvent, Status } from './types';
import { useController } from './useController';

const CHANNELS: {
  key: Channel;
  title: string;
  description: string;
  pin: number;
  letter: string;
  icon: LucideIcon;
}[] = [
  {
    key: 'door',
    title: 'Door closed',
    description: 'Simulated door interlock',
    pin: 32,
    letter: 'A',
    icon: DoorOpen,
  },
  {
    key: 'emergency',
    title: 'Emergency healthy',
    description: 'Simulated emergency-stop circuit',
    pin: 33,
    letter: 'B',
    icon: ShieldCheck,
  },
  {
    key: 'temperature',
    title: 'Temperature safe',
    description: 'Simulated temperature condition',
    pin: 25,
    letter: 'C',
    icon: Thermometer,
  },
  {
    key: 'overload',
    title: 'Overload clear',
    description: 'Simulated overload protection',
    pin: 26,
    letter: 'D',
    icon: Zap,
  },
];
const LOW: Inputs = { door: false, emergency: false, temperature: false, overload: false };
const NAV = [
  { id: 'overview', title: 'Overview', icon: LayoutDashboard },
  { id: 'activity', title: 'Activity log', icon: Activity },
  { id: 'wiring', title: 'Wiring & logic', icon: CircuitBoard },
  { id: 'connection', title: 'Connection settings', icon: Settings2 },
];
const time = (value: number | null | undefined) =>
  value
    ? new Date(value).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—';
function duration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return seconds >= 3600
    ? `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
    : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
function Chip({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: string }) {
  return <span className={`chip ${tone}`}>{children}</span>;
}
function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="icon-button"
      aria-label={copied ? 'Copied' : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check size={16} /> : <Copy size={16} />}
    </button>
  );
}
function Modal({
  close,
  children,
  title,
}: {
  close: () => void;
  children: React.ReactNode;
  title: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
      aria-labelledby="dialog-title"
    >
      <div className="dialog-head">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-button" onClick={close} aria-label="Close dialog">
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Login({
  login,
  close,
}: {
  login: (password: string) => Promise<void>;
  close: () => void;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Operator sign in" close={close}>
      <p className="muted">Sign in to read device feedback and send commands to your circuit.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await login(password);
            close();
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Sign-in failed.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="field-label" htmlFor="password">
          Operator password
        </label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          maxLength={200}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter your operator password"
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button primary full" disabled={busy}>
          {busy ? <LoaderCircle className="spin" size={17} /> : <LockKeyhole size={17} />}{' '}
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className="small muted">
        Your password is set during project setup. Sessions expire after 15 minutes.
      </p>
    </Modal>
  );
}
function EventList({ events, limit }: { events: LogEvent[]; limit?: number }) {
  if (!events.length)
    return (
      <div className="empty-state">
        <Clock3 size={28} />
        <strong>No activity yet</strong>
        <p>Commands, device connections and hardware acknowledgements will appear here.</p>
      </div>
    );
  return (
    <div className="event-list">
      {events.slice(0, limit).map((item) => (
        <div className="event" key={item.id}>
          <span className={`event-icon ${item.type}`}>
            {item.type === 'fault' ? (
              <TriangleAlert size={15} />
            ) : item.type === 'applied' ? (
              <CheckCheck size={15} />
            ) : item.type === 'device' ? (
              <PlugZap size={15} />
            ) : (
              <Circle size={13} />
            )}
          </span>
          <div>
            <p>{item.message}</p>
            <span className="small muted">
              {item.type === 'applied'
                ? 'Device feedback'
                : item.type === 'command'
                  ? 'Requested input'
                  : 'System event'}
            </span>
          </div>
          <time dateTime={new Date(item.at).toISOString()}>{time(item.at)}</time>
        </div>
      ))}
    </div>
  );
}
function Overview({
  status,
  busy,
  send,
  signIn,
  connected,
  stale,
}: {
  status: Status;
  busy: boolean;
  send: (action: string, inputs?: Inputs) => Promise<void>;
  signIn: () => void;
  connected: boolean;
  stale: boolean;
}) {
  const desired = status.desired ?? LOW;
  const report = status.device?.report;
  const owned = !!status.control?.owned && connected;
  const safe =
    connected &&
    !stale &&
    !!report?.andGateHigh &&
    !!status.acknowledged &&
    !status.mismatch &&
    owned;
  const fault = connected && !!report && !report.andGateHigh;
  const pending = connected && status.revision !== undefined && !status.acknowledged;
  const stateTitle = stale
    ? 'Feedback is out of date'
    : !status.authenticated
      ? 'Your circuit, at a glance.'
      : !connected
        ? 'Waiting for your ESP32'
        : status.mismatch
          ? 'Hardware mismatch detected'
          : pending
            ? 'Applying your command'
            : safe
              ? 'All conditions are safe'
              : fault
                ? 'Interlock fault detected'
                : 'Control is released';
  const stateText = stale
    ? 'Reconnect before relying on the displayed hardware state.'
    : !status.authenticated
      ? 'Sign in to control four inputs and read the result from the physical AND gate.'
      : !connected
        ? 'The dashboard is ready. Connect your device to start receiving hardware feedback.'
        : status.mismatch
          ? 'The reported input logic and output indicators disagree. Inspect the circuit.'
          : pending
            ? `Command #${status.revision} is waiting for acknowledgement from the device.`
            : safe
              ? 'The ESP32 reports HIGH on GPIO18. Green is commanded ON; red and buzzer are commanded OFF.'
              : fault
                ? 'The ESP32 reports LOW on GPIO18. One or more applied conditions are unsafe.'
                : 'Take control to send fresh inputs. The controller requests all four inputs LOW.';
  return (
    <>
      <section
        className={`status-panel ${safe ? 'safe' : ''} ${fault || status.mismatch ? 'faulted' : ''}`}
        aria-labelledby="system-status"
      >
        <div className="status-copy">
          <span className="eyebrow">SYSTEM STATUS</span>
          <div className="status-title-row">
            <span className={`status-emblem ${safe ? 'safe' : fault ? 'faulted' : ''}`}>
              {safe ? (
                <ShieldCheck size={29} />
              ) : fault || status.mismatch ? (
                <ShieldOff size={29} />
              ) : (
                <CircuitBoard size={29} />
              )}
            </span>
            <h2 id="system-status">{stateTitle}</h2>
          </div>
          <p>{stateText}</p>
          <div className="status-tags">
            <Chip tone={connected && !stale ? 'green' : 'neutral'}>
              <span className={`dot ${connected && !stale ? 'green' : ''}`} />
              {connected && !stale ? 'Device online' : 'Device unconfirmed'}
            </Chip>
            <Chip>
              <Radio size={13} /> Website control only
            </Chip>
            {report?.diagnostics && <Chip>Firmware {report.diagnostics.firmware}</Chip>}
          </div>
        </div>
        <div className="status-meta">
          <div>
            <span>Hardware output</span>
            <strong>
              {connected && !stale && report
                ? report.andGateHigh
                  ? 'HIGH / 1'
                  : 'LOW / 0'
                : '— / —'}
            </strong>
            <small>SN74HC08 · GPIO18</small>
          </div>
          <div>
            <span>Last device contact</span>
            <strong className="time-value">{time(status.device?.lastSeen)}</strong>
            <small>
              {status.device?.lastSeen ? 'Latest server receipt' : 'No report received'}
            </small>
          </div>
        </div>
      </section>

      {connected && report && !report.diagnostics && (
        <div className="notice" role="status">
          <TriangleAlert size={19} />
          <p>
            <strong>Install corrected ESP32 firmware 1.0.1.</strong> This device does not report
            GPIO readbacks or reset diagnostics. The earlier sketch needs the GPIO initialization
            fix.
          </p>
        </div>
      )}
      {!owned && status.lastControlRelease && (
        <div className="notice" role="status">
          <Radio size={19} />
          <p>
            <strong>Last control release · {time(status.lastControlRelease.at)}</strong>
            <br />
            {status.lastControlRelease.message}
          </p>
        </div>
      )}
      {status.lastDeviceFault && (
        <section className="panel diagnostic-panel" aria-label="Last device control reset">
          <div>
            <strong>Last device control reset</strong>
            <span>{time(status.lastDeviceFault.at)}</span>
          </div>
          <p>{status.lastDeviceFault.detail.reason}</p>
          <div className="diagnostic-values">
            <span>
              Applied:{' '}
              <code>
                {CHANNELS.map(({ key }) => Number(status.lastDeviceFault!.detail.inputs[key])).join(
                  '',
                )}
              </code>
            </span>
            <span>
              GPIO pads:{' '}
              <code>
                {CHANNELS.map(({ key }) =>
                  Number(status.lastDeviceFault!.detail.gpioLevels[key]),
                ).join('')}
              </code>
            </span>
            <span>
              AND feedback: <code>{Number(status.lastDeviceFault.detail.andGateHigh)}</code>
            </span>
          </div>
        </section>
      )}
      <div className="workspace-grid">
        <section className="panel input-panel" aria-labelledby="input-title">
          <div className="panel-heading">
            <div>
              <h2 id="input-title">Safety inputs</h2>
              <p>ON means safe. OFF means unsafe.</p>
            </div>
            <Chip tone={owned ? 'green' : 'neutral'}>{owned ? 'Control active' : 'Read only'}</Chip>
          </div>
          <div className="input-grid">
            {CHANNELS.map(({ key, title, description, pin, letter, icon: Icon }) => (
              <article className={`input-card ${owned && desired[key] ? 'enabled' : ''}`} key={key}>
                <div className="input-top">
                  <span className="channel-icon">
                    <Icon size={21} />
                  </span>
                  <button
                    type="button"
                    className="switch"
                    role="switch"
                    aria-checked={desired[key]}
                    aria-label={title}
                    disabled={!owned || busy || stale}
                    onClick={() => void send('set', { ...desired, [key]: !desired[key] })}
                  >
                    <span />
                  </button>
                </div>
                <h3>{title}</h3>
                <p>{description}</p>
                <div className="input-bottom">
                  <span className={`input-level ${owned ? (desired[key] ? 'high' : 'low') : ''}`}>
                    <span className="dot" />
                    {status.revision
                      ? desired[key]
                        ? 'HIGH · Safe requested'
                        : 'LOW · Unsafe requested'
                      : 'No command sent'}
                  </span>
                  <span className="pin">
                    {letter} · GPIO{pin}
                  </span>
                </div>
                <div className="applied-line">
                  <span>Device applied</span>
                  <strong>
                    {connected && !stale && report
                      ? report.inputs[key]
                        ? 'HIGH'
                        : 'LOW'
                      : 'Not reported'}
                  </strong>
                </div>
                <div className="applied-line gpio-line">
                  <span>GPIO pad readback</span>
                  <strong>
                    {connected && !stale && report?.diagnostics
                      ? report.diagnostics.gpioLevels[key]
                        ? 'HIGH'
                        : 'LOW'
                      : 'Not available'}
                  </strong>
                </div>
              </article>
            ))}
          </div>
          <div className="control-toolbar">
            <p>
              <LockKeyhole size={15} />
              {owned
                ? '20-second heartbeat lease. Keep this tab visible.'
                : 'Take control to enable the switches.'}
            </p>
            <button
              className={`button ${owned ? 'danger-outline' : 'primary'}`}
              disabled={busy || stale || (status.authenticated && !connected)}
              onClick={() =>
                !status.authenticated ? signIn() : void send(owned ? 'release' : 'claim')
              }
            >
              {busy ? <LoaderCircle size={16} className="spin" /> : <Power size={16} />}{' '}
              {owned
                ? 'Release control'
                : status.authenticated
                  ? 'Take control'
                  : 'Sign in to control'}
            </button>
          </div>
        </section>

        <section className="panel outputs-panel" aria-labelledby="outputs-title">
          <div className="panel-heading">
            <div>
              <h2 id="outputs-title">Circuit outputs</h2>
              <p>Reported by your ESP32</p>
            </div>
            <span className="quiet-icon">
              <Monitor size={20} />
            </span>
          </div>
          <div className="output-list">
            {[
              {
                key: 'green' as const,
                title: 'Green indicator',
                subtitle: 'GPIO19 · All conditions safe',
                icon: ShieldCheck,
                color: 'green',
              },
              {
                key: 'red' as const,
                title: 'Red indicator',
                subtitle: 'GPIO21 · Fault indication',
                icon: TriangleAlert,
                color: 'red',
              },
              {
                key: 'buzzer' as const,
                title: 'Buzzer',
                subtitle: 'GPIO23 · Transistor driver',
                icon: Bell,
                color: 'amber',
              },
            ].map(({ key, title, subtitle, icon: Icon, color }) => (
              <div className="output-row" key={key}>
                <span
                  className={`output-icon ${connected && !stale && report?.outputs[key] ? color : ''}`}
                >
                  <Icon size={20} />
                </span>
                <div>
                  <h3>{title}</h3>
                  <p>{subtitle}</p>
                </div>
                <span
                  className={`output-value ${connected && !stale && report?.outputs[key] ? color : ''}`}
                >
                  {connected && !stale && report ? (report.outputs[key] ? 'ON' : 'OFF') : '—'}
                </span>
              </div>
            ))}
          </div>
          <div className="acknowledgement">
            <CheckCheck size={18} />
            <div>
              <strong>
                {stale
                  ? 'Feedback unavailable'
                  : status.acknowledged
                    ? `Command #${status.revision} acknowledged`
                    : status.revision
                      ? `Command #${status.revision} pending`
                      : 'Awaiting first acknowledgement'}
              </strong>
              <p>Indicator states are firmware reports, not independent electrical measurements.</p>
            </div>
          </div>
        </section>
      </div>

      <section className="panel logic-panel" aria-labelledby="logic-title">
        <div className="panel-heading">
          <div>
            <h2 id="logic-title">The hardware decision</h2>
            <p>Four requested inputs. Three physical AND gates.</p>
          </div>
          <span className="mono logic-equation">Y = A · B · C · D</span>
        </div>
        <div className="logic-flow">
          <div className="logic-inputs">
            {CHANNELS.map(({ key, letter, title }) => (
              <div className={`logic-input ${owned && desired[key] ? 'high' : ''}`} key={key}>
                <span>{letter}</span>
                <span>{title}</span>
                <strong>{status.revision ? Number(desired[key]) : '—'}</strong>
              </div>
            ))}
          </div>
          <div className="logic-connector">
            <span />
            <span />
            <span />
            <span />
          </div>
          <div className="gate-block">
            <span className="gate-symbol">&amp;</span>
            <strong>SN74HC08</strong>
            <small>Physical AND logic</small>
          </div>
          <div className="logic-wire" />
          <div className={`logic-result ${safe ? 'high' : ''}`}>
            <span>Y · GPIO18</span>
            <strong>{connected && !stale && report ? Number(report.andGateHigh) : '—'}</strong>
            <small>Measured feedback</small>
          </div>
        </div>
        <div className="logic-note">
          <CircleHelp size={15} />
          <span>Only 1111 produces HIGH. Every other combination produces LOW.</span>
        </div>
      </section>

      <section className="panel recent-panel">
        <div className="panel-heading">
          <div>
            <h2>Recent activity</h2>
            <p>Commands and device feedback, in order of receipt</p>
          </div>
          <a className="text-link" href="#activity">
            View log <ChevronRight size={15} />
          </a>
        </div>
        <EventList events={status.events ?? []} limit={4} />
      </section>
    </>
  );
}
function ActivityPage({ events }: { events: LogEvent[] }) {
  const [filter, setFilter] = useState('all');
  const shown = events.filter(
    (item) =>
      filter === 'all' || (filter === 'fault' ? item.type === 'fault' : item.type !== 'fault'),
  );
  const download = () => {
    const lines = [
      ['Time', 'Type', 'Message'],
      ...shown.map((item) => [new Date(item.at).toISOString(), item.type, item.message]),
    ];
    const csv = lines
      .map((row) =>
        row
          .map((cell) => `"${/^[=+@-]/.test(cell) ? "'" : ''}${cell.replaceAll('"', '""')}"`)
          .join(','),
      )
      .join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'interlock-activity.csv';
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Controller activity</h2>
          <p>
            The latest 200 events are retained. No hardware events are generated by this browser.
          </p>
        </div>
        <button className="button secondary" onClick={download} disabled={!shown.length}>
          <ArrowDownToLine size={16} /> Export CSV
        </button>
      </div>
      <div className="filter-bar" aria-label="Filter activity">
        {[
          ['all', 'All events'],
          ['fault', 'Faults'],
          ['other', 'Commands & system'],
        ].map(([key, title]) => (
          <button
            key={key}
            aria-pressed={filter === key}
            className={filter === key ? 'selected' : ''}
            onClick={() => setFilter(key)}
          >
            {title}
          </button>
        ))}
        <span>{shown.length} events</span>
      </div>
      <EventList events={shown} />
    </section>
  );
}
const WIRING = [
  ['3V3', 'HC08 pin 14', 'IC power · 3.3V only'],
  ['GND', 'HC08 pin 7', 'Common ground'],
  ['GPIO32', 'HC08 pin 1', 'A · Door safe'],
  ['GPIO33', 'HC08 pin 2', 'B · Emergency healthy'],
  ['GPIO25', 'HC08 pin 5', 'C · Temperature safe'],
  ['GPIO26', 'HC08 pin 10', 'D · Overload clear'],
  ['HC08 pin 3', 'HC08 pin 4', 'First gate → second gate'],
  ['HC08 pin 6', 'HC08 pin 9', 'Second gate → third gate'],
  ['HC08 pin 8', 'GPIO18', 'Hardware AND feedback'],
  ['HC08 pins 12 & 13', 'GND', 'Unused inputs · pin 11 unconnected'],
  ['GPIO19', '1kΩ → green LED anode', 'LED cathode → GND'],
  ['GPIO21', '1kΩ → red LED anode', 'LED cathode → GND'],
  ['GPIO23', '330Ω → transistor base', '10kΩ base to GND · emitter to GND'],
];
function WiringPage() {
  return (
    <>
      <div className="notice">
        <TriangleAlert size={19} />
        <p>
          <strong>Disconnect USB before changing wiring.</strong> Use 3.3V logic. Verify transistor
          pinout and buzzer voltage before connecting the buzzer supply.
        </p>
      </div>
      <div className="reference-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Connection reference</h2>
              <p>ESP32 DevKit V1 · SN74HC08N · Website inputs only</p>
            </div>
            <CircuitBoard size={21} />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>From</th>
                  <th>To</th>
                  <th>Purpose</th>
                </tr>
              </thead>
              <tbody>
                {WIRING.map(([from, to, purpose]) => (
                  <tr key={from}>
                    <td className="mono">{from}</td>
                    <td>{to}</td>
                    <td className="muted">{purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="reference-note">
            <strong>Also required from your stock</strong>
            <p>
              10kΩ pull-down from each HC08 input (1, 2, 5, 10) to GND. A 100nF capacitor between
              pins 14 and 7, close to the IC. Transistor collector to buzzer negative; positive
              supply depends on its rating.
            </p>
          </div>
        </section>
        <section className="panel truth-panel">
          <div className="panel-heading">
            <div>
              <h2>Truth table</h2>
              <p>Y = A · B · C · D</p>
            </div>
            <BookOpen size={20} />
          </div>
          <table>
            <thead>
              <tr>
                <th>A</th>
                <th>B</th>
                <th>C</th>
                <th>D</th>
                <th>Y</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 16 }, (_, index) => (
                <tr className={index === 15 ? 'safe-row' : ''} key={index}>
                  {index
                    .toString(2)
                    .padStart(4, '0')
                    .split('')
                    .map((bit, i) => (
                      <td key={i} className="mono">
                        {bit}
                      </td>
                    ))}
                  <td>
                    <strong>{index === 15 ? '1' : '0'}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <section className="panel reference-note">
        <h2>What this prototype demonstrates</h2>
        <p>
          Website commands become actual GPIO signals. The HC08 combines those signals; the ESP32
          reads the result and drives the indicators. Door, temperature and overload are simulated
          conditions. There are no live sensors or physical input switches in this version.
        </p>
        <p>This educational circuit is not a safety-rated industrial controller.</p>
      </section>
    </>
  );
}
function ConnectionPage({ status }: { status: Status }) {
  const origin = window.location.origin;
  return (
    <>
      <div className="connection-summary">
        <span className="connection-symbol">
          <Link2 size={27} />
        </span>
        <div>
          <h2>Website → API → ESP32</h2>
          <p>The ESP32 makes outbound HTTPS requests. No router port forwarding is needed.</p>
        </div>
        <Chip tone={status.configured ? 'green' : 'amber'}>
          {status.configured ? 'Server configured' : 'Setup required'}
        </Chip>
      </div>
      <div className="settings-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Device connection</h2>
              <p>Use these endpoints in the Arduino firmware.</p>
            </div>
            <PlugZap size={20} />
          </div>
          <div className="settings-body">
            <label className="field-label">API base URL</label>
            <div className="copy-field">
              <code>{origin}/api</code>
              <CopyButton text={`${origin}/api`} label="Copy API base URL" />
            </div>
            <label className="field-label">Device sync endpoint</label>
            <div className="copy-field">
              <code>POST /api/device/sync</code>
              <CopyButton text={`${origin}/api/device/sync`} label="Copy device sync URL" />
            </div>
            <dl className="settings-list">
              <div>
                <dt>Authentication</dt>
                <dd>Bearer device token</dd>
              </div>
              <div>
                <dt>Initial polling interval</dt>
                <dd>2 seconds</dd>
              </div>
              <div>
                <dt>Device offline timeout</dt>
                <dd>10 seconds</dd>
              </div>
              <div>
                <dt>Browser control lease</dt>
                <dd>20 seconds</dd>
              </div>
              <div>
                <dt>Power-up inputs</dt>
                <dd>All LOW</dd>
              </div>
            </dl>
            <p className="small muted">
              Firmware must enforce the returned command lifetime locally, clear its inputs after a
              timeout and validate HTTPS certificates.
            </p>
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Server credentials</h2>
              <p>Keep secrets on the server and device.</p>
            </div>
            <LockKeyhole size={20} />
          </div>
          <div className="settings-body">
            <p className="muted">
              Generate local credentials with <code>npm run credentials</code>. Your private access
              file is <code>.local/ACCESS.txt</code>.
            </p>
            <div className="env-list">
              {[
                'DEVICE_ID',
                'DEVICE_TOKEN',
                'SESSION_SECRET',
                'DASHBOARD_PASSWORD_HASH',
                'UPSTASH_REDIS_REST_URL',
                'UPSTASH_REDIS_REST_TOKEN',
              ].map((key) => (
                <div key={key}>
                  <code>{key}</code>
                  <span className={status.missing?.includes(key) ? 'text-amber' : ''}>
                    {status.missing?.includes(key)
                      ? 'Required'
                      : status.configured
                        ? 'Configured'
                        : 'Check setup'}
                  </span>
                </div>
              ))}
            </div>
            <p className="small muted">
              Add these variables in Vercel → Project Settings → Environment Variables, then
              redeploy. Database and device tokens are never exposed in the browser.
            </p>
            <a
              className="text-link"
              href="https://vercel.com/docs/environment-variables"
              target="_blank"
              rel="noreferrer"
            >
              Vercel setup guide <ExternalLink size={14} />
            </a>
          </div>
        </section>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Command and feedback contract</h2>
            <p>Read and write operations are handled by the project API.</p>
          </div>
          <FileText size={20} />
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Endpoint</th>
                <th>Access</th>
                <th>Operation</th>
              </tr>
            </thead>
            <tbody>
              {[
                [
                  'GET /api/status',
                  'Operator session',
                  'Read requested state, reported state and events',
                ],
                ['POST /api/session', 'Operator password', 'Create a 15-minute HttpOnly session'],
                [
                  'DELETE /api/session',
                  'Operator session',
                  'Revoke session and release owned control',
                ],
                [
                  'POST /api/control',
                  'Operator session',
                  'Claim, heartbeat, release or update inputs',
                ],
                [
                  'POST /api/device/sync',
                  'Device bearer token',
                  'Write hardware report and read valid command',
                ],
              ].map(([endpoint, access, operation]) => (
                <tr key={endpoint}>
                  <td className="mono">{endpoint}</td>
                  <td>{access}</td>
                  <td>{operation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="reference-note">
          <p>
            A saved command is marked pending until its revision is acknowledged by the ESP32.
            Browser closure, stale heartbeats and device restarts require fresh control.
          </p>
        </div>
      </section>
    </>
  );
}
export default function App() {
  const controller = useController();
  const {
    status,
    loading,
    busy,
    error,
    networkError,
    receivedAt,
    send,
    refresh,
    login,
    logout,
    clearError,
  } = controller;
  const [page, setPage] = useState(() => window.location.hash.slice(1) || 'overview');
  const [menu, setMenu] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const onHash = () => {
      setPage(window.location.hash.slice(1) || 'overview');
      setMenu(false);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const tab = NAV.find((item) => item.id === page) ?? NAV[0];
  const stale = !!networkError || (!!receivedAt && now - receivedAt > 12000);
  const connected = !!status.device?.online && !stale;
  return (
    <div className="app-shell">
      {menu && (
        <button
          className="sidebar-backdrop"
          onClick={() => setMenu(false)}
          aria-label="Close navigation"
        />
      )}
      <aside className={`sidebar ${menu ? 'open' : ''}`} aria-label="Main navigation">
        <a className="brand" href="#overview">
          <span className="brand-icon">
            <CircuitBoard size={23} />
          </span>
          <span>
            interlock<span className="brand-period">.</span>
            <small>CONTROL CONSOLE</small>
          </span>
        </a>
        <div className="workspace-label">
          LDM PROJECT <span>01</span>
        </div>
        <nav>
          {NAV.map(({ id, title, icon: Icon }) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={tab.id === id ? 'page' : undefined}
              className={tab.id === id ? 'active' : ''}
            >
              <Icon size={19} />
              <span>{title}</span>
              {tab.id === id && <span className="nav-marker" />}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="device-tile">
            <div className="device-tile-title">
              <CircuitBoard size={18} />
              <strong>ESP32 DevKit V1</strong>
            </div>
            <p>
              <span className={`dot ${connected ? 'green' : ''}`} />
              {connected ? 'Connected to cloud' : 'Not connected'}
            </p>
            <span>4 inputs · SN74HC08N</span>
          </div>
          <div className="project-note">
            <BookOpen size={16} />
            <span>
              Digital logic & microcontrollers
              <br />
              <strong>Educational prototype</strong>
            </span>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              onClick={() => setMenu(!menu)}
              aria-expanded={menu}
              aria-label="Open navigation"
            >
              <Menu size={22} />
            </button>
            <span className="breadcrumb-parent">Workspace</span>
            <ChevronRight size={14} />
            <strong>{tab.title}</strong>
          </div>
          <div className="topbar-actions">
            <span className="prototype-badge">LDM / PROTOTYPE</span>
            {status.authenticated ? (
              <button className="button secondary small-button" onClick={() => void logout()}>
                <LogOut size={15} />
                <span>Sign out</span>
              </button>
            ) : (
              <button className="button secondary small-button" onClick={() => setShowLogin(true)}>
                <LockKeyhole size={15} />
                <span>Operator sign in</span>
              </button>
            )}
          </div>
        </header>
        <main id="main-content">
          <div className="page-heading">
            <div>
              <span className="eyebrow">INDUSTRIAL SAFETY INTERLOCK</span>
              <h1>{tab.id === 'overview' ? 'Control overview' : tab.title}</h1>
              <p>
                {tab.id === 'overview'
                  ? 'Set the inputs. Follow the logic. Verify the circuit.'
                  : tab.id === 'activity'
                    ? 'A record of what was requested and what the device reported.'
                    : tab.id === 'wiring'
                      ? 'Your circuit connections and the logic behind them.'
                      : 'Connect your physical circuit to this dashboard.'}
              </p>
            </div>
            <button
              className="button secondary refresh-button"
              onClick={() => void refresh()}
              disabled={loading}
            >
              <RefreshCw size={16} className={loading ? 'spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>
          <div className="simulation-notice">
            <span className="simulation-label">
              <Radio size={15} /> SIMULATED CONDITIONS
            </span>
            <span>
              Website inputs control real GPIO signals. No physical sensors are connected.
            </span>
          </div>
          {(error || networkError) && (
            <div className="notice error-notice" role="alert">
              <TriangleAlert size={19} />
              <p>{error || networkError}</p>
              {error && (
                <button className="icon-button" onClick={clearError} aria-label="Dismiss error">
                  <X size={17} />
                </button>
              )}
            </div>
          )}
          {!loading && !status.configured && (
            <div className="setup-notice">
              <Settings2 size={17} />
              <span>
                Cloud connection needs configuration. The interface is ready; device controls remain
                disabled.
              </span>
              <a href="#connection">
                View setup <ChevronRight size={14} />
              </a>
            </div>
          )}
          {loading ? (
            <div className="loading-panel" role="status">
              <LoaderCircle size={24} className="spin" />
              <p>Checking controller connection…</p>
            </div>
          ) : tab.id === 'overview' ? (
            <Overview
              status={status}
              busy={busy}
              send={send}
              signIn={() => setShowLogin(true)}
              connected={connected}
              stale={stale}
            />
          ) : tab.id === 'activity' ? (
            <ActivityPage events={status.events ?? []} />
          ) : tab.id === 'wiring' ? (
            <WiringPage />
          ) : (
            <ConnectionPage status={status} />
          )}
          <footer className="page-footer">
            <span>
              <span className={`dot ${connected ? 'green' : ''}`} />
              {connected ? 'Device feedback connected' : 'No confirmed device connection'}
            </span>
            <span>
              {status.device?.report && connected
                ? `Device uptime ${duration(status.device.report.uptimeMs)}`
                : 'ESP32 + SN74HC08N'}
              <span className="footer-divider">/</span>LDM PROJECT
            </span>
          </footer>
        </main>
      </div>
      {showLogin && <Login login={login} close={() => setShowLogin(false)} />}
    </div>
  );
}
