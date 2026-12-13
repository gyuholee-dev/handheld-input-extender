// SPDX-License-Identifier: GPL-3.0-only
// Tells the daemon which game is on screen, when Steam says that something changed: a game started or ended, or another
// window came to the front. It runs as long as the plugin is loaded, whether the panel is open or not.
import { Router } from "@decky/ui";

import { reportGame } from "./api";
import { findApp } from "./open-app";
import { watchSteamUi } from "./steam-ui";

// Steam's router may still show the old game at the moment of the event, so it is read a little later, and once more.
const SETTLE_MS = [300, 2000];

export function watchGames(): () => void {
  let last = "";
  let timers: ReturnType<typeof setTimeout>[] = [];

  const look = () => {
    const main = Router.MainRunningApp;
    const running = (Router.RunningApps ?? []).map((app) => String(app.appid));
    const own = !!main && main.appid === findApp()?.appid; // this app itself: no game, and nothing is mapped
    const report: [string | null, string, string[], boolean] = [main ? String(main.appid) : null, main?.display_name ?? "", running, own];
    const text = JSON.stringify(report);
    if (text === last) return;
    last = text;
    reportGame(...report).catch(() => {
      last = "";
    });
  };

  const steamUi = watchSteamUi();

  const changed = () => {
    steamUi.attach();
    timers.forEach(clearTimeout);
    timers = SETTLE_MS.map((delay) => setTimeout(look, delay));
  };

  const steam = (window as any).SteamClient; // absent in the browser preview
  const registrations = [
    steam?.GameSessions?.RegisterForAppLifetimeNotifications?.(changed),
    steam?.System?.UI?.RegisterForFocusChangeEvents?.(changed),
  ];
  look();

  return () => {
    timers.forEach(clearTimeout);
    steamUi.stop();
    registrations.forEach((registration) => registration?.unregister?.());
  };
}
