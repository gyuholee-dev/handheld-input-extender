// SPDX-License-Identifier: GPL-3.0-only
// The line round an icon in a block: the icon's own shapes, drawn again behind it, white and thicker by the width of the line.
// Drawn from the shapes (not blurred from a picture), so the line is as thick everywhere and the corners keep their shape.
const SVG = 'http://www.w3.org/2000/svg';
const SHAPES = new Set(['rect', 'circle', 'ellipse', 'path', 'line', 'polygon', 'polyline']);

/** the value of an attribute on the shape, or else on the nearest element round it that has it */
const inherited = (shape: Element, name: string) => shape.closest(`[${name}]`)?.getAttribute(name) ?? null;

/**
 * puts the line behind the shapes of `icon` (a nested svg); `pixels` is how far it reaches out, in the pixels the icon is shown in.
 * The masks are left out of the line, so what a mask cuts out (a letter, the lens of the magnifier) is filled white.
 */
export function addOutline(icon: Element, pixels: number): void {
  const height = Number(icon.getAttribute('viewBox')!.split(/[ ,]+/)[3]);
  const extra = (2 * pixels * height) / Number(icon.getAttribute('height'));     // both sides of the shape, in the icon's own units
  const line = document.createElementNS(SVG, 'g');
  line.setAttribute('class', 'outline');
  for (const shape of icon.querySelectorAll('*')) {
    if (!SHAPES.has(shape.localName) || shape.closest('mask, defs')) continue;
    const filled = inherited(shape, 'fill') !== 'none';                           // a line icon sets fill and stroke on the svg itself
    const stroked = ![null, 'none'].includes(inherited(shape, 'stroke'));
    if (!filled && !stroked) continue;                                            // not drawn at all (it only exists for a mask or a hint)
    const copy = shape.cloneNode(false) as Element;
    for (const name of ['mask', 'opacity', 'stroke-dasharray', 'style']) copy.removeAttribute(name);
    // (a shape marked data-outline="filled" in its file has what it goes round filled too: the ring of a touch)
    copy.setAttribute('fill', filled || shape.getAttribute('data-outline') === 'filled' ? '#fff' : 'none');
    copy.setAttribute('stroke', '#fff');
    copy.setAttribute('stroke-width', (Number(inherited(shape, 'stroke-width') ?? 0) + extra).toFixed(2));
    copy.setAttribute('stroke-linejoin', 'round');
    copy.setAttribute('stroke-linecap', 'round');
    line.append(copy);
  }
  // the dimmer parts get a darker colour of their own instead of being see-through, so the white behind them does not wash them out
  for (const shape of icon.querySelectorAll<SVGElement>('[opacity]')) {
    if (shape.closest('mask, defs, .outline') || Number(shape.getAttribute('opacity')) >= 1) continue;
    shape.removeAttribute('opacity');
    shape.style[inherited(shape, 'fill') === 'none' ? 'stroke' : 'fill'] = 'var(--icon-dim)';   // a ring keeps its line, not a fill
  }
  icon.prepend(line);
}
