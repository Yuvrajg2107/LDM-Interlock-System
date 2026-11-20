export type Channel = 'door' | 'emergency' | 'temperature' | 'overload';
export type Inputs = Record<Channel, boolean>;
export interface ResetDiagnostic {
  reason: string;
  uptimeMs: number;
  revision: number;
  inputs: Inputs;
  gpioLevels: Inputs;
  andGateHigh: boolean;
}
export interface DeviceReport {
  deviceId: string;
  bootId: string;
  appliedRevision: number;
  inputs: Inputs;
  andGateHigh: boolean;
  outputs: { green: boolean; red: boolean; buzzer: boolean };
  uptimeMs: number;
  faultReason?: string;
  diagnostics?: { firmware: string; gpioLevels: Inputs; lastReset: ResetDiagnostic | null };
}
export interface LogEvent {
  id: string;
  type: string;
  message: string;
  at: number;
}
export interface Status {
  configured: boolean;
  authenticated: boolean;
  missing?: string[];
  serverTime?: number;
  desired?: Inputs;
  revision?: number;
  commandedAt?: number | null;
  device?: {
    online: boolean;
    lastSeen: number | null;
    bootId: string | null;
    report: DeviceReport | null;
  };
  control?: { active: boolean; owned: boolean; expiresAt: number | null };
  acknowledged?: boolean;
  mismatch?: boolean;
  events?: LogEvent[];
  lastDeviceFault?: { bootId: string; detail: ResetDiagnostic; at: number } | null;
  lastControlRelease?: { message: string; at: number } | null;
}
