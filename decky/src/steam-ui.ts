// SPDX-License-Identifier: GPL-3.0-only
// Tells the daemon when Steam's menu, quick menu or on-screen keyboard comes over the screen and when all are gone: while one
// is there the controller is Steam's, also with this app on screen or selected. Steam's own stores (game mode) and the windows
// it opens (desktop mode's keyboard) say when; neither is a public interface: without them nothing is told.
import { log, reportSteamUi } from "./api";

const DESKTOP_KEYBOARD = "SP Keyboard";      // how the name of the desktop keyboard's window starts

const mainWindow = () => (window as any).SteamUIStore?.WindowStore?.GamepadUIMainWindowInstance;

const stores = () => {
  const menus = mainWindow()?.MenuStore;
  const keyboard = mainWindow()?.VirtualKeyboardManager?.m_bIsVirtualKeyboardShowing;
  if (!menus || !keyboard?.Subscribe) return null;
  const admin = Object.getOwnPropertySymbols(menus).map((key) => menus[key]).find((value) => value?.values_);
  const menu = admin?.values_.get("m_eOpenSideMenu");
  return menu?.observe_ ? { menus, menu, keyboard } : null;
};

/** `attach` is called again with each change of games or focus: the stores may not have been there before. */
export function watchSteamUi(): { attach: () => void; stop: () => void } {
  const windows = new Set<string>();      // the desktop keyboard's windows that are there
  let inGameMode = () => false;           // is Steam's menu or keyboard up in game mode
  let watched: unknown = null;
  let told: boolean | null = null;
  let stopStores: (() => void) | undefined;
  let popups: { Unregister?: () => void }[] | null = null;

  const tell = () => {
    const open = windows.size > 0 || inGameMode();
    if (open === told) return;
    told = open;
    void reportSteamUi(open).catch(() => undefined);
  };
  const seen = (popup: any, there: boolean) => {
    const name = String(popup?.m_strName ?? "");
    if (!name.startsWith(DESKTOP_KEYBOARD)) return;
    if (there) windows.add(name);
    else windows.delete(name);
    tell();
  };
  const attachWindows = () => {
    const manager = (window as any).g_PopupManager;
    if (popups || !manager?.AddPopupCreatedCallback) return;
    popups = [
      manager.AddPopupCreatedCallback((popup: unknown) => seen(popup, true)),
      manager.AddPopupDestroyedCallback((popup: unknown) => seen(popup, false)),
    ];
    for (const popup of manager.GetPopups()) seen(popup, true);
  };
  const attachStores = () => {
    const found = stores();
    if (!found || found.menu === watched) return;
    stopStores?.();
    watched = found.menu;
    inGameMode = () => !!found.menus.m_eOpenSideMenu || !!found.keyboard.Value;
    const stopMenu = found.menu.observe_(tell);
    const keyboard = found.keyboard.Subscribe(tell);
    stopStores = () => {
      stopMenu();
      keyboard?.Unsubscribe?.();
    };
  };
  const attach = () => {
    try {
      attachWindows();
      attachStores();
      tell();
    } catch (error) {
      void log("warn", `steam ui: ${error}`);
    }
  };
  attach();
  return {
    attach,
    stop: () => {
      stopStores?.();
      popups?.forEach((registration) => registration?.Unregister?.());
    },
  };
}
