// SPDX-License-Identifier: GPL-3.0-only
export interface Strings {
  loading: string;
  disconnected: string;
  openApp: string;
  quitApp: string;
  openAppNote: string;
  profileSection: string;
  currentGame: string;
  noGame: string;
  profile: string;
  locked: string;
  gameSwitch: string;
  gameSwitchNeedsGame: string;
  defaultProfile: string;
  defaultProfileNote: string;
  notGameMode: string;
  appOnScreen: string;
  overlaySection: string;
  overlayEnabled: string;
  overlayMode: string;
  overlayAlways: string;
  overlayTouch: string;
  freezeGame: string;
  freezeGameNote: string;
  overlayPerf: string;
  hapticsSection: string;
  hapticsEnabled: string;
  hapticsStrength: string;
  low: string;
  mid: string;
  high: string;
}

export type ResolvedStrings = Strings;
export type LocaleStrings = Partial<Strings>; // texts left out fall back to English
