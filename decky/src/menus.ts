// SPDX-License-Identifier: GPL-3.0-only
// Tells the daemon when Steam's menu or quick menu opens and closes: while one is open the controller is Steam's, also with
// this app on screen. Steam's own store of the menus says when (it is not a public interface: without it nothing is told).
import { log, reportMenu } from "./api";

const menuValue = () => {
  const store = (window as any).SteamUIStore?.WindowStore?.GamepadUIMainWindowInstance?.MenuStore;
  if (!store) return null;
  const admin = Object.getOwnPropertySymbols(store).map((key) => store[key]).find((value) => value?.values_);
  const value = admin?.values_.get("m_eOpenSideMenu");
  return value?.observe_ ? { value, open: () => !!store.m_eOpenSideMenu } : null;
};

/** `attach` is called again with each change of games or focus: the store may not have been there before. */
export function watchMenus(): { attach: () => void; stop: () => void } {
  let watched: unknown = null;
  let stop: (() => void) | undefined;
  const tell = (open: boolean) => void reportMenu(open).catch(() => undefined);
  const attach = () => {
    try {
      const found = menuValue();
      if (!found || found.value === watched) return;
      stop?.();
      watched = found.value;
      stop = found.value.observe_(() => tell(found.open()));
      tell(found.open());
    } catch (error) {
      void log("warn", `menus: ${error}`);
    }
  };
  attach();
  return { attach, stop: () => stop?.() };
}
