// SPDX-License-Identifier: GPL-3.0-only
// Where a region is on a picture of the screen (set as inline style: it is data, not a look).
import type { Rect } from '@/lib/regions';

export const regionBox = (r: Rect) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
