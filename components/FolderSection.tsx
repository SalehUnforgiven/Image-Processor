import { useEffect, useState, type DragEvent as ReactDragEvent } from 'react';
import { DropFolderError, entriesFromDataTransfer, folderPathFromDrop } from '../lib/dropped-folder';
import type { FolderPurpose } from '../shared/desktop';
import type { ScanImageRecord, ScanProgress, ScanSummary } from '../shared/scan';
import type { CropSettings, ProcessingMode, ResizeSettings } from '../shared/types';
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
  processingMode: ProcessingMode;
  crop: CropSettings;
  resize: ResizeSettings;
  note: string | null;
  warnings: string[];
  onBrowseInput: () => void;
  onBrowseOutput: () => void;
  onDropFolder: (purpose: FolderPurpose, folderPath: string) => void;
  onScan: () => void;
  onCancel: () => void;
}

function FolderField({
  label,
  path,
  idPrefix,
  disabled,
  busy,
  dropEnabled,
  error,
  onBrowse,
  onDropPath,
}: {
  label: string;
  path: string | null;
  idPrefix: string;
  disabled: boolean;
  busy: boolean;
  dropEnabled: boolean;
  error: string | null;
  onBrowse: () => void;
  onDropPath: (folderPath: string) => void;
}) {
  const labelId = `${idPrefix}-folder-label`;
  const errorId = `${idPrefix}-folder-error`;
  const [dragOver, setDragOver] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const shownError = dropError ?? error;

  useEffect(() => {
    if (dropEnabled) return;
    setDragOver(false);
  }, [dropEnabled]);

  useEffect(() => {
    setDropError(null);
  }, [path]);

  function allowDrop(event: ReactDragEvent<HTMLDivElement>): void {
    const transfer = event.dataTransfer;
    if (!dropEnabled || !isFileDrag(transfer)) return;
    event.preventDefault();
    event.stopPropagation();
    transfer.dropEffect = 'copy';
  }

  function enterDrop(event: ReactDragEvent<HTMLDivElement>): void {
    if (!dropEnabled || !isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    setDropError(null);
    setDragOver(true);
  }

  function leaveDrop(event: ReactDragEvent<HTMLDivElement>): void {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    setDragOver(false);
  }

  function acceptDrop(event: ReactDragEvent<HTMLDivElement>): void {
    event.preventDefault();
    event.stopPropagation();
    setDragOver(false);
    if (!dropEnabled) return;
    const transfer = event.dataTransfer;
    if (!transfer || !isFileDrag(transfer)) {
      setDropError('Drop a folder.');
      return;
    }
    try {
      const folderPath = folderPathFromDrop(entriesFromDataTransfer(transfer), Array.from(transfer.files), pathForDroppedFile);
      setDropError(null);
      onDropPath(folderPath);
    } catch (caught) {
      const message = caught instanceof DropFolderError ? caught.message : 'The dropped folder could not be read.';
      setDropError(message);
    }
  }

  const pathInvalid = error !== null || (dropError !== null && path === null);
  const pathClass = ['path', path ? '' : 'empty', pathInvalid ? 'invalid' : ''].filter((name) => name.length > 0).join(' ');

  return (
    <div
      className={dragOver ? 'field drop-active' : 'field'}
      data-drop-zone={idPrefix}
      onDragEnter={enterDrop}
      onDragOver={allowDrop}
      onDragLeave={leaveDrop}
      onDrop={acceptDrop}
    >
      <div className="field-label">
        <span id={labelId}>{label}</span>
        <button type="button" className="button" onClick={onBrowse} disabled={disabled} aria-busy={busy}>
          {path ? 'Change' : 'Browse'}
        </button>
      </div>
      <p
        className={pathClass}
        aria-labelledby={labelId}
        aria-describedby={shownError ? errorId : undefined}
        title={path ?? undefined}
      >
        {dragOver ? 'Release to use this folder' : (path ?? 'Drop a folder here')}
      </p>
      {shownError ? (
        <p className="error" id={errorId} role="alert">
          {shownError}
        </p>
      ) : null}
    </div>
  );
}

export function FolderSection(props: FolderSectionProps) {
  const dialogReady = props.desktopAvailable === true && !props.browsing && !props.scanning && !props.starting && !props.processing;
  const dropEnabled = !props.browsing && !props.scanning && !props.starting && !props.processing;
  const percent = scanPercent(props.progress);

  useEffect(() => {
    function blockFileNavigation(event: DragEvent): void {
      if (!isFileDrag(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    }

    document.addEventListener('dragover', blockFileNavigation);
    document.addEventListener('drop', blockFileNavigation);
    return () => {
      document.removeEventListener('dragover', blockFileNavigation);
      document.removeEventListener('drop', blockFileNavigation);
    };
  }, []);

  return (
    <Section
      step="01"
      title="Folders"
      description="Choose an input folder and scan it. Drop a folder onto either field, or use Browse. Original files are never modified, and the output folder is not created by the scan."
    >
      <div className="folder-grid">
        <FolderField
          label="Input folder"
          path={props.inputDir}
          idPrefix="input"
          disabled={!dialogReady}
          busy={props.browsing}
          dropEnabled={dropEnabled}
          error={props.inputError}
          onBrowse={props.onBrowseInput}
          onDropPath={(folderPath) => props.onDropFolder('input', folderPath)}
        />
        <FolderField
          label="Output folder"
          path={props.outputDir}
          idPrefix="output"
          disabled={!dialogReady}
          busy={props.browsing}
          dropEnabled={dropEnabled}
          error={props.outputError}
          onBrowse={props.onBrowseOutput}
          onDropPath={(folderPath) => props.onDropFolder('output', folderPath)}
        />
      </div>

      {props.desktopAvailable === false ? (
        <p className="hint">Choosing and dropping folders is available in the desktop window.</p>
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
        processingMode={props.processingMode}
        crop={props.crop}
        resize={props.resize}
        note={props.note}
        warnings={props.warnings}
      />
    </Section>
  );
}

function isFileDrag(transfer: DataTransfer | null): transfer is DataTransfer {
  if (!transfer) return false;
  return Array.from(transfer.types).includes('Files');
}

function pathForDroppedFile(file: File): string {
  const readPath = window.desktop?.pathForFile;
  if (typeof readPath !== 'function') {
    throw new DropFolderError('Dropping a folder is available in the desktop window.');
  }
  return readPath(file);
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
