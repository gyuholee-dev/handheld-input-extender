// SPDX-License-Identifier: GPL-3.0-only
// The shapes of the daemon's API. They mirror backend/app/schemas.py.

export type OutputType = 'gamepad' | 'keyboard' | 'mouse' | 'system' | 'app' | 'none';
export interface Output { type: OutputType; key: string | null }

export interface Region { id: string; x: number; y: number; w: number; h: number; output: Output; label: string | null }
export interface OverlayLook { color: string; opacity: number; labels: boolean }
export type WheelInput = 'up' | 'down' | 'click';

export interface ProfileBody {
  name: string;
  buttons: Record<string, Output>;
  wheel: Partial<Record<WheelInput, Output>>;
  regions: Region[];
  overlay: OverlayLook;
}
export interface Profile extends ProfileBody { id: string }

export interface DeviceButton { source: string; label: string; original: string; group: string }
export interface DeviceInfo {
  id: string;
  name: string;
  verified: boolean;
  buttons: DeviceButton[];
  has_touch: boolean;
  has_wheel: boolean;
  has_haptics: boolean;
}
export interface CatalogEntry { key: string; label: string }
export interface Catalog { gamepad: CatalogEntry[]; keyboard: CatalogEntry[]; mouse: CatalogEntry[]; system: CatalogEntry[]; app: CatalogEntry[] }
export interface Info { version: string; device: DeviceInfo; outputs: Catalog; web_address: string | null }

export interface Settings {
  default_profile: string;
  overlay: { enabled: boolean; mode: 'always' | 'touch'; hide_delay_ms: number };
  haptics: { enabled: boolean; strength: 'low' | 'mid' | 'high' };
  game_profiles: Record<string, string>;
}

export const PASSTHROUGH_ID = 'passthrough';
