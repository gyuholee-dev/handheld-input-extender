// SPDX-License-Identifier: GPL-3.0-only
// What the daemon answers on /api/state.

export interface Settings {
  default_profile: string;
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
  app_on_screen: boolean; // this app itself is on screen
  profiles: { id: string; name: string }[];
  settings: Settings;
}

export type SettingsPatch = {
  default_profile?: string;
  overlay?: Partial<Settings["overlay"]>;
  haptics?: Partial<Settings["haptics"]>;
};
