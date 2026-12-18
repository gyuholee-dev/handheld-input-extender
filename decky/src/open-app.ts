// SPDX-License-Identifier: GPL-3.0-only
// Opens the app in game mode. The plugin's backend starts it, not Steam: see electron/overlay-window.js of the app.
import { Navigation } from "@decky/ui";

import { launchApp } from "./api";

const NAME = "Input Extender";

/** The shortcut an earlier version made in Steam's library: started from there the app is still no game (games.ts). */
export const findApp = () => [...appStore.allApps].find((app) => app.display_name === NAME && app.app_type === SHORTCUT);
const SHORTCUT = 1073741824; // app_type of a shortcut (a game that is not Steam's)

export async function openApp(): Promise<void> {
  // closed at once, so that the menu is gone from the screen the app is opened over
  Navigation.CloseSideMenus();
  await launchApp();
}
