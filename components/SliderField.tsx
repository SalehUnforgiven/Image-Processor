interface SliderFieldProps {
  id: string;
  label: string;
  min: number;
  max: number;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export function SliderField({ id, label, min, max, value, disabled = false, onChange }: SliderFieldProps) {
  return (
    <label className="slider" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.valueAsNumber;
          if (!Number.isInteger(next)) return;
          onChange(next);
        }}
      />
      <strong>{value}</strong>
    </label>
  );
}
