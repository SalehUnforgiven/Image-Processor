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
  { id: 'contain', title: 'Contain', detail: 'Show the entire image inside the frame.' },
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
      description="Width only is the default. Contain is the default when both sides are fixed, so the whole image stays visible."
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
          <label className="field" htmlFor="resize-width">
            <span>Width</span>
            <span className="unit">
              <input
                id="resize-width"
                type="number"
                min={DIMENSION_MIN}
                max={DIMENSION_MAX}
                step={1}
                value={resize.width}
                onChange={(event) => {
                  const next = readDimension(event.target.value);
                  if (next === null) return;
                  onChange({ ...resize, width: next });
                }}
              />
              <em>px</em>
            </span>
          </label>
        ) : null}
        {resize.mode !== 'width' ? (
          <label className="field" htmlFor="resize-height">
            <span>Height</span>
            <span className="unit">
              <input
                id="resize-height"
                type="number"
                min={DIMENSION_MIN}
                max={DIMENSION_MAX}
                step={1}
                value={resize.height}
                onChange={(event) => {
                  const next = readDimension(event.target.value);
                  if (next === null) return;
                  onChange({ ...resize, height: next });
                }}
              />
              <em>px</em>
            </span>
          </label>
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
          checked={resize.withoutEnlargement}
          onChange={(event) => onChange({ ...resize, withoutEnlargement: event.target.checked })}
        />
        <span>
          <strong>Do not enlarge smaller images</strong>
          <small>Images already within the target size stay at their original pixel size.</small>
        </span>
      </label>
    </Section>
  );
}
