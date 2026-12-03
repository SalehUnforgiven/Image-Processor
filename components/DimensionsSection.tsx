import { useEffect, useState } from 'react';
import { DIMENSION_MAX, DIMENSION_MIN } from '../shared/constants';
import type { FitMode, ResizeMode, ResizeSettings } from '../shared/types';
import { Section } from './Section';

interface DimensionsSectionProps {
  resize: ResizeSettings;
  onChange: (resize: ResizeSettings) => void;
}

const RESIZE_MODES: Array<{ id: ResizeMode; title: string; detail: string }> = [
  { id: 'fixed', title: 'Fixed size', detail: 'Set both width and height.' },
  { id: 'width', title: 'Width only', detail: 'Height follows the aspect ratio.' },
  { id: 'height', title: 'Height only', detail: 'Width follows the aspect ratio.' },
];

const FIT_MODES: Array<{ id: FitMode; title: string; detail: string }> = [
  { id: 'contain', title: 'Contain', detail: 'Fit the whole image inside the frame.' },
  { id: 'cover', title: 'Cover', detail: 'Fill the frame and crop the excess.' },
  { id: 'fill', title: 'Fill', detail: 'Stretch to the exact width and height.' },
];

function readDimension(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < DIMENSION_MIN || parsed > DIMENSION_MAX) return null;
  return parsed;
}

export function DimensionsSection({ resize, onChange }: DimensionsSectionProps) {
  return (
    <Section
      step="03"
      title="Dimensions"
      description="Choose how scanned images will be resized. The output column uses each image's scanned width and height."
    >
      <fieldset className="plain">
        <legend>Resize mode</legend>
        <div className="choices">
          {RESIZE_MODES.map((mode) => (
            <label className="choice" key={mode.id}>
              <input
                type="radio"
                name="resize-mode"
                value={mode.id}
                checked={resize.mode === mode.id}
                onChange={() => onChange({ ...resize, mode: mode.id })}
              />
              <span>
                <strong>{mode.title}</strong>
                <small>{mode.detail}</small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="folder-grid">
        {resize.mode !== 'height' ? (
          <DimensionField
            id="resize-width"
            label="Width"
            value={resize.width}
            onValue={(width) => onChange({ ...resize, width })}
          />
        ) : null}
        {resize.mode !== 'width' ? (
          <DimensionField
            id="resize-height"
            label="Height"
            value={resize.height}
            onValue={(height) => onChange({ ...resize, height })}
          />
        ) : null}
      </div>

      {resize.mode === 'fixed' ? (
        <fieldset className="plain">
          <legend>Fit</legend>
          <div className="choices">
            {FIT_MODES.map((fit) => (
              <label className="choice" key={fit.id}>
                <input
                  type="radio"
                  name="fit-mode"
                  value={fit.id}
                  checked={resize.fit === fit.id}
                  onChange={() => onChange({ ...resize, fit: fit.id })}
                />
                <span>
                  <strong>{fit.title}</strong>
                  <small>{fit.detail}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <p className="hint">Aspect ratio is preserved, so fit and crop do not apply in this mode.</p>
      )}

      <label className="checkline">
        <input
          type="checkbox"
          checked={!resize.withoutEnlargement}
          onChange={(event) => onChange({ ...resize, withoutEnlargement: !event.target.checked })}
        />
        <span>
          <strong>Allow upscaling</strong>
          <small>Off by default. Smaller images keep their original pixel size.</small>
        </span>
      </label>
    </Section>
  );
}

function DimensionField({
  id,
  label,
  value,
  onValue,
}: {
  id: string;
  label: string;
  value: number;
  onValue: (next: number) => void;
}) {
  const [text, setText] = useState(() => (Number.isInteger(value) ? String(value) : ''));
  const [error, setError] = useState<string | null>(null);
  const errorId = `${id}-error`;

  useEffect(() => {
    if (Number.isInteger(value)) {
      setText(String(value));
      setError(null);
    }
  }, [value]);

  return (
    <label className="field" htmlFor={id}>
      <span>{label}</span>
      <span className="unit">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={text}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            const nextText = event.target.value;
            setText(nextText);
            const next = readDimension(nextText);
            if (next === null) {
              setError(`Enter a whole number from ${DIMENSION_MIN} to ${DIMENSION_MAX}.`);
              onValue(Number.NaN);
              return;
            }
            setError(null);
            onValue(next);
          }}
        />
        <em>px</em>
      </span>
      {error ? (
        <p className="error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </label>
  );
}
