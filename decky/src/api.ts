// SPDX-License-Identifier: GPL-3.0-only
// Thin wrappers around the backend methods of main.py. Each answers the new state, or null when the daemon cannot be reached.
import { callable } from "@decky/api";

import type { SettingsPatch, State } from "./types";

export const getState = callable<[], State | null>("get_state");
export const activate = callable<[profileId: string], State | null>("activate");
export const setGameSwitch = callable<[enabled: boolean], State | null>("set_game_switch");
export const updateSettings = callable<[patch: SettingsPatch], State | null>("update_settings");
export const reportAppOpening = callable<[opening: boolean], State | null>("report_app_opening");
export const reportPluginUi = callable<[loaded: boolean], State | null>("report_plugin_ui");
export const launchApp = callable<[], void>("open_app");
export const quitApp = callable<[], void>("quit_app");
export const menuOpened = callable<[], void>("menu_opened");
export const log = callable<[level: "info" | "warn" | "error", message: string], void>("log");
export const reportSteamUi = callable<[open: boolean], State | null>("report_steam_ui");
export const reportGame = callable<[appId: string | null, name: string, running: string[], own: boolean], State | null>("report_game");
