// SPDX-License-Identifier: GPL-3.0-only
// A slider that saves when it is let go, not at every step on the way.
import { useEffect, useRef, useState, type CSSProperties } from 'react';

interface Props { label: string; value: number; min: number; max: number; step: number; show: (value: number) => string; commit: (value: number) => void }

export function Slider({ label, value, min, max, step, show, commit }: Props) {
  const [moving, setMoving] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(commit);
  done.current = commit;
  useEffect(() => setMoving(value), [value]);
  // the browser's own change event comes once the value is settled (React's onChange comes at every step)
  useEffect(() => {
    const element = input.current!;
    const settled = () => done.current(Number(element.value));
    element.addEventListener('change', settled);
    return () => element.removeEventListener('change', settled);
  }, []);
  return (
    <>
      <input ref={input} type="range" aria-label={label} min={min} max={max} step={step} value={moving} onChange={(e) => setMoving(Number(e.target.value))}
        style={{ '--p': `${((moving - min) / (max - min)) * 100}%` } as CSSProperties} /> {/* the filled part: set as the value moves */}
      <span className="row__value">{show(moving)}</span>
    </>
  );
}
