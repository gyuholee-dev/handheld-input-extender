// SPDX-License-Identifier: GPL-3.0-only
// Tells the daemon which game is on screen. It runs as long as the plugin is loaded, whether the panel is open or not.
import { Router } from "@decky/ui";

import { reportGame } from "./api";

const POLL_MS = 1000;
const REPEAT_EVERY = 10; // polls; the daemon may have been restarted since the last change

export function watchGames(): () => void {
  let last = "";
  let polls = 0;
  const look = () => {
    const main = Router.MainRunningApp;
    const running = (Router.RunningApps ?? []).map((app) => String(app.appid));
    const report: [string | null, string, string[]] = [main ? String(main.appid) : null, main?.display_name ?? "", running];
    const text = JSON.stringify(report);
    if (text === last && ++polls < REPEAT_EVERY) return;
    reportGame(...report)
      .then((state) => {
        if (state) [last, polls] = [text, 0]; // unanswered reports are sent again
      })
      .catch(() => {});
  };
  look();
  const timer = setInterval(look, POLL_MS);
  return () => clearInterval(timer);
}
