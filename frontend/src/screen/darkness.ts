// SPDX-License-Identifier: GPL-3.0-only
// How dark the screen is made under the page, for each of its backgrounds: the result is as bright as (1 - darkness) of the
// picture or the game. The frozen picture is darkened by the page itself (CSS); the live game is darkened by a black layer that
// gamescope blends in its own way, so the layer's opacity is found from what was measured on the device.

export const LIVE_DARKNESS = 0.6;      // the game running under the page
export const FROZEN_DARKNESS = 0.4;    // the picture of the stopped game (and the web screens')

// the opacity of the black layer over the game and how much of the game's light is left in the result: measured on the device
const MEASURED: [opacity: number, light: number][] = [[0, 1], [.2, .99], [.39, .867], [.47, .806], [.5, .78], [.75, .54], [.9, .32], [.99, .073], [1, 0]];

/** The opacity of the black layer over the live game that leaves `1 - darkness` of its light. */
export function overlayOpacity(darkness: number): number {
  const light = 1 - darkness;
  const at = MEASURED.findIndex(([, left]) => left <= light);
  if (at <= 0) return at < 0 ? 1 : 0;
  const [x0, y0] = MEASURED[at - 1]!, [x1, y1] = MEASURED[at]!;
  return x0 + (x1 - x0) * (y0 - light) / (y0 - y1);
}
