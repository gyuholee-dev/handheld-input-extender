// SPDX-License-Identifier: GPL-3.0-only
// Opens the desktop app in game mode. gamescope shows only what Steam started, so the app is a shortcut of Steam's library
// (made on first use, put right again on every use) and Steam runs it. --game-mode makes the app fill the screen, and the
// scale is set because Xwayland on gamescope reports none: the screen is 1920x1200 and the app is drawn for 960x600.
// The app is used with the controller as Steam's desktop layout (the one Steam applies in desktop mode, with the user's changes)
// sends it: the arrows and Enter. The mappings of this extension are not applied to it (the daemon is told, see games.ts).
import { Navigation } from "@decky/ui";

import { log } from "./api";

const NAME = "Input Extender";
const FOLDER = "/opt/handheld-input-extender";
const PROGRAM = `${FOLDER}/desktop/handheld-input-extender`;
const OPTIONS = "--no-sandbox --ozone-platform=x11 --force-device-scale-factor=2 --game-mode";
const SETTLE_MS = 1000; // Steam makes its record of a new shortcut a moment after answering

export const findApp = () => [...appStore.allApps].find((app) => app.display_name === NAME && app.app_type === SHORTCUT);
const SHORTCUT = 1073741824; // app_type of a shortcut (a game that is not Steam's)

export async function openApp(): Promise<void> {
  const apps = SteamClient.Apps;
  let appId = findApp()?.appid;
  if (appId !== undefined && switchTo(appId)) return;
  if (appId === undefined) {
    appId = await apps.AddShortcut(NAME, PROGRAM, FOLDER, OPTIONS);
    apps.SetShortcutName(appId, NAME);
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  }
  apps.SetShortcutExe(appId, PROGRAM);
  apps.SetShortcutStartDir(appId, `${FOLDER}/desktop`);
  apps.SetShortcutLaunchOptions(appId, OPTIONS);
  apps.SetShortcutIcon(appId, `${FOLDER}/app-icon.png`);
  await useDesktopLayout(appId);
  const overview = appStore.GetAppOverviewByAppID(appId);
  if (overview) apps.RunGame(overview.gameid, "", -1, 100);
}

/** Brings the app that already runs to the screen, as Steam's own "resume" does: asking it to run again ends in an error
 * ("the game is already running"). False when it does not run. */
function switchTo(appId: number): boolean {
  const store = (window as any).SteamUIStore;
  if (!store?.RunningApps?.some((app: { appid: number }) => app.appid === appId)) return false;
  store.SetRunningApp(appId);
  store.NavigateToRunningApp();
  Navigation.CloseSideMenus();
  return true;
}

const DESKTOP = 413080; // the id under which Steam keeps the desktop layout

/** Gives the shortcut the desktop layout, unless the user chose another one for it. A failure is logged and does not stop the launch. */
async function useDesktopLayout(appId: number): Promise<void> {
  const input = SteamClient.Input;
  try {
    const indexes: number[] = ((window as any).ControllerStore?.m_controllerList ?? []).map((c: any) => c.nControllerIndex);
    for (const index of indexes) {
      const desktop = await input.GetConfigForAppAndController(DESKTOP, index);
      if (!desktop?.bConfigurationEnabled || !desktop.URL) continue;
      // the autosave address of the layout is refused for another app: its copy in the user's cloud folder is taken (it carries the
      // user's changes), and the layout Steam started from when that is refused too
      const name = String(desktop.URL).split("/").pop()?.replace(/\.vdf$/, "");
      const wanted = [`usercloud://${DESKTOP}/${name}`, desktop.ProgenitorURL].filter(Boolean) as string[];
      const now = await input.GetConfigForAppAndController(appId, index);
      if (wanted.includes(now?.URL)) continue; // already so
      if (now?.URL && !String(now.URL).startsWith("default://")) continue; // the user's own choice stays
      let taken = false;
      for (const url of wanted) {
        await (input.SetSelectedConfigForApp as (...args: unknown[]) => unknown)(appId, index, url, false, 1); // five arguments; the typings list four
        taken = (await input.GetConfigForAppAndController(appId, index))?.URL === url;
        if (taken) break;
      }
      if (!taken) await log("warn", `desktop layout not taken for controller ${index}`);
    }
  } catch (error) {
    await log("warn", `desktop layout: ${error}`);
  }
}
