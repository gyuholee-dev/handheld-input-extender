// SPDX-License-Identifier: GPL-3.0-only
// An icon by its name. A name is a file of assets/icons/, and each has three more versions: '<name>-line' (its file in
// icons/ or icons-line/, else the filled drawing), '<name>-accent' and '<name>-outline' (both drawn from the filled one).
import { addOutline } from './icon-outline';

export type IconFiles = Record<string, string>;

// an outlined icon: the line reaches 2 of 24 beyond the shapes, at whatever size the icon is shown
const OUTLINE = { height: 24, reach: 2 };

/** the accent version: what a mask cuts out of a shape (a letter, the lens of the magnifier) is white, not see-through */
function fillInside(icon: Element): void {
  if (icon.getAttribute('data-accent') === 'open') return;      // its file says so: what is cut out stays see-through
  const drawn = (element: Element) => !element.closest('mask, defs');
  // a face of white under every masked shape, a little smaller than it so that no white shows round its edge
  const faces = [...icon.querySelectorAll('[mask]')].filter(drawn).map((shape) => {
    const face = shape.cloneNode(true) as SVGElement;
    for (const name of ['mask', 'opacity']) face.removeAttribute(name);
    face.setAttribute('fill', '#fff');
    face.style.cssText = 'transform-box: fill-box; transform-origin: center; scale: .9';   // `scale` leaves the shape's own transform in place
    return face;
  });
  // the dimmer parts take a darker colour of their own: see-through, they would turn pale over the white
  for (const shape of [...icon.querySelectorAll<SVGElement>('[opacity]')].filter(drawn)) {
    shape.removeAttribute('opacity');
    shape.style.fill = 'var(--icon-dim)';
  }
  icon.prepend(...faces);
}

/** the svg of the icon, or null for a name there is no icon of; its ids start with `prefix`, so several can be in one page */
export function drawIcon(files: IconFiles, name: string, prefix: string): Element | null {
  const file = (folder: string, of: string) => files[`../assets/${folder}/${of}.svg`];
  let source = file('icons', name);
  let version = '';
  if (!source) {
    const [, base, ending] = /^(.+)-(line|accent|outline)$/.exec(name) ?? [];
    if (!base) return null;
    source = (ending === 'line' ? file('icons-line', base) : undefined) ?? file('icons', base);
    version = ending!;
  }
  if (!source) return null;
  const text = source.slice(source.indexOf('<svg')).replaceAll('id="', `id="${prefix}-`).replaceAll('url(#', `url(#${prefix}-`);
  const icon = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (version === 'accent') {
    fillInside(icon);
    icon.classList.add('icon--accent');
  }
  if (version === 'outline') {
    icon.setAttribute('height', String(OUTLINE.height));
    addOutline(icon, Number(icon.getAttribute('data-reach') ?? OUTLINE.reach));   // a file may ask for a thinner line
    icon.removeAttribute('height');
    icon.classList.add('icon--outline');
  }
  return icon;
}
