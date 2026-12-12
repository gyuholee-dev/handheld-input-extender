// SPDX-License-Identifier: GPL-3.0-only
// Opens the desktop app in game mode. gamescope shows only what Steam started, so the app is a shortcut of Steam's library
// (made on first use, put right again on every use) and Steam runs it. --game-mode makes the app fill the screen, and the
// scale is set because Xwayland on gamescope reports none: the screen is 1920x1200 and the app is drawn for 960x600.
const NAME = "Input Extender";
const FOLDER = "/opt/handheld-input-extender";
const PROGRAM = `${FOLDER}/desktop/handheld-input-extender`;
const OPTIONS = "--no-sandbox --ozone-platform=x11 --force-device-scale-factor=2 --game-mode";
const SETTLE_MS = 1000; // Steam makes its record of a new shortcut a moment after answering

const find = () => [...appStore.allApps].find((app) => app.display_name === NAME && app.app_type === SHORTCUT);
const SHORTCUT = 1073741824; // app_type of a shortcut (a game that is not Steam's)

export async function openApp(): Promise<void> {
  const apps = SteamClient.Apps;
  let appId = find()?.appid;
  if (appId === undefined) {
    appId = await apps.AddShortcut(NAME, PROGRAM, FOLDER, OPTIONS);
    apps.SetShortcutName(appId, NAME);
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  }
  apps.SetShortcutExe(appId, PROGRAM);
  apps.SetShortcutStartDir(appId, `${FOLDER}/desktop`);
  apps.SetShortcutLaunchOptions(appId, OPTIONS);
  apps.SetShortcutIcon(appId, `${FOLDER}/app-icon.png`);
  const overview = appStore.GetAppOverviewByAppID(appId);
  if (overview) apps.RunGame(overview.gameid, "", -1, 100);
}
