// SPDX-License-Identifier: GPL-3.0-only
// What this screen does and what goes wrong in it, sent to the daemon's log. Logs are written in English. While the daemon
// cannot be reached the records are held (the newest ones) and sent when something is logged or the connection is back.
import type { Bridge } from '@/api/http';

export type Level = 'debug' | 'info' | 'warn' | 'error';
export type Source = 'desktop' | 'web' | 'panel';

const HELD = 100;
const BATCH = 50;
const waiting: { level: Level; message: string; time: number }[] = [];
let send: ((records: typeof waiting) => Promise<boolean>) | null = null;
let sending = false;

export async function flushLog(): Promise<void> {
  if (sending || !send) return;
  sending = true;
  while (waiting.length) {
    const records = waiting.splice(0, BATCH);
    if (!(await send(records))) {
      waiting.unshift(...records);
      break;
    }
  }
  sending = false;
}

export function log(level: Level, message: string): void {
  waiting.push({ level, message: message.slice(0, 4000), time: Date.now() / 1000 });
  if (waiting.length > HELD) waiting.splice(0, waiting.length - HELD);
  void flushLog();
}

const describe = (error: unknown) => (error instanceof Error ? error.stack ?? error.message : String(error));

/** Sends through the bridge from now on, and takes up what nobody caught in this page. */
export function startLog(bridge: Bridge, source: Source): void {
  send = async (records) => {
    const { status } = await bridge.request('POST', '/api/log', { source, records });
    return status !== 0 && status < 500; // a refused record would be refused again: dropped
  };
  window.addEventListener('error', (event) => log('error', `not caught: ${describe(event.error ?? event.message)}`));
  window.addEventListener('unhandledrejection', (event) => log('error', `promise not handled: ${describe(event.reason)}`));
  log('info', `${source} screen opened (${window.innerWidth}x${window.innerHeight})`);
}
