// SPDX-License-Identifier: GPL-3.0-only
// A controller button that does something when held, as a hint: the ring around its letter, and on it the gauge while it is
// held. The end of the gauge's animation is the end of the hold. The same with the pointer on it.

import { FootKey } from './FootKey';

interface Props {
  button: string;
  label: string;
  holding: boolean;
  disabled?: boolean;
  press: () => void;
  release: () => void;
  /** the pointer left: the hold is given up */
  drop: () => void;
  done: () => void;
  /** which sign to show, whatever is used now */
  keyboard?: boolean;
  /** pressed with A or Enter while it has the focus */
  activate?: () => void;
  ref?: React.Ref<HTMLButtonElement>;
}

export function HoldKey({ button, label, holding, disabled, press, release, drop, done, activate, keyboard, ref }: Props) {
  return (
    // a click leaves the focus and the selection where they are: it acts on what is selected
    <button
      ref={ref} type="button" className="footer__hint" disabled={disabled} data-passive
      onClick={(event) => { if (event.detail === 0) activate?.(); }}
      onPointerDown={(event) => { event.preventDefault(); press(); }} onPointerUp={release} onPointerLeave={drop}
      onPointerCancel={drop} onContextMenu={(event) => event.preventDefault()}
    >
      <span className="footer__key">
        <FootKey button={button} keyboard={keyboard} />
        {!disabled && (
          <svg className="footer__gauge" viewBox="0 0 28 28" aria-hidden="true">
            <circle className="footer__rail" cx="14" cy="14" r="12.5" />
            {holding && <circle className="footer__fill" cx="14" cy="14" r="12.5" pathLength="100" onAnimationEnd={done} />}
          </svg>
        )}
      </span>
      {label}
    </button>
  );
}
