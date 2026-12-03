import type { OutputFormat, OutputSettings } from '../shared/types';
import { Section } from './Section';
import { SliderField } from './SliderField';

interface FormatsSectionProps {
  formats: OutputSettings;
  onChange: (formats: OutputSettings) => void;
}

interface FormatRow {
  id: OutputFormat;
  label: string;
  detail: string;
  min: number;
  max: number;
  sliderLabel: string;
}

const FORMAT_ROWS: FormatRow[] = [
  {
    id: 'jpeg',
    label: 'JPEG',
    detail: 'Transparent pixels are flattened onto the background color.',
    min: 1,
    max: 100,
    sliderLabel: 'Quality',
  },
  {
    id: 'webp',
    label: 'WebP',
    detail: 'Keeps transparency.',
    min: 1,
    max: 100,
    sliderLabel: 'Quality',
  },
  {
    id: 'png',
    label: 'PNG',
    detail: 'Lossless. Higher compression is smaller and slower.',
    min: 0,
    max: 9,
    sliderLabel: 'Compression',
  },
  {
    id: 'avif',
    label: 'AVIF',
    detail: 'Keeps transparency.',
    min: 1,
    max: 100,
    sliderLabel: 'Quality',
  },
];

function isEnabled(formats: OutputSettings, id: OutputFormat): boolean {
  return formats[id].enabled;
}

function sliderValue(formats: OutputSettings, id: OutputFormat): number {
  if (id === 'png') return formats.png.compressionLevel;
  if (id === 'jpeg') return formats.jpeg.quality;
  if (id === 'webp') return formats.webp.quality;
  return formats.avif.quality;
}

function withEnabled(formats: OutputSettings, id: OutputFormat, enabled: boolean): OutputSettings {
  if (id === 'jpeg') return { ...formats, jpeg: { ...formats.jpeg, enabled } };
  if (id === 'webp') return { ...formats, webp: { ...formats.webp, enabled } };
  if (id === 'png') return { ...formats, png: { ...formats.png, enabled } };
  return { ...formats, avif: { ...formats.avif, enabled } };
}

function withSliderValue(formats: OutputSettings, id: OutputFormat, value: number): OutputSettings {
  if (id === 'png') return { ...formats, png: { ...formats.png, compressionLevel: value } };
  if (id === 'jpeg') return { ...formats, jpeg: { ...formats.jpeg, quality: value } };
  if (id === 'webp') return { ...formats, webp: { ...formats.webp, quality: value } };
  return { ...formats, avif: { ...formats.avif, quality: value } };
}

export function FormatsSection({ formats, onChange }: FormatsSectionProps) {
  return (
    <Section
      step="04"
      title="Formats and quality"
      description="Each selected format writes its own file. JPEG defaults to 85, WebP to 80, and AVIF to 65."
    >
      <div className="format-list">
        {FORMAT_ROWS.map((row) => {
          const enabled = isEnabled(formats, row.id);
          return (
            <div className="format" key={row.id}>
              <label className="format-head">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(event) => onChange(withEnabled(formats, row.id, event.target.checked))}
                />
                <span>
                  <strong>{row.label}</strong>
                  <small>{row.detail}</small>
                </span>
              </label>
              {enabled ? (
                <SliderField
                  id={`${row.id}-quality`}
                  label={row.sliderLabel}
                  min={row.min}
                  max={row.max}
                  value={sliderValue(formats, row.id)}
                  onChange={(value) => onChange(withSliderValue(formats, row.id, value))}
                />
              ) : null}
              {enabled && row.id === 'jpeg' ? (
                <div className="color-row">
                  <label htmlFor="jpeg-background">Background</label>
                  <input
                    id="jpeg-background"
                    type="color"
                    value={formats.jpeg.background}
                    onChange={(event) =>
                      onChange({ ...formats, jpeg: { ...formats.jpeg, background: event.target.value } })
                    }
                  />
                  <code>{formats.jpeg.background}</code>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </Section>
  );
}
