// SPDX-License-Identifier: GPL-3.0-only
// The shapes of the daemon's API. They mirror backend/app/schemas.py.

export type OutputType = 'gamepad' | 'keyboard' | 'mouse' | 'system' | 'app' | 'none';
/** value: how far a stick direction or trigger is pushed (0.05 to 1); absent = all the way. */
export interface Output { type: OutputType; key: string | null; value?: number | null }

export type Stick = 'LeftStick' | 'RightStick';
export type Trigger = 'LeftTrigger' | 'RightTrigger';
export type AnalogName = Stick | Trigger;

interface RegionBase { id: string; x: number; y: number; w: number; h: number; label: string | null }
export interface ButtonRegion extends RegionBase { type: 'button'; outputs: Output[] }
export interface StickRegion extends RegionBase { type: 'stick'; stick: Stick; sensitivity: number }
export interface SliderRegion extends RegionBase { type: 'slider'; trigger: Trigger; orientation: 'horizontal' | 'vertical'; sensitivity: number }
export interface PageRegion extends RegionBase { type: 'page' }
export type Region = ButtonRegion | StickRegion | SliderRegion | PageRegion;

export interface OverlayLook { color: string; opacity: number; labels: boolean }
export type WheelInput = 'up' | 'down' | 'click';

export type StickName = 'LeftStick' | 'RightStick';
export type StickDirection = 'up' | 'down' | 'left' | 'right';
/** Where one direction of a stick goes. */
export type DirectionTarget = 'none' | 'LeftTrigger' | 'RightTrigger' | `${StickName}:${StickDirection}`;

/** An analog input sent to an analog output of the same kind; sensitivity 1 changes nothing. A direction of a stick may go
 *  elsewhere by itself. */
export interface Analog { output: AnalogName; sensitivity: number; directions?: Partial<Record<StickDirection, DirectionTarget>> }

/** An analog input used as buttons: held while the deflection is past the threshold (a share of the full range). */
export interface AnalogButtons { threshold: number; outputs: Partial<Record<'up' | 'down' | 'left' | 'right' | 'pull', Output[]>> }

/** Every digital input has a list of outputs, all sent together. */
export interface Mappings {
  buttons: Record<string, Output[]>;
  wheel: Partial<Record<WheelInput, Output[]>>;
  analogs: Partial<Record<AnalogName, Analog>>;
  analog_buttons: Partial<Record<AnalogName, AnalogButtons>>;
}
/** Used over the profile's mappings while the body button `hold` is held. */
export interface Layer extends Mappings { id: string; name: string; hold: string }

export interface ProfileBody extends Mappings {
  name: string;
  regions: Region[];
  layers: Layer[];
  overlay: OverlayLook;
}
export interface Profile extends ProfileBody { id: string }

/** key: set for a button the daemon reads itself, not InputPlumber. */
export interface DeviceButton { source: string; label: string; original: string; group: string; key?: { device: string; code: number } | null }
export interface DeviceInfo {
  id: string;
  name: string;
  verified: boolean;
  buttons: DeviceButton[];
  has_touch: boolean;
  has_wheel: boolean;
  has_haptics: boolean;
}
/** analog: the output pushes a stick direction or a trigger, so it can have a value. */
export interface CatalogEntry { key: string; label: string; analog?: boolean }
export interface Catalog { gamepad: CatalogEntry[]; keyboard: CatalogEntry[]; mouse: CatalogEntry[]; system: CatalogEntry[]; app: CatalogEntry[] }
export interface Info { version: string; device: DeviceInfo; outputs: Catalog; web_address: string | null }

export interface Settings {
  default_profile: string;
  overlay: { enabled: boolean; mode: 'always' | 'touch'; hide_delay_ms: number };
  haptics: { enabled: boolean; strength: 'low' | 'mid' | 'high' };
  touch_panel: { enabled: boolean };
  /** the sticks while the app is worked with the controller, in percent */
  app_control: { pointer_speed: number; scroll_speed: number; swap_sticks: boolean };
  game_profiles: Record<string, string>;
}

export const PASSTHROUGH_ID = 'passthrough';

/** While a screen waits for a button (GET /api/capture): first whether the buttons tell, then each press and release. */
export type CaptureEvent = { ready: boolean } | { source: string; pressed: boolean };

/** What the daemon tells after every change (GET /api/events). */
export interface DaemonState {
  active_profile: string;
  base_profile: string;
  game: { app_id: string; name: string } | null;
  locked: boolean;
  game_mode: boolean;
  plugin_missing: boolean; // game mode without the Decky plugin: nothing is done then
  app_on_screen: boolean; // this app itself is what the game mode screen shows: nothing is mapped then
  app_open: boolean;
  /** a real keyboard was used on the device after the controller */
  keyboard: boolean; // a window of the device's own app is up
  panel: 'on' | 'off' | 'waiting';
  error: string | null;
}

/** The daemon puts what is given over what it has. */
export interface SettingsPatch {
  default_profile?: string;
  overlay?: Partial<Settings['overlay']>;
  haptics?: Partial<Settings['haptics']>;
  touch_panel?: Partial<Settings['touch_panel']>;
  app_control?: Partial<Settings['app_control']>;
}
