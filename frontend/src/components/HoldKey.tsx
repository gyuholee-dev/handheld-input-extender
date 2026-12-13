// SPDX-License-Identifier: GPL-3.0-only
// A controller button that does something when held, as a hint: the ring around its letter, and on it the gauge while it is
// held. The end of the gauge's animation is the end of the hold. The same with the pointer on it.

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
  ref?: React.Ref<HTMLButtonElement>;
}

export function HoldKey({ button, label, holding, disabled, press, release, drop, done, ref }: Props) {
  return (
    // it takes neither the focus nor the selection: it acts on what is selected
    <button
      ref={ref} type="button" className="footer__hint" disabled={disabled} tabIndex={-1} data-passive
      onPointerDown={(event) => { event.preventDefault(); press(); }} onPointerUp={release} onPointerLeave={drop}
      onPointerCancel={drop} onContextMenu={(event) => event.preventDefault()}
    >
      <span className="footer__key">
        <kbd>{button}</kbd>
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
