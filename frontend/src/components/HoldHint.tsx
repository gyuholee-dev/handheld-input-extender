// SPDX-License-Identifier: GPL-3.0-only
// Y in a footer. Let go at once: `tap`. Held until the gauge on the ring around the Y has closed: `held`. The same with the pointer on it.
// The end of the ring's animation is the end of the hold.
import { useEffect, useRef, useState } from 'react';

// what the controller's Y sends in Steam's desktop layouts: Space (Steam Deck's), Page Down (Xbox's)
const isY = (key: string) => key === ' ' || key === 'PageDown';
const TYPING = 'textarea, input[type=text], input[type=number], input:not([type])';

interface Props {
  label: string;
  disabled?: boolean;
  tap: () => void;
  held: () => void;
}

export function HoldHint({ label, disabled, tap, held: long }: Props) {
  const [holding, setHolding] = useState(false);
  const held = useRef(false);
  const button = useRef<HTMLButtonElement>(null);

  const hold = (next: boolean) => {
    held.current = next;
    setHolding(next);
  };
  const press = () => {
    if (!disabled) hold(true);
  };
  const release = () => {
    if (!held.current) return;
    hold(false);
    tap();
  };
  const closed = () => {
    hold(false);
    long();
  };
  // the key belongs to what is on top: the popup this hint is in, or the window when no popup is open
  const mine = () => ([...document.querySelectorAll('dialog[open]')].at(-1) ?? null) === button.current?.closest('dialog');

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (!isY(event.key) || (event.target as Element).matches(TYPING) || !mine()) return;
      event.preventDefault();
      if (!event.repeat) press();
    };
    const up = (event: KeyboardEvent) => {
      if (!isY(event.key) || !mine()) return;
      event.preventDefault();
      release();
    };
    const gone = () => hold(false); // the release would not arrive
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', gone);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', gone);
    };
  });

  return (
    // it takes neither the focus nor the selection: it acts on what is selected
    <button
      ref={button} type="button" className={holding ? 'footer__hint is-holding' : 'footer__hint'} disabled={disabled} tabIndex={-1} data-passive
      onPointerDown={(event) => { event.preventDefault(); press(); }} onPointerUp={release} onPointerLeave={() => hold(false)}
      onPointerCancel={() => hold(false)} onContextMenu={(event) => event.preventDefault()}
    >
      <span className="footer__key">
        <kbd>Y</kbd>
        {!disabled && (
          <svg className="footer__gauge" viewBox="0 0 28 28" aria-hidden="true">
            <circle className="footer__rail" cx="14" cy="14" r="12.5" />
            {holding && <circle className="footer__fill" cx="14" cy="14" r="12.5" pathLength="100" onAnimationEnd={closed} />}
          </svg>
        )}
      </span>
      {label}
    </button>
  );
}
