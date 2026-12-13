// SPDX-License-Identifier: GPL-3.0-only
// A controller button and what it does, in the footer of the window or of a popup. It can be clicked as well.

// it takes neither the focus nor the selection
export function Hint({ button, label, press }: { button: string; label: string; press: () => void }) {
  return (
    <button type="button" className="footer__hint" tabIndex={-1} data-passive onPointerDown={(e) => e.preventDefault()} onClick={press}>
      <kbd>{button}</kbd>{label}
    </button>
  );
}
