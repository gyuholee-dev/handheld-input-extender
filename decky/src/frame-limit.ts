// SPDX-License-Identifier: GPL-3.0-only
// While the app's layer is over the screen the game under it is held to 45 frames, and with it how often gamescope draws
// the layers and works the blur out. It is Steam's own frame limit that is set, so Steam keeps it there itself.
import { addEventListener, removeEventListener } from "@decky/api";

import { getState, log } from "./api";
import type { State } from "./types";

const WHILE_SHOWN = {
  gamescope_app_target_framerate: 45,
  gamescope_enable_app_target_framerate: true,
  gamescope_disable_framelimit: false,
};
// their numbers in Steam's message of client settings
const FIELD = {
  gamescope_app_target_framerate: 21002,
  gamescope_enable_app_target_framerate: 21003,
  gamescope_disable_framelimit: 21004,
};
type Name = keyof typeof FIELD;
type Values = Record<Name, number | boolean>;

const BEFORE = "input-extender.frame-limit-before"; // what the user had, kept until it is put back, over a restart too

const varint = (value: number): number[] => (value > 127 ? [(value % 128) + 128, ...varint(Math.floor(value / 128))] : [value]);

function write(values: Values) {
  for (const name of Object.keys(FIELD) as Name[]) {
    const message = [...varint(FIELD[name] * 8), ...varint(Number(values[name]))];
    SteamClient.Settings.SetSetting(btoa(String.fromCharCode(...message)));
  }
}

function hold(shown: boolean) {
  const before = localStorage.getItem(BEFORE);
  if (shown && !before) {
    const chosen = (settingsStore as unknown as { clientSettings: Values }).clientSettings; // not in the types
    localStorage.setItem(BEFORE, JSON.stringify(Object.fromEntries((Object.keys(FIELD) as Name[]).map((name) => [name, chosen[name]]))));
    write(WHILE_SHOWN);
  } else if (!shown && before) {
    write(JSON.parse(before) as Values);
    localStorage.removeItem(BEFORE);
  }
}

export function watchFrameLimit(): () => void {
  // a game the daemon has stopped draws nothing: there is no rate to hold. A streamed game is never stopped
  const take = (state: State | null) => hold(!!state?.app_layer_shown && !state.game_frozen);
  const listener = addEventListener<[state: State | null]>("state", take);
  getState()
    .then(take)
    .catch((error) => void log("error", `frame limit: ${error}`).catch(() => {}));
  return () => {
    removeEventListener("state", listener);
    hold(false);
  };
}
