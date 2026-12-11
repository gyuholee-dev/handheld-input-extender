// SPDX-License-Identifier: GPL-3.0-only
// The app's own icons (assets/icons: inputs and what they send) and a few common ones.
const files = import.meta.glob<string>('../assets/icons/*.svg', { eager: true, query: '?raw', import: 'default' });
const OWN: Record<string, string> = Object.fromEntries(Object.entries(files).map(([path, svg]) => [path.slice(path.lastIndexOf('/') + 1, -4), svg]));

const COMMON: Record<string, string> = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12.5 5 5 9-11"/>',
  more: '<circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/>',
  edit: '<path d="M4 20h4L19.5 8.500a2.100 2.100 0 0 0-3-3L5 17v3ZM14.500 7.500l3 3"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6.500 7l1 13h9l1-13"/>',
  upload: '<path d="M12 15V4m0 0-4 4m4-4 4 4M4 15v5h16v-5"/>',
  download: '<path d="M12 4v11m0 0-4-4m4 4 4-4M4 15v5h16v-5"/>',
  restore: '<path d="M4 12a8 8 0 1 0 2.500-5.800M4 4v4.500h4.500"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3-1-6ZM12 13v7"/>',
  play: '<path d="M8 5v14l11-7Z"/>',
  chevronUp: '<path d="m6 15 6-6 6 6"/>',
  grid: '<path d="M4 4h16v16H4ZM12 4v16M4 12h16"/>',
  expand: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
};

export function Icon({ name, className, label }: { name: string; className?: string; label?: string }) {
  const html = OWN[name]
    ?? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${COMMON[name] ?? ''}</svg>`;
  return (
    <span
      className={className ? `icon ${className}` : 'icon'} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      title={label} dangerouslySetInnerHTML={{ __html: html }} // our own files, bundled with the app
    />
  );
}
