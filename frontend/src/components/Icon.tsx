// SPDX-License-Identifier: GPL-3.0-only
// The app's own icons (assets/icons: inputs and what they send) and a few common ones.
import { useMemo } from 'react';

// two drawings of each: filled (assets/icons, the default) and line (assets/icons-line, where a line is wanted: a disabled one, say).
// A line version exists for those that were redrawn; for the others the one drawing serves both.
const byName = (files: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(files).map(([path, svg]) => [path.slice(path.lastIndexOf('/') + 1, -4), svg]));
const OWN = byName(import.meta.glob<string>('../assets/icons/*.svg', { eager: true, query: '?raw', import: 'default' }));
const OWN_LINE = byName(import.meta.glob<string>('../assets/icons-line/*.svg', { eager: true, query: '?raw', import: 'default' }));

// filled where a shape can be; the strokes left are lines by nature (a plus, a check, an arrow's shaft)
const COMMON: Record<string, string> = {
  enter: '<path d="M19 5v6a3 3 0 0 1-3 3H6m0 0 4-4m-4 4 4 4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  space: '<path d="M4 9v5h16V9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  help: '<path d="M8 8.500a4 4 0 1 1 5.800 3.600c-1.200.600-1.800 1.400-1.800 2.700v.4" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="19.500" r="1.700"/>',
  plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  check: '<path d="m5 12.5 5 5 9-11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  more: '<circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/>',
  edit: '<path d="M3.5 20.5v-4L16 4a2.100 2.100 0 0 1 3 0l1 1a2.100 2.100 0 0 1 0 3L7.500 20.500h-4Z"/>',
  copy: '<rect x="8.500" y="8.500" width="12" height="12" rx="2.500"/><path d="M15 6.500V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h.5v-3.500a3 3 0 0 1 3-3H15Z" opacity=".5"/>',
  trash: '<path d="M9 3h6l.5 2H20v2H4V5h4.500L9 3ZM5.500 8.500h13L17.500 21h-11L5.500 8.500Z"/>',
  upload: '<path d="M12 3.500 18 10h-4v6h-4v-6H6l6-6.500ZM4 15h3v3h10v-3h3v6H4v-6Z"/>',
  download: '<path d="M12 16.500 6 10h4V4h4v6h4l-6 6.500ZM4 15h3v3h10v-3h3v6H4v-6Z"/>',
  pin: '<path d="M8.500 3.500h7l-1 6 3 3.500H6.500l3-3.500-1-6ZM10.800 13h2.400v8h-2.400v-8Z"/>',
  play: '<path d="M7 4.500v15l12.500-7.500Z"/>',
  chevronUp: '<path d="m6 15 6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.500"/><rect x="13" y="4" width="7" height="7" rx="1.500"/><rect x="4" y="13" width="7" height="7" rx="1.500"/><rect x="13" y="13" width="7" height="7" rx="1.500"/>',
  expand: '<path d="M3.500 3.500h6v2.500h-3.500v3.500h-2.500ZM14.500 3.500h6v6h-2.500v-3.500h-3.500ZM20.500 14.500v6h-6v-2.500h3.500v-3.500ZM9.500 20.500h-6v-6h2.500v3.500h3.500Z"/>',
};

const COMMON_LINE: Record<string, string> = {
  more: '<circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/>',
  edit: '<path d="M4 20h4L19.5 8.500a2.100 2.100 0 0 0-3-3L5 17v3ZM14.500 7.500l3 3"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6.500 7l1 13h9l1-13"/>',
  upload: '<path d="M12 15V4m0 0-4 4m4-4 4 4M4 15v5h16v-5"/>',
  download: '<path d="M12 4v11m0 0-4-4m4 4 4-4M4 15v5h16v-5"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3-1-6ZM12 13v7"/>',
  play: '<path d="M8 5v14l11-7Z"/>',
  grid: '<path d="M4 4h16v16H4ZM12 4v16M4 12h16"/>',
  expand: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
};

// the masks in the files carry the same id: each use gets its own, so one that is hidden cannot take the others' away
let uses = 0;
const own = (svg: string) => {
  if (!svg.includes('id="m"')) return svg;
  const id = `m${++uses}`;
  return svg.replace('id="m"', `id="${id}"`).replaceAll('url(#m)', `url(#${id})`);
};

export function Icon({ name, className, label, line }: { name: string; className?: string; label?: string; line?: boolean }) {
  const html = useMemo(() => {
    if (line) {
      const drawn = OWN_LINE[name] ?? OWN[name];
      if (drawn) return own(drawn);
      const body = COMMON_LINE[name] ?? COMMON[name] ?? '';
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
    }
    return own(OWN[name] ?? `<svg viewBox="0 0 24 24" fill="currentColor">${COMMON[name] ?? ''}</svg>`);
  }, [name, line]);
  return (
    <span
      className={className ? `icon ${className}` : 'icon'} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      title={label} dangerouslySetInnerHTML={{ __html: html }} // our own files, bundled with the app
    />
  );
}
