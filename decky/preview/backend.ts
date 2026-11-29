// SPDX-License-Identifier: GPL-3.0-only
// A daemon that lives in the preview page. It follows the daemon's rules closely enough to style every panel state.
import type { Settings, SettingsPatch, State } from "../src/types";

export const knobs = { unreachable: false, game: false, gameMode: true };

const profiles = [
  { id: "passthrough", name: "통과" },
  { id: "action-game", name: "액션 게임" },
  { id: "strategy", name: "전략 게임" },
];
const settings: Settings = {
  default_profile: "passthrough",
  overlay: { enabled: true, mode: "always", hide_delay_ms: 2000 },
  haptics: { enabled: true, strength: "mid" },
  game_profiles: {},
};
const GAME = { app_id: "1000", name: "Sample Game" };
let base = "passthrough";
let manual: string | null = null;

function state(): State {
  const game = knobs.game ? GAME : null;
  const assigned = game ? settings.game_profiles[game.app_id] : undefined;
  return {
    active_profile: assigned ?? (game ? manual : null) ?? base,
    game,
    game_switch: !!assigned,
    locked: !!assigned,
    game_mode: knobs.gameMode,
    profiles,
    settings: structuredClone(settings),
  };
}

export async function call(name: string, args: unknown[]): Promise<State | null> {
  if (knobs.unreachable) return null;
  const game = knobs.game ? GAME : null;
  if (name === "report_game") return state(); // the preview has its own "game running" control
  if (name === "activate" && !(game && settings.game_profiles[game.app_id])) {
    if (game) manual = args[0] as string;
    else base = args[0] as string;
  }
  if (name === "set_game_switch" && game) {
    if (args[0]) settings.game_profiles[game.app_id] = state().active_profile;
    else {
      manual = settings.game_profiles[game.app_id] ?? null;
      delete settings.game_profiles[game.app_id];
    }
  }
  if (name === "update_settings") {
    const patch = args[0] as SettingsPatch;
    if (patch.default_profile) settings.default_profile = patch.default_profile;
    Object.assign(settings.overlay, patch.overlay);
    Object.assign(settings.haptics, patch.haptics);
  }
  return state();
}
