// SPDX-License-Identifier: GPL-3.0-only
// A range input with its value written next to it.
interface Props { label: string; value: number; min: number; max: number; step: number; show: (value: number) => string; onChange: (value: number) => void }

export function Slider({ label, value, min, max, step, show, onChange }: Props) {
  return (
    <span className="fld__group">
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="val slider__value">{show(value)}</span>
    </span>
  );
}
