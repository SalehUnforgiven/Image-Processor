export class DropFolderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DropFolderError';
  }
}

export interface DroppedEntry {
  kind: string;
  name: string | null;
  isDirectory: boolean | null;
  file: File | null;
}

// A folder dropped from the operating system arrives as one directory item.
// On some systems that item has no File of its own and only the files inside it do.
export function folderPathFromDrop(
  entries: readonly DroppedEntry[],
  containedFiles: readonly File[],
  pathForFile: (file: File) => string,
): string {
  const dropped = entries.filter((entry) => entry.kind === 'file');
  if (dropped.length === 0 && containedFiles.length === 0) throw new DropFolderError('Drop a folder.');
  if (dropped.length > 1) throw new DropFolderError('Drop a single folder.');

  const entry = dropped[0];
  if (entry?.isDirectory === false) throw new DropFolderError('Drop a folder, not a file.');
  if (entry?.file) return readPath(entry.file, pathForFile);

  if (entry?.isDirectory === true) {
    const nested = containedFiles.map((file) => readPath(file, pathForFile));
    const inferred = entry.name ? inferDroppedDirectory(entry.name, nested) : null;
    if (!inferred) throw new DropFolderError('The dropped folder could not be read.');
    return inferred;
  }

  if (containedFiles.length === 1) return readPath(containedFiles[0], pathForFile);
  if (containedFiles.length > 1) throw new DropFolderError('Drop a single folder.');
  throw new DropFolderError('Drop a folder.');
}

export function entriesFromDataTransfer(transfer: DataTransfer): DroppedEntry[] {
  const fallbackFiles = Array.from(transfer.files);
  const items = Array.from(transfer.items);
  if (items.length === 0) {
    return fallbackFiles.map((file) => ({
      kind: 'file',
      name: file.name,
      isDirectory: null,
      file,
    }));
  }

  return items.map((item) => {
    const systemEntry = item.webkitGetAsEntry();
    const fromItem = item.kind === 'file' ? item.getAsFile() : null;
    const file =
      fromItem ??
      (item.kind === 'file'
        ? fallbackFiles.find((candidate) => !systemEntry || candidate.name === systemEntry.name) ?? null
        : null);
    return {
      kind: item.kind,
      name: systemEntry?.name ?? file?.name ?? null,
      isDirectory: systemEntry ? systemEntry.isDirectory : null,
      file,
    };
  });
}

export function inferDroppedDirectory(directoryName: string, filePaths: readonly string[]): string | null {
  if (directoryName.length === 0 || filePaths.length === 0) return null;
  let shared: string[] | null = null;
  for (const filePath of filePaths) {
    const root = directoryRoot(filePath, directoryName);
    if (!root) return null;
    if (shared && !sameSegments(shared, root)) return null;
    shared = root;
  }
  if (!shared) return null;
  return joinSegments(shared, filePaths[0]);
}

function readPath(file: File, pathForFile: (file: File) => string): string {
  let folderPath = '';
  try {
    folderPath = pathForFile(file);
  } catch (error) {
    if (error instanceof DropFolderError) throw error;
    throw new DropFolderError('The dropped folder could not be read.');
  }
  if (typeof folderPath !== 'string' || folderPath.length === 0) {
    throw new DropFolderError('The dropped folder could not be read.');
  }
  return folderPath;
}

function directoryRoot(filePath: string, directoryName: string): string[] | null {
  const segments = splitSegments(filePath);
  if (segments.length === 0) return null;
  if (sameSegment(segments[segments.length - 1], directoryName)) return segments;
  const parents = segments.slice(0, -1);
  const index = parents.findIndex((segment) => sameSegment(segment, directoryName));
  if (index < 0) return null;
  return parents.slice(0, index + 1);
}

function splitSegments(filePath: string): string[] {
  return filePath.split(/[/\\]/).filter((segment) => segment.length > 0);
}

function sameSegment(left: string, right: string): boolean {
  return left === right || left.toLowerCase() === right.toLowerCase();
}

function sameSegments(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((segment, index) => segment === right[index]);
}

function joinSegments(segments: readonly string[], sample: string): string {
  if (sample.startsWith('\\\\')) return `\\\\${segments.join('\\')}`;
  if (sample.includes('\\') && segments.length > 0 && /^[A-Za-z]:$/.test(segments[0])) {
    return segments.length === 1 ? `${segments[0]}\\` : `${segments[0]}\\${segments.slice(1).join('\\')}`;
  }
  if (sample.startsWith('/')) return `/${segments.join('/')}`;
  return segments.join(sample.includes('\\') ? '\\' : '/');
}
