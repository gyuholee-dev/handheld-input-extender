// SPDX-License-Identifier: GPL-3.0-only
// A faint wide line round the part of the drawing that is hovered or has the focus, outside its own outline only: the same shape drawn
// with a wide stroke, its inside masked away, so it follows the outline whatever the shape is. It closes in once when it comes
// (styles/_drawing.scss). Of the display it is the line inside the bezel.
import { $ } from './dom';

const SVG = 'http://www.w3.org/2000/svg';
const ROOM = 40;        // round the shape, in units of the drawing: as far as the line can reach

const halos = new Map<SVGGraphicsElement, SVGGElement>();
const hovering = matchMedia('(hover: hover)');
let masks = 0;

/** the shape that lights up for an input: itself; of the display the line inside its bezel */
function outlineOf(input: SVGGraphicsElement): SVGGraphicsElement | null {
  if (!input.classList.contains('display')) return input;
  return input.closest('.face')!.querySelector<SVGGraphicsElement>('[data-of="Screen"]');
}

function wanted(board: Element): Set<SVGGraphicsElement> {
  const hover = hovering.matches ? ', [data-part]:hover, [data-part].is-hover, [data-top]:hover, [data-top].is-hover' : '';
  const shapes = [...board.querySelectorAll<SVGGraphicsElement>(`[data-part][data-active], [data-top][data-active]${hover}`)];
  return new Set(shapes.map(outlineOf).filter((shape) => shape !== null));
}

/** `shape` without what the styles and the scripts know it by */
function bare(shape: SVGGraphicsElement): SVGGraphicsElement {
  const copy = shape.cloneNode(false) as SVGGraphicsElement;
  [...copy.attributes].map((attribute) => attribute.name).filter((name) => name === 'class' || name === 'tabindex' || name.startsWith('data-'))
    .forEach((name) => copy.removeAttribute(name));
  return copy;
}

function element(name: string, attributes: Record<string, string | number> = {}): SVGElement {
  const made = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, String(value));
  return made;
}

function make(shape: SVGGraphicsElement): SVGGElement {
  const box = shape.getBBox();
  const area = { x: box.x - ROOM, y: box.y - ROOM, width: box.width + 2 * ROOM, height: box.height + 2 * ROOM };
  const id = `halo-${++masks}`;

  // everything but the inside of the shape
  const mask = element('mask', { id, maskUnits: 'userSpaceOnUse', ...area });
  const inside = bare(shape);
  inside.removeAttribute('transform');          // the mask is in the units of what it masks, its transform already in them
  inside.style.cssText = 'fill: #000; stroke: none';
  mask.append(element('rect', { ...area, fill: '#fff' }), inside);

  const line = bare(shape);
  line.classList.add('halo__line');
  line.setAttribute('mask', `url(#${id})`);
  line.style.setProperty('--line', getComputedStyle(shape).strokeWidth);

  const halo = element('g') as SVGGElement;
  halo.classList.add('halo');
  halo.append(mask, line);
  return halo;
}

export function bindHalo(): void {
  const board = $<SVGSVGElement>('.board');
  const sync = () => {
    const shapes = wanted(board);
    for (const [shape, halo] of halos) if (!shapes.has(shape)) { halo.remove(); halos.delete(shape); }
    for (const shape of shapes) {
      if (halos.has(shape)) continue;
      const halo = make(shape);
      shape.parentNode!.append(halo);
      halos.set(shape, halo);
    }
  };
  // the pointer (:hover) by its events; the larger areas (.is-hover) and the focus (data-active) by the attributes they change
  board.addEventListener('pointerover', sync);
  board.addEventListener('pointerout', sync);
  new MutationObserver(sync).observe(board, { subtree: true, attributeFilter: ['class', 'data-active'] });
}
