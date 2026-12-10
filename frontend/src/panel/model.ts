// SPDX-License-Identifier: GPL-3.0-only
// What the page of the built-in panel shows at a given moment. Pure: the daemon says what the profile and the fingers are
// (the same state the overlay draws), this says which regions are shown and how they look.
//   always  the regions are shown all the time
//   touch   only the regions being pressed are shown, and for hide_delay_ms after they were let go
export interface Region {
  id: string;
  kind: 'button' | 'stick' | 'slider' | 'page';
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  horizontal?: boolean;
}

export interface Feed {
  regions: Region[];
  pressed: string[];
  touching: boolean;
  values: Record<string, number | [number, number]>;
  color?: string;
  opacity?: number;
  labels?: boolean;
  mode?: 'always' | 'touch';
  hide_delay_ms?: number;
  game?: string | null;
  /** the address of the page of an extension on the device */
  extension?: string | null;
}

export const EMPTY: Feed = { regions: [], pressed: [], touching: false, values: {} };

export class Visibility {
  private released = new Map<string, number>();
  private pressed = new Set<string>();
  private feed: Feed = EMPTY;

  update(feed: Feed, now: number): void {
    const pressed = new Set(feed.pressed);
    for (const id of this.pressed) if (!pressed.has(id)) this.released.set(id, now);
    for (const id of pressed) this.released.delete(id);
    this.pressed = pressed;
    this.feed = feed;
  }

  private delay(): number {
    return this.feed.hide_delay_ms ?? 0;
  }

  isPressed(id: string): boolean {
    return this.pressed.has(id);
  }

  shown(id: string, now: number): boolean {
    if (this.feed.mode !== 'touch' || this.pressed.has(id)) return true;
    const since = this.released.get(id);
    return since !== undefined && now - since < this.delay();
  }

  /** Milliseconds until a region has to be hidden, or null. */
  nextChange(now: number): number | null {
    if (this.feed.mode !== 'touch') return null;
    const waits = [...this.released].filter(([id, since]) => !this.pressed.has(id) && now - since < this.delay()).map(([, since]) => this.delay() - (now - since));
    return waits.length ? Math.min(...waits) : null;
  }
}

export interface Look {
  rgb: string;      // "r g b", for rgb(r g b / alpha)
  light: string;    // the colour lightened: the edge of a pressed region and the knob
  fill: number;
  fillOn: number;
  edge: number;
}

export function look(color = '#5c8df6', opacity = 0.35): Look {
  const channels = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const fill = Math.min(1, opacity);
  return {
    rgb: channels.join(' '),
    light: channels.map((c) => Math.round(c + (255 - c) * 0.7)).join(' '),
    fill,
    fillOn: Math.min(1, fill + (1 - fill) * 0.5),
    edge: Math.min(1, fill + 0.3),
  };
}

/** The size of a label that fits its region: a quarter of the height, within 14 and 40 pixels. */
export function labelSize(heightPixels: number): number {
  return Math.max(14, Math.min(40, Math.floor(heightPixels / 4)));
}

export const DRIFT_STEP_MS = 100;

export interface Dot {
  size: number;                  // pixels
  color: string;                 // not bright: the screen is OLED
  across: number;                // seconds for a swing there and back
  down: number;
  start: [number, number];       // where in its swings it is at the beginning, 0 to 1
}

const dot = (size: number, color: string, across: number, down: number, x: number, y: number): Dot => ({ size, color, across, down, start: [x, y] });

export const DOTS: Dot[] = [
  dot(170, '#243b6b', 131, 89, 0.05, 0.6), dot(130, '#5a2455', 107, 139, 0.55, 0.15), dot(110, '#1d5248', 97, 71, 0.3, 0.85),
  dot(86, '#7a3b22', 83, 113, 0.8, 0.4), dot(70, '#35608f', 67, 53, 0.15, 0.25), dot(58, '#7a6420', 101, 61, 0.65, 0.7),
  dot(46, '#8a3048', 59, 79, 0.4, 0.05), dot(38, '#3f7a35', 73, 47, 0.9, 0.9), dot(30, '#6a4aa0', 43, 67, 0.2, 0.45),
  dot(24, '#2f8794', 53, 41, 0.7, 0.3), dot(18, '#a05a28', 37, 59, 0.5, 0.55), dot(14, '#8c8c8c', 47, 31, 0.35, 0.2),
];

/** Where a dot is at a time, each from 0 to 1: it swings across and down at paces that do not fit each other, so that its way
 * keeps changing. */
export function drift(d: Dot, ms: number): [number, number] {
  const swing = (seconds: number, start: number) => (1 - Math.cos((ms / 1000 / seconds + start) * 2 * Math.PI)) / 2;
  return [swing(d.across, d.start[0]), swing(d.down, d.start[1])];
}
