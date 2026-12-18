// SPDX-License-Identifier: GPL-3.0-only
// Tells the daemon when Steam's menu, quick menu, a dialog of Steam's, its on-screen keyboard or its own screens (home,
// library) come over the screen and when all are gone: while one
// is there the controller is Steam's, also with this app on screen or selected. Steam's own stores (game mode) and the windows
// it opens (desktop mode's keyboard) say when; neither is a public interface: without them nothing is told.
import { log, menuOpened, reportSteamUi } from "./api";

const STEAM = 769;                            // the appid of Steam's own screens
const DESKTOP_KEYBOARD = "SP Keyboard";      // how the name of the desktop keyboard's window starts

const mainWindow = () => (window as any).SteamUIStore?.WindowStore?.GamepadUIMainWindowInstance;

const stores = () => {
  const menus = mainWindow()?.MenuStore;
  const keyboard = mainWindow()?.VirtualKeyboardManager?.m_bIsVirtualKeyboardShowing;
  if (!menus || !keyboard?.Subscribe) return null;
  const admin = Object.getOwnPropertySymbols(menus).map((key) => menus[key]).find((value) => value?.values_);
  const menu = admin?.values_.get("m_eOpenSideMenu");
  // Dialogs, such as the question before a game is closed: the menu is gone by the time one is up.
  const dialogs = mainWindow()?.m_ModalManager;
  // What is on screen: a game keeps running while Steam's home or library is shown.
  const focused = mainWindow()?.m_CompositionStateStore?.m_currentlyFocusedAppid;
  if (!menu?.observe_ || !dialogs?.m_OnModalCountChangedCallbacks?.Register || !focused?.Subscribe) return null;
  return { menus, menu, keyboard, dialogs, focused };
};

/** `attach` is called again with each change of games or focus: the stores may not have been there before. */
export function watchSteamUi(): { attach: () => void; stop: () => void } {
  const windows = new Set<string>();      // the desktop keyboard's windows that are there
  let inGameMode = () => false;           // is something of Steam's up in game mode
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
    inGameMode = () => !!found.menus.m_eOpenSideMenu || !!found.keyboard.Value || found.dialogs.m_rgModals?.length > 0 || found.focused.Value === STEAM;
    let menuUp = !!found.menus.m_eOpenSideMenu;
    const stopMenu = found.menu.observe_(() => {
      const up = !!found.menus.m_eOpenSideMenu;
      // the menu cannot be drawn over the app, which is told to make way
      if (up && !menuUp) void menuOpened().catch(() => undefined);
      menuUp = up;
      tell();
    });
    const keyboard = found.keyboard.Subscribe(tell);
    const dialogs = found.dialogs.m_OnModalCountChangedCallbacks.Register(tell);
    const focused = found.focused.Subscribe(tell);
    stopStores = () => {
      stopMenu();
      keyboard?.Unsubscribe?.();
      dialogs?.Unregister?.();
      focused?.Unsubscribe?.();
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
