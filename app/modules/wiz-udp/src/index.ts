import { requireNativeModule } from 'expo-modules-core';

type SweepResult = { ip: string; data: string }[];

interface WizUdpNative {
  request(ip: string, message: string, timeoutMs: number, retries: number): Promise<string | null>;
  send(ip: string, message: string): Promise<void>;
  sweep(targets: string[], message: string, waitMs: number): Promise<SweepResult>;
  startFade(ip: string, messages: string[], intervalMs: number): Promise<void>;
  cancelFade(): Promise<void>;
  /** Starts the native mic meter; resolves to an error message, or null on success. */
  micStart(): Promise<string | null>;
  /** Loudest level since the last call, in dBFS (-100 = silence). */
  micLevel(): number;
  micStop(): Promise<void>;
  /** Pushes state to the home-screen widget (JSON: ip, mac, name, on, color, label, favs). */
  widgetSync(json: string): void;
  /** Opens the launcher's "add widget" prompt; false if unsupported. */
  widgetPin(): boolean;
}

export default requireNativeModule<WizUdpNative>('WizUdp');
