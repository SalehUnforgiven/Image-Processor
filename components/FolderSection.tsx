import type { ScanImageRecord, ScanProgress, ScanSummary } from '../shared/scan';
import type { ResizeSettings } from '../shared/types';
import { ScanResults } from './ScanResults';
import { Section } from './Section';

interface FolderSectionProps {
  inputDir: string | null;
  outputDir: string | null;
  desktopAvailable: boolean | null;
  browsing: boolean;
  scanning: boolean;
  starting: boolean;
  processing: boolean;
  cancelling: boolean;
  scanDisabled: boolean;
  dialogError: string | null;
  inputError: string | null;
  outputError: string | null;
  outputExists: boolean | null;
  scanError: string | null;
  progress: ScanProgress | null;
  summary: ScanSummary | null;
  images: ScanImageRecord[];
  resize: ResizeSettings;
  note: string | null;
  warnings: string[];
  onBrowseInput: () => void;
  onBrowseOutput: () => void;
  onScan: () => void;
  onCancel: () => void;
}

function FolderField({
  label,
  path,
  idPrefix,
  disabled,
  busy,
  error,
  onBrowse,
}: {
  label: string;
  path: string | null;
  idPrefix: string;
  disabled: boolean;
  busy: boolean;
  error: string | null;
  onBrowse: () => void;
}) {
  const labelId = `${idPrefix}-folder-label`;

  return (
    <div className="field">
      <div className="field-label">
        <span id={labelId}>{label}</span>
        <button type="button" className="button" onClick={onBrowse} disabled={disabled} aria-busy={busy}>
          {path ? 'Change' : 'Browse'}
        </button>
      </div>
      <p
        className={path ? (error ? 'path invalid' : 'path') : 'path empty'}
        aria-labelledby={labelId}
        title={path ?? undefined}
      >
        {path ?? 'No folder selected'}
      </p>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function FolderSection(props: FolderSectionProps) {
  const dialogReady = props.desktopAvailable === true && !props.browsing && !props.scanning && !props.starting && !props.processing;
  const percent = scanPercent(props.progress);

  return (
    <Section
      step="01"
      title="Folders"
      description="Choose an input folder and scan it. Original files are never modified, and the output folder is not created by the scan."
    >
      <div className="folder-grid">
        <FolderField
          label="Input folder"
          path={props.inputDir}
          idPrefix="input"
          disabled={!dialogReady}
          busy={props.browsing}
          error={props.inputError}
          onBrowse={props.onBrowseInput}
        />
        <FolderField
          label="Output folder"
          path={props.outputDir}
          idPrefix="output"
          disabled={!dialogReady}
          busy={props.browsing}
          error={props.outputError}
          onBrowse={props.onBrowseOutput}
        />
      </div>

      {props.desktopAvailable === false ? (
        <p className="hint">Folder dialogs are available in the desktop window.</p>
      ) : null}
      {props.outputExists === false && !props.outputError ? (
        <p className="hint">The output folder does not exist yet. Scanning will not create it.</p>
      ) : null}
      {props.dialogError ? (
        <p className="error" role="alert">
          {props.dialogError}
        </p>
      ) : null}

      <div className="actions">
        <button type="button" className="button primary" onClick={props.onScan} disabled={props.scanDisabled}>
          {props.scanning || props.starting ? 'Scanning…' : 'Scan Images'}
        </button>
        {props.scanning ? (
          <button type="button" className="button" onClick={props.onCancel} disabled={props.cancelling}>
            {props.cancelling ? 'Cancelling…' : 'Cancel'}
          </button>
        ) : null}
      </div>
      {props.scanError ? (
        <p className="error" role="alert">
          {props.scanError}
        </p>
      ) : null}

      {props.scanning && props.progress ? (
        <div className="progress-block">
          <div className="progress-head">
            <span>{props.progress.stage === 'walking' ? 'Searching folders' : 'Reading metadata'}</span>
            <span>{percent === null ? '…' : `${percent}%`}</span>
          </div>
          {percent === null ? (
            <progress aria-label="Scan progress" />
          ) : (
            <progress max={100} value={percent} aria-label="Scan progress" />
          )}
          <p className="hint" role="status">
            {describeProgress(props.progress)}
          </p>
        </div>
      ) : null}

      <ScanResults
        scanning={props.scanning}
        progress={props.progress}
        summary={props.summary}
        images={props.images}
        resize={props.resize}
        note={props.note}
        warnings={props.warnings}
      />
    </Section>
  );
}

function scanPercent(progress: ScanProgress | null): number | null {
  if (!progress || progress.stage === 'walking') return null;
  if (progress.discovered === 0) return 100;
  return Math.round(((progress.inspected + progress.failed) / progress.discovered) * 100);
}

function describeProgress(progress: ScanProgress): string {
  const where = progress.currentDirectory.length > 0 ? progress.currentDirectory : 'the input folder';
  if (progress.stage === 'walking') return `Searching ${where}. ${progress.discovered} images found.`;
  return `Reading metadata for ${progress.inspected + progress.failed} of ${progress.discovered} images.`;
}
