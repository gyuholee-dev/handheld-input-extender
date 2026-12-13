// SPDX-License-Identifier: GPL-3.0-only
// Where the parts of the wide overview go, from the size of the main. The tab bar lies over the top of the main, between the
// two side columns: these use the whole height, what is in the middle stays below the bar. The blocks stay at full size
// (bigger in a big window). A narrower window first takes away the room at the window's edges and between the blocks and the
// device, then narrows the blocks, then makes the picture of the device smaller; a lower one moves the rows of the blocks
// closer together.

const BLOCK = { width: 184, narrowest: 176, height: 36 };
const MAIN = { width: 1280, height: 648 };           // the main the sizes are drawn for
const MOST = 1.25;                                   // how large everything may grow
const EDGE = 16;                                     // the least room between a block and the window's edge
const GAP = 24;                                      // the least room between a block and the device
const DEVICE = 660;                                  // the width of the device, in units of its picture
// `volume`: the top of the volume blocks, the highest thing seen of the picture; `bottom`: the device's lower edge
const PICTURE = { width: 1280, top: 34, volume: 42, bottom: 428 };
const UNDER = { gap: 8, line: 13.5 };                // between the three groups under the device; a line ends this far over them
const PITCH = 120;                                   // from one row of blocks to the next, when there is room
const INNER = 8;                                     // between the two blocks of a group
// With the groups' names, a heading is what parts one group from the next; without them (a low window) a gap does.
// `hands`: the room of the headings of the two hands above the top rows, outside the groups; as much stays clear over the
// groups under the device.
const NAMED = { head: 20, between: 0, hands: 0 };
const NAMELESS = { head: 0, between: 16, hands: 20 };
const ABOVE = 0.4;                                   // of the room left around the picture, the share above it
const MARGIN = 12;                                   // the least room between the picture and the groups under it
const CLEAR = { top: 5, bottom: 15 };                // the least room above and below the side columns, to the bars

export interface BoardLayout {
  named: boolean;        // the groups have their names
  unit: number;          // one pixel of a block
  block: number;         // the width of a block
  device: number;        // one unit of the picture of the device
  edge: number;          // from the window's edge to a side block
  rows: number[];        // the tops of the five rows, from the top of the main
  head: number;
  inner: number;
  pictureLeft: number;
  pictureTop: number;
  volumeTop: number;
}

/** `tabs`: the height of the tab bar over the top of the main. */
export function boardLayout(width: number, height: number, tabs: number, named: boolean): BoardLayout {
  const { head, between, hands } = named ? NAMED : NAMELESS;
  const group = head + 2 * BLOCK.height + INNER;
  const top = CLEAR.top + hands;
  const room = height - top - CLEAR.bottom;
  const grown = Math.max(1, Math.min(MOST, width / MAIN.width, (height - tabs) / MAIN.height));
  // only a window too low for the five groups makes the blocks smaller
  const unit = Math.min(grown, room / (5 * group + 4 * between));
  const pitch = Math.min(PITCH * unit, (room - group * unit) / 4);
  // the columns are in the middle of the main, but never nearer to the bars than the least room
  const columns = 4 * pitch + group * unit;
  const first = Math.max(top, Math.min((height - columns) / 2, height - CLEAR.bottom - columns));
  const rows = [0, 1, 2, 3, 4].map((row) => first + row * pitch);

  const block = Math.min(BLOCK.width * unit, Math.max(BLOCK.narrowest * unit, width / 2 - (DEVICE / 2 + EDGE + GAP) * unit));
  const under = rows[4]! - hands * unit;             // the picture has the main down to here
  // as wide as the three groups under it; in a main wider than the drawn one it grows past them, with the width
  const device = Math.min(
    MOST,
    ((3 * block + 2 * UNDER.gap * unit) / DEVICE) * Math.max(1, width / MAIN.width),
    (width - 2 * (block + (EDGE + GAP) * unit)) / DEVICE,
    (under - MARGIN * unit - tabs - 4) / (PICTURE.bottom - PICTURE.top),
  );
  // between what is under it and the higher end of the side columns (the tab bar, where they reach above its lower edge), a
  // little nearer to the top: in a tall window it stays with the blocks and does not follow the bar up
  const ceiling = Math.max(tabs, rows[0]!);
  const spare = under - ceiling - (PICTURE.bottom - PICTURE.volume) * device;
  const placed = ceiling + ABOVE * spare - PICTURE.volume * device;
  const pictureTop = Math.min(Math.max(placed, tabs + 4 - PICTURE.top * device), under - MARGIN * unit - PICTURE.bottom * device);

  return {
    named, unit, block, device, rows, pictureTop,
    edge: Math.max(EDGE * unit, (width - (2 * block + DEVICE * device)) / 5),
    head: head * unit,
    inner: INNER * unit,
    pictureLeft: width / 2 - (PICTURE.width / 2) * device,
    volumeTop: pictureTop + PICTURE.volume * device,
  };
}

/** From the window's edge to the inner side of a column of blocks. */
export const columnsInside = ({ edge, block }: BoardLayout) => edge + block;

/** Where the guide lines begin at the blocks, in the units of the picture. */
export interface LineStarts {
  left: number;
  right: number;
  stub: number;          // the shortest first stretch of a line
  rows: number[];        // the middle of each of the five rows
  under: number;         // the line to the groups under the device
  volume: number;
}

export function lineStarts(layout: BoardLayout, width: number): LineStarts {
  const { unit, device, rows, head, inner, pictureLeft, pictureTop } = layout;
  const x = (px: number) => (px - pictureLeft) / device;
  const y = (px: number) => (px - pictureTop) / device;
  return {
    left: x(columnsInside(layout)),
    right: x(width - columnsInside(layout)),
    stub: 8 / device,
    rows: rows.map((top) => y(top + head + BLOCK.height * unit + inner / 2)),
    under: y(rows[4]!) - UNDER.line,
    volume: PICTURE.volume + (BLOCK.height * unit) / device,
  };
}
