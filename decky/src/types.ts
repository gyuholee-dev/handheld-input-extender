// SPDX-License-Identifier: GPL-3.0-only
// What the daemon answers on /api/state.

export interface Settings {
  default_profile: string;
  freeze_game: boolean; // the running game is stopped while the app is over it
  overlay: { enabled: boolean; mode: "always" | "touch"; hide_delay_ms: number };
  haptics: { enabled: boolean; strength: "low" | "mid" | "high" };
  game_profiles: Record<string, string>;
}

export interface Game {
  app_id: string;
  name: string;
}

export interface State {
  active_profile: string;
  game: Game | null;
  game_switch: boolean; // "use this profile in this game"
  locked: boolean; // the profile cannot be changed while the switch is on
  game_mode: boolean;
  game_frozen: boolean; // the daemon has the processes of the game stopped
  app_on_screen: boolean; // this app itself is on screen
  app_layer_shown: boolean; // the app is a layer over the screen (game mode, started by the plugin)
  profiles: { id: string; name: string }[];
  settings: Settings;
}

export type SettingsPatch = {
  default_profile?: string;
  freeze_game?: boolean;
  overlay?: Partial<Settings["overlay"]>;
  haptics?: Partial<Settings["haptics"]>;
};
