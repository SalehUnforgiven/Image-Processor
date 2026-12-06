import { useEffect, useState } from 'react';
import { formatBytes, formatDimension } from '../lib/format';
import { SCAN_PAGE_SIZE } from '../shared/constants';
import { previewCrop } from '../shared/crop';
import { previewOutputSize } from '../shared/resize-preview';
import { formatLabel, type ScanImageRecord, type ScanProgress, type ScanSummary } from '../shared/scan';
import type { CropSettings, ProcessingMode, ResizeSettings } from '../shared/types';

interface ScanResultsProps {
  scanning: boolean;
  progress: ScanProgress | null;
  summary: ScanSummary | null;
  images: ScanImageRecord[];
  processingMode: ProcessingMode;
  crop: CropSettings;
  resize: ResizeSettings;
  note: string | null;
  warnings: string[];
}

export function ScanResults({
  scanning,
  progress,
  summary,
  images,
  processingMode,
  crop,
  resize,
  note,
  warnings,
}: ScanResultsProps) {
  const [page, setPage] = useState(0);
  const live = summary === null && scanning ? progress : null;
  const discovered = summary?.discovered ?? live?.discovered ?? null;

  useEffect(() => {
    setPage(0);
  }, [images]);

  const pageCount = Math.max(1, Math.ceil(images.length / SCAN_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const start = currentPage * SCAN_PAGE_SIZE;
  const visible = images.slice(start, start + SCAN_PAGE_SIZE);
  const emptyMessage = scanning
    ? 'Scanning…'
    : summary
      ? 'No supported images were found.'
      : 'No images listed yet';

  return (
    <div className="inventory">
      <div className="cards">
        <SummaryCard label="Discovered" value={countText(summary?.discovered ?? live?.discovered)} />
        <SummaryCard label="Inspected" value={countText(summary?.inspected ?? live?.inspected)} />
        <SummaryCard label="Failed" value={countText(summary?.failed ?? live?.failed)} />
        <SummaryCard label="Unsupported" value={countText(summary?.unsupported ?? live?.unsupported)} />
        <SummaryCard label="Source size" value={summary ? formatBytes(summary.totalBytes) : live ? formatBytes(live.totalBytes) : '—'} />
      </div>
      <p className="count">
        <strong>{discovered === null ? '—' : discovered}</strong> images discovered
      </p>
      {note ? <p className="note">{note}</p> : null}
      {warnings.length > 0 ? (
        <ul className="warnings">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Filename</th>
              <th scope="col">Folder</th>
              <th scope="col">Format</th>
              <th scope="col" className="num">Width</th>
              <th scope="col" className="num">Height</th>
              <th scope="col" className="num">Output</th>
              <th scope="col" className="num">File size</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={8} className="empty-row">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              visible.map((image) => (
                <tr key={`${image.relativeDirectory}/${image.fileName}`}>
                  <td className="clip" title={image.fileName}>
                    {image.fileName}
                  </td>
                  <td className="clip" title={image.relativeDirectory || 'Input folder'}>
                    {image.relativeDirectory || '—'}
                  </td>
                  <td>{formatLabel(image.format, image.extension)}</td>
                  <td className="num">{image.width ?? '—'}</td>
                  <td className="num">{image.height ?? '—'}</td>
                  <td className="num" title={outputPreview(image, processingMode, crop, resize).title}>
                    {outputPreview(image, processingMode, crop, resize).label}
                  </td>
                  <td className="num">{formatBytes(image.fileSize)}</td>
                  <td>
                    <span className={image.status === 'inspected' ? 'badge ok' : 'badge bad'} title={image.error ?? undefined}>
                      {image.status === 'inspected' ? 'Inspected' : 'Failed'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {images.length > SCAN_PAGE_SIZE ? (
        <div className="pager">
          <button type="button" className="button" onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={currentPage === 0}>
            Previous
          </button>
          <span>
            {start + 1}–{Math.min(start + SCAN_PAGE_SIZE, images.length)} of {images.length}
          </span>
          <button
            type="button"
            className="button"
            onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
            disabled={currentPage >= pageCount - 1}
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}

function outputPreview(
  image: ScanImageRecord,
  processingMode: ProcessingMode,
  crop: CropSettings,
  resize: ResizeSettings,
): { label: string; title: string } {
  if (image.width === null || image.height === null) return { label: '—', title: '' };
  if (processingMode === 'resize') {
    const preview = previewOutputSize(image.width, image.height, resize);
    if (!preview) return { label: '—', title: '' };
    return { label: formatDimension(preview.width, preview.height), title: '' };
  }
  const preview = previewCrop(image.width, image.height, processingMode, resize, crop);
  if (!preview) return { label: '—', title: '' };
  if (preview.skipped) return { label: 'Skipped', title: preview.skipReason ?? '' };
  return { label: formatDimension(preview.outputWidth, preview.outputHeight), title: '' };
}

function countText(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : String(value);
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
