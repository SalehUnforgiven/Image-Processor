import { useEffect, useMemo, useState } from 'react';
import { fetchSamplePreview } from '../lib/preview';
import { formatDimension } from '../lib/format';
import { resolveApiToken } from '../lib/api';
import { previewCrop, upscaleWarning } from '../shared/crop';
import type { ScanImageRecord } from '../shared/scan';
import type { CropSettings, ResizeSettings } from '../shared/types';

interface CropPreviewProps {
  images: ScanImageRecord[];
  inputDir: string | null;
  processingMode: 'crop' | 'crop-resize';
  resize: ResizeSettings;
  crop: CropSettings;
}

function imageKey(image: ScanImageRecord): string {
  return `${image.relativeDirectory}/${image.fileName}`;
}

function imageLabel(image: ScanImageRecord): string {
  const name = image.relativeDirectory.length > 0 ? `${image.relativeDirectory}/${image.fileName}` : image.fileName;
  return `${name} · ${formatDimension(image.width, image.height)}`;
}

function formatPercent(area: number): string {
  const percent = Math.round(area * 1000) / 10;
  return Number.isInteger(percent) ? `${percent}%` : `${percent.toFixed(1)}%`;
}

function frameWidth(sourceWidth: number, sourceHeight: number): number {
  const maxWidth = 420;
  const maxHeight = 240;
  const scale = Math.min(maxWidth / sourceWidth, maxHeight / sourceHeight);
  return Math.max(64, Math.round(sourceWidth * scale));
}

export function CropPreview({ images, inputDir, processingMode, resize, crop }: CropPreviewProps) {
  const samples = useMemo(
    () => images.filter((image) => image.status === 'inspected' && image.width !== null && image.height !== null),
    [images],
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const selected = samples.find((image) => imageKey(image) === selectedKey) ?? samples[0] ?? null;
  const activeKey = selected ? imageKey(selected) : null;

  useEffect(() => {
    if (selectedKey !== null && samples.some((image) => imageKey(image) === selectedKey)) return;
    setSelectedKey(samples[0] ? imageKey(samples[0]) : null);
  }, [samples, selectedKey]);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | null = null;
    let cancelled = false;
    setImageUrl(null);
    if (inputDir && selected && resolveApiToken().length > 0) {
      void fetchSamplePreview(
        {
          inputDir,
          relativeDirectory: selected.relativeDirectory,
          fileName: selected.fileName,
        },
        controller.signal,
      )
        .then((blob) => {
          if (cancelled) return;
          const next = URL.createObjectURL(blob);
          if (cancelled) {
            URL.revokeObjectURL(next);
            return;
          }
          objectUrl = next;
          setImageUrl(next);
        })
        .catch((error: unknown) => {
          if (cancelled || (error instanceof DOMException && error.name === 'AbortError')) return;
          setImageUrl(null);
        });
    }
    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [inputDir, selected]);

  if (!selected || selected.width === null || selected.height === null) {
    return <p className="hint">Scan a folder to preview the crop on an image.</p>;
  }

  const plan = previewCrop(selected.width, selected.height, processingMode, resize, crop);
  if (!plan) return <p className="hint">Enter a valid crop to see the preview.</p>;

  const warning = plan.skipped
    ? plan.skipReason
    : plan.upscaling
      ? upscaleWarning(plan.crop.width, plan.crop.height, plan.outputWidth, plan.outputHeight)
      : null;
  const desktopPreview = resolveApiToken().length > 0;

  return (
    <div className="crop-preview">
      <label className="field" htmlFor="crop-sample">
        <span>Sample image</span>
        <select
          id="crop-sample"
          value={activeKey ?? ''}
          onChange={(event) => setSelectedKey(event.target.value)}
        >
          {samples.map((image) => (
            <option key={imageKey(image)} value={imageKey(image)}>
              {imageLabel(image)}
            </option>
          ))}
        </select>
      </label>
      <div className="crop-stage">
        <div
          className="crop-canvas"
          style={{ width: frameWidth(plan.sourceWidth, plan.sourceHeight), aspectRatio: `${plan.sourceWidth} / ${plan.sourceHeight}` }}
        >
          {imageUrl ? <img src={imageUrl} alt="" /> : <div className="crop-fill" />}
          <div
            className="crop-window"
            style={{
              left: `${(plan.crop.left / plan.sourceWidth) * 100}%`,
              top: `${(plan.crop.top / plan.sourceHeight) * 100}%`,
              width: `${(plan.crop.width / plan.sourceWidth) * 100}%`,
              height: `${(plan.crop.height / plan.sourceHeight) * 100}%`,
            }}
          />
        </div>
      </div>
      {!desktopPreview ? <p className="hint">The frame uses this image&apos;s scanned dimensions. The desktop window can show the photo underneath.</p> : null}
      <dl className="stats">
        <div>
          <dt>Original</dt>
          <dd>{formatDimension(plan.sourceWidth, plan.sourceHeight)}</dd>
        </div>
        <div>
          <dt>Crop rectangle</dt>
          <dd>
            {plan.crop.left}, {plan.crop.top} · {formatDimension(plan.crop.width, plan.crop.height)}
          </dd>
        </div>
        <div>
          <dt>Cropped</dt>
          <dd>{formatDimension(plan.crop.width, plan.crop.height)}</dd>
        </div>
        <div>
          <dt>Final output</dt>
          <dd>{plan.skipped ? 'Skipped' : formatDimension(plan.outputWidth, plan.outputHeight)}</dd>
        </div>
        <div>
          <dt>Area retained</dt>
          <dd>{formatPercent(plan.retainedArea)}</dd>
        </div>
      </dl>
      {warning ? (
        <p className={plan.skipped ? 'error' : 'note'} role="status">
          {warning}
        </p>
      ) : null}
    </div>
  );
}
