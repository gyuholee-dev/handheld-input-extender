// SPDX-License-Identifier: GPL-3.0-only
// Stand-in for @decky/api in the browser preview.
import { call, listeners } from "../backend";

export function callable<_Args extends unknown[], Result>(name: string) {
  return (...args: _Args): Promise<Result> => call(name, args as unknown[]) as Promise<Result>;
}

// The real definePlugin hands the plugin definition to Decky; here it is just returned.
export function definePlugin<T>(factory: () => T): T {
  return factory();
}

// The backend's events. The preview has one: "state".
export function addEventListener<Args extends any[] = []>(_event: string, listener: (...args: Args) => any) {
  listeners.add(listener as never);
  return listener;
}

export function removeEventListener<Args extends any[] = []>(_event: string, listener: (...args: Args) => any) {
  listeners.delete(listener as never);
}
