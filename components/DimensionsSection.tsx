import { useEffect, useState } from 'react';
import { ASPECT_PRESETS, ASPECT_PRESET_ORDER, CROP_ANCHORS, CROP_ANCHOR_ORDER } from '../shared/crop';
import { DIMENSION_MAX, DIMENSION_MIN, RATIO_MAX } from '../shared/constants';
import type { ScanImageRecord } from '../shared/scan';
import type { AspectPreset, CropAnchor, CropSettings, FitMode, ProcessingMode, ResizeMode, ResizeSettings } from '../shared/types';
import { CropPreview } from './CropPreview';
import { Section } from './Section';

interface DimensionsSectionProps {
  resize: ResizeSettings;
  processingMode: ProcessingMode;
  crop: CropSettings;
  images: ScanImageRecord[];
  inputDir: string | null;
  onResize: (resize: ResizeSettings) => void;
  onProcessingMode: (processingMode: ProcessingMode) => void;
  onCrop: (crop: CropSettings) => void;
}

const PROCESSING_MODES: Array<{ id: ProcessingMode; title: string; detail: string }> = [
  { id: 'resize', title: 'Resize Only', detail: 'Keep the current resize behavior.' },
  { id: 'crop', title: 'Crop Only', detail: 'Crop to an aspect ratio without resizing.' },
  { id: 'crop-resize', title: 'Crop & Resize', detail: 'Crop to the target ratio, then resize to the exact size.' },
];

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

function readRatio(value: string): number | null {
  if (!/^\d+(\.\d{1,4})?$/.test(value)) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > RATIO_MAX) return null;
  return parsed;
}

export function DimensionsSection({
  resize,
  processingMode,
  crop,
  images,
  inputDir,
  onResize,
  onProcessingMode,
  onCrop,
}: DimensionsSectionProps) {
  return (
    <Section
      step="03"
      title="Processing"
      description="Choose resize, crop, or crop and resize. Output format and quality stay in the next section."
    >
      <fieldset className="plain">
        <legend>Processing mode</legend>
        <div className="choices">
          {PROCESSING_MODES.map((mode) => (
            <label className="choice" key={mode.id}>
              <input
                type="radio"
                name="processing-mode"
                value={mode.id}
                checked={processingMode === mode.id}
                onChange={() => onProcessingMode(mode.id)}
              />
              <span>
                <strong>{mode.title}</strong>
                <small>{mode.detail}</small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {processingMode === 'resize' ? (
        <>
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
                    onChange={() => onResize({ ...resize, mode: mode.id })}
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
                onValue={(width) => onResize({ ...resize, width })}
              />
            ) : null}
            {resize.mode !== 'width' ? (
              <DimensionField
                id="resize-height"
                label="Height"
                value={resize.height}
                onValue={(height) => onResize({ ...resize, height })}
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
                      onChange={() => onResize({ ...resize, fit: fit.id })}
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

          <UpscaleField
            checked={!resize.withoutEnlargement}
            detail="Off by default. Smaller images keep their original pixel size."
            onChange={(allow) => onResize({ ...resize, withoutEnlargement: !allow })}
          />
        </>
      ) : null}

      {processingMode === 'crop' ? (
        <>
          <AspectPicker preset={crop.preset} onChange={(preset) => onCrop({ ...crop, preset })} />
          {crop.preset === 'custom' ? (
            <div className="folder-grid">
              <RatioField
                id="ratio-width"
                label="Ratio width"
                value={crop.ratioWidth}
                onValue={(ratioWidth) => onCrop({ ...crop, ratioWidth })}
              />
              <RatioField
                id="ratio-height"
                label="Ratio height"
                value={crop.ratioHeight}
                onValue={(ratioHeight) => onCrop({ ...crop, ratioHeight })}
              />
            </div>
          ) : null}
          <AnchorPicker anchor={crop.anchor} onChange={(anchor) => onCrop({ ...crop, anchor })} />
          <p className="hint">The largest matching region is kept. Images are not resized in this mode.</p>
        </>
      ) : null}

      {processingMode === 'crop-resize' ? (
        <>
          <div className="folder-grid">
            <DimensionField
              id="crop-resize-width"
              label="Width"
              value={resize.width}
              onValue={(width) => onResize({ ...resize, width })}
            />
            <DimensionField
              id="crop-resize-height"
              label="Height"
              value={resize.height}
              onValue={(height) => onResize({ ...resize, height })}
            />
          </div>
          <AnchorPicker anchor={crop.anchor} onChange={(anchor) => onCrop({ ...crop, anchor })} />
          <UpscaleField
            checked={!resize.withoutEnlargement}
            detail="Off by default. Images that cannot reach the exact target without enlarging are skipped."
            onChange={(allow) => onResize({ ...resize, withoutEnlargement: !allow })}
          />
          <p className="hint">The image is cropped to the target aspect ratio, then resized to the exact width and height.</p>
        </>
      ) : null}

      {processingMode === 'resize' ? null : (
        <CropPreview
          images={images}
          inputDir={inputDir}
          processingMode={processingMode}
          resize={resize}
          crop={crop}
        />
      )}
    </Section>
  );
}

function UpscaleField({
  checked,
  detail,
  onChange,
}: {
  checked: boolean;
  detail: string;
  onChange: (allow: boolean) => void;
}) {
  return (
    <label className="checkline">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        <strong>Allow upscaling</strong>
        <small>{detail}</small>
      </span>
    </label>
  );
}

function AspectPicker({ preset, onChange }: { preset: AspectPreset; onChange: (preset: AspectPreset) => void }) {
  return (
    <fieldset className="plain">
      <legend>Aspect ratio</legend>
      <div className="choice-grid">
        {ASPECT_PRESET_ORDER.map((id) => {
          const option = id === 'custom' ? { title: 'Custom', detail: 'Enter two numbers' } : ASPECT_PRESETS[id];
          return (
            <label className="choice" key={id}>
              <input
                type="radio"
                name="aspect-preset"
                value={id}
                checked={preset === id}
                onChange={() => onChange(id)}
              />
              <span>
                <strong>{option.title}</strong>
                <small>{option.detail}</small>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function AnchorPicker({ anchor, onChange }: { anchor: CropAnchor; onChange: (anchor: CropAnchor) => void }) {
  const selected = CROP_ANCHORS[anchor];
  return (
    <fieldset className="plain">
      <legend>Crop position</legend>
      <div className="anchor-row">
        <div className="anchor-grid" role="radiogroup" aria-label="Crop position">
          {CROP_ANCHOR_ORDER.map((id) => {
            const option = CROP_ANCHORS[id];
            return (
              <label className="anchor" key={id} title={option.label}>
                <input
                  type="radio"
                  name="crop-anchor"
                  value={id}
                  checked={anchor === id}
                  onChange={() => onChange(id)}
                />
                <span className="anchor-mark" data-x={option.x} data-y={option.y} />
                <span className="sr">{option.label}</span>
              </label>
            );
          })}
        </div>
        <p className="hint">{selected?.label ?? 'Center'}. The same position is used for every image.</p>
      </div>
    </fieldset>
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

function RatioField({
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
  const [text, setText] = useState(() => (Number.isFinite(value) ? String(value) : ''));
  const [error, setError] = useState<string | null>(null);
  const errorId = `${id}-error`;

  useEffect(() => {
    if (Number.isFinite(value) && value > 0) {
      setText(String(value));
      setError(null);
    }
  }, [value]);

  return (
    <label className="field" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        aria-invalid={error !== null}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => {
          const nextText = event.target.value;
          setText(nextText);
          const next = readRatio(nextText);
          if (next === null) {
            setError(`Enter a number greater than 0 and up to ${RATIO_MAX}.`);
            onValue(Number.NaN);
            return;
          }
          setError(null);
          onValue(next);
        }}
      />
      {error ? (
        <p className="error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </label>
  );
}
