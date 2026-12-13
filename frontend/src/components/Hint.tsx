// SPDX-License-Identifier: GPL-3.0-only
// A controller button and what it does, in the footer of the window or of a popup. It can be clicked as well.
import { FootKey } from './FootKey';

// The arrows reach it; a click leaves the focus and the selection where they are (`data-passive`).
export function Hint({ button, label, press }: { button: string; label: string; press: () => void }) {
  return (
    <button type="button" className="footer__hint" data-passive onPointerDown={(e) => e.preventDefault()} onClick={press}>
      <FootKey button={button} />{label}
    </button>
  );
}
