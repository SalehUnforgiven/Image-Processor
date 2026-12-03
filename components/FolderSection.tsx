import { Section } from './Section';

interface FolderSectionProps {
  inputDir: string | null;
  outputDir: string | null;
  desktopAvailable: boolean | null;
  browsing: boolean;
  folderError: string | null;
  onBrowseInput: () => void;
  onBrowseOutput: () => void;
}

function FolderField({
  label,
  path,
  idPrefix,
  disabled,
  busy,
  onBrowse,
}: {
  label: string;
  path: string | null;
  idPrefix: string;
  disabled: boolean;
  busy: boolean;
  onBrowse: () => void;
}) {
  const labelId = `${idPrefix}-folder-label`;

  return (
    <div className="field">
      <div className="field-label">
        <span id={labelId}>{label}</span>
        <button type="button" className="button" onClick={onBrowse} disabled={disabled} aria-busy={busy}>
          Browse
        </button>
      </div>
      <p className={path ? 'path' : 'path empty'} aria-labelledby={labelId} title={path ?? undefined}>
        {path ?? 'No folder selected'}
      </p>
    </div>
  );
}

export function FolderSection({
  inputDir,
  outputDir,
  desktopAvailable,
  browsing,
  folderError,
  onBrowseInput,
  onBrowseOutput,
}: FolderSectionProps) {
  const dialogReady = desktopAvailable === true && !browsing;

  return (
    <Section
      step="01"
      title="Folders"
      description="Choose the images to read and a separate folder for the results. Original files are never modified."
    >
      <div className="folder-grid">
        <FolderField
          label="Input folder"
          path={inputDir}
          idPrefix="input"
          disabled={!dialogReady}
          busy={browsing}
          onBrowse={onBrowseInput}
        />
        <FolderField
          label="Output folder"
          path={outputDir}
          idPrefix="output"
          disabled={!dialogReady}
          busy={browsing}
          onBrowse={onBrowseOutput}
        />
      </div>

      {desktopAvailable === false ? (
        <p className="hint">Folder dialogs are available in the desktop window.</p>
      ) : null}
      {folderError ? (
        <p className="error" role="alert">
          {folderError}
        </p>
      ) : null}

      <div className="inventory">
        <p className="count">
          <strong>—</strong> images discovered
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Image</th>
                <th scope="col">Dimensions</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={2} className="empty-row">
                  No images listed yet
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </Section>
  );
}
