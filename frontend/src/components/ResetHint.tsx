// SPDX-License-Identifier: GPL-3.0-only
// Y in the footer. Let go at once: the selected block goes back to its default. Held until the ring around the Y has
// closed: all of the tab does. The same with the pointer on it. The end of the ring's animation is the end of the hold.
import { useEffect, useRef, useState } from 'react';
import { resetSelected, resetTab, tabReset } from '@/lib/defaults';
import { t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';

// what the controller's Y sends in Steam's desktop layouts: Space (Steam Deck's), Page Down (Xbox's)
const isY = (key: string) => key === ' ' || key === 'PageDown';
const TYPING = 'textarea, input[type=text], input[type=number], input:not([type])';

export function ResetHint() {
  const resettable = useAppStore((s) => {
    const profile = currentProfile(s);
    return !!profile && !!tabReset(profile, s.layer, s.tab);
  });
  const [holding, setHolding] = useState(false);
  const held = useRef(false);

  const hold = (next: boolean) => {
    held.current = next;
    setHolding(next);
  };
  const press = () => {
    const state = useAppStore.getState();
    const profile = currentProfile(state);
    if (profile && tabReset(profile, state.layer, state.tab)) hold(true);
  };
  const release = () => {
    if (!held.current) return;
    hold(false);
    resetSelected();
  };
  const closed = () => {
    hold(false);
    resetTab();
  };

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (!isY(event.key) || (event.target as Element).matches(TYPING) || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      if (!event.repeat) press();
    };
    const up = (event: KeyboardEvent) => {
      if (!isY(event.key)) return;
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
      className={`footer__hint footer__button${holding ? ' is-holding' : ''}`} disabled={!resettable} tabIndex={-1} data-passive
      onPointerDown={(event) => { event.preventDefault(); press(); }} onPointerUp={release} onPointerLeave={() => hold(false)}
      onPointerCancel={() => hold(false)} onContextMenu={(event) => event.preventDefault()}
    >
      <span className="footer__key">
        <kbd>Y</kbd>
        {holding && (
          <svg className="footer__gauge" viewBox="0 0 28 28" aria-hidden="true">
            <circle cx="14" cy="14" r="12.5" pathLength="100" onAnimationEnd={closed} />
          </svg>
        )}
      </span>
      {t.defaults.footer}
    </button>
  );
}
