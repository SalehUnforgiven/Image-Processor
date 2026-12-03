import { lstat, readdir } from 'node:fs/promises';
import type { Dirent, Stats } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { isSupportedImageExtension } from '../../../shared/image-formats';
import type { ScanImageRecord, ScanProgress, ScanSummary } from '../../../shared/scan';
import { isSafeEntryName, isSameOrInside, relativeDisplay } from '../paths';
import { validateInputDirectory, validateOutputDirectory } from './validate-directories';

const METADATA_CONCURRENCY = 4;
const MAX_DIRECTORY_DEPTH = 64;
const MAX_WARNINGS = 20;
const PROGRESS_INTERVAL_MS = 200;

interface DiscoveredFile {
  absolutePath: string;
  fileName: string;
  extension: string;
  relativeDirectory: string;
  fileSize: number;
}

export interface ScanImagesResult {
  status: 'completed' | 'cancelled';
  summary: ScanSummary;
  images: ScanImageRecord[];
  note: string | null;
  warnings: string[];
}

export interface ScanImagesOptions {
  signal?: AbortSignal;
  onProgress?: (progress: ScanProgress) => void;
}

export function effectiveDimensions(metadata: {
  width?: number;
  height?: number;
  orientation?: number;
  autoOrient?: { width?: number; height?: number };
}): {
  width: number | null;
  height: number | null;
} {
  const orientedWidth = metadata.autoOrient?.width;
  const orientedHeight = metadata.autoOrient?.height;
  if (isPositive(orientedWidth) && isPositive(orientedHeight)) {
    return { width: orientedWidth, height: orientedHeight };
  }
  if (!isPositive(metadata.width) || !isPositive(metadata.height)) {
    return { width: null, height: null };
  }
  const swaps =
    metadata.orientation === 5 ||
    metadata.orientation === 6 ||
    metadata.orientation === 7 ||
    metadata.orientation === 8;
  return swaps
    ? { width: metadata.height, height: metadata.width }
    : { width: metadata.width, height: metadata.height };
}

export async function scanImages(
  inputDir: string,
  outputDir: string | null,
  options: ScanImagesOptions = {},
): Promise<ScanImagesResult> {
  const startedAt = Date.now();
  const inputRoot = await validateInputDirectory(inputDir);
  const output = outputDir === null ? null : await validateOutputDirectory(outputDir);
  const outputRoot = output?.resolved ?? null;
  const signal = options.signal;

  const files: DiscoveredFile[] = [];
  const images: ScanImageRecord[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  let discovered = 0;
  let inspected = 0;
  let failed = 0;
  let unsupported = 0;
  let skippedLinks = 0;
  let unreadableDirectories = 0;
  let totalBytes = 0;
  let outputExcluded = false;
  let currentDirectory = '';
  let stage: ScanProgress['stage'] = 'walking';
  let lastProgressAt = 0;

  const progress = (): ScanProgress => ({
    stage,
    discovered,
    inspected,
    failed,
    unsupported,
    totalBytes,
    currentDirectory,
  });

  const emit = (force = false): void => {
    const now = Date.now();
    if (!force && now - lastProgressAt < PROGRESS_INTERVAL_MS) return;
    lastProgressAt = now;
    options.onProgress?.(progress());
  };

  const pushWarning = (message: string): void => {
    if (warnings.length < MAX_WARNINGS) warnings.push(message);
  };

  const cancelled = (): boolean => signal?.aborted === true;

  const stack = [inputRoot];
  while (stack.length > 0) {
    if (cancelled()) return finish('cancelled');
    const dir = stack.pop();
    if (!dir || !isSameOrInside(inputRoot, dir)) continue;
    if (outputRoot && isSameOrInside(inputRoot, outputRoot) && isSameOrInside(outputRoot, dir)) {
      outputExcluded = true;
      continue;
    }

    const depth = relativeDisplay(inputRoot, dir).split('/').filter((part) => part.length > 0).length;
    currentDirectory = relativeDisplay(inputRoot, dir);
    if (depth > MAX_DIRECTORY_DEPTH) {
      pushWarning(`Skipped ${currentDirectory || 'a folder'} because it is nested too deeply.`);
      continue;
    }

    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      unreadableDirectories += 1;
      pushWarning(`Could not read ${currentDirectory || 'the input folder'}.`);
      continue;
    }

    for (const entry of entries) {
      if (cancelled()) return finish('cancelled');
      if (!isSafeEntryName(entry.name)) continue;
      const full = path.resolve(dir, entry.name);
      if (!isSameOrInside(inputRoot, full)) continue;
      if (entry.isSymbolicLink()) {
        skippedLinks += 1;
        continue;
      }
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!entry.isFile()) continue;

      const extension = path.extname(entry.name).toLowerCase();
      let info: Stats;
      try {
        info = await lstat(full);
      } catch {
        if (isSupportedImageExtension(extension)) {
          discovered += 1;
          failed += 1;
          images.push(failedRecord(entry.name, extension, relativeDisplay(inputRoot, dir), 0, 'The file could not be read.'));
        } else {
          unsupported += 1;
        }
        emit();
        continue;
      }
      if (info.isSymbolicLink()) {
        skippedLinks += 1;
        continue;
      }
      if (!info.isFile()) continue;
      if (!remember(seen, full, info)) continue;
      if (!isSupportedImageExtension(extension)) {
        unsupported += 1;
        emit();
        continue;
      }
      discovered += 1;
      totalBytes += Number(info.size);
      files.push({
        absolutePath: full,
        fileName: entry.name,
        extension,
        relativeDirectory: relativeDisplay(inputRoot, dir),
        fileSize: Number(info.size),
      });
      emit();
    }
  }

  stage = 'reading';
  emit(true);

  await mapPool(files, METADATA_CONCURRENCY, signal, async (file) => {
    currentDirectory = file.relativeDirectory;
    const record = await inspectImage(file);
    if (record.status === 'inspected') inspected += 1;
    else failed += 1;
    images.push(record);
    emit();
  });

  if (cancelled()) return finish('cancelled');
  return finish('completed');

  function finish(status: 'completed' | 'cancelled'): ScanImagesResult {
    images.sort((left, right) => {
      const folder = left.relativeDirectory.localeCompare(right.relativeDirectory);
      if (folder !== 0) return folder;
      return left.fileName.localeCompare(right.fileName);
    });
    const inspected = images.filter((image) => image.status === 'inspected').length;
    const failed = images.filter((image) => image.status === 'failed').length;
    const summary: ScanSummary = {
      discovered: images.length,
      inspected,
      failed,
      unsupported,
      totalBytes: images.reduce((sum, image) => sum + image.fileSize, 0),
      skippedLinks,
      unreadableDirectories,
      outputExcluded,
      durationMs: Date.now() - startedAt,
    };
    const result: ScanImagesResult = {
      status,
      summary,
      images,
      note: buildNote(status, outputExcluded, outputRoot !== null && isSameOrInside(inputRoot, outputRoot) && isSameOrInside(outputRoot, inputRoot), summary),
      warnings,
    };
    options.onProgress?.({
      stage: 'reading',
      discovered: summary.discovered,
      inspected: summary.inspected,
      failed: summary.failed,
      unsupported: summary.unsupported,
      totalBytes: summary.totalBytes,
      currentDirectory,
    });
    return result;
  }
}

async function inspectImage(file: DiscoveredFile): Promise<ScanImageRecord> {
  try {
    const metadata = await sharp(file.absolutePath, {
      failOn: 'none',
      sequentialRead: true,
      pages: 1,
      animated: false,
    }).metadata();
    const dimensions = effectiveDimensions(metadata);
    if (dimensions.width === null || dimensions.height === null) {
      return failedRecord(file.fileName, file.extension, file.relativeDirectory, file.fileSize, 'Image dimensions could not be read.');
    }
    return {
      fileName: file.fileName,
      extension: file.extension,
      relativeDirectory: file.relativeDirectory,
      width: dimensions.width,
      height: dimensions.height,
      format: metadata.format ?? null,
      fileSize: file.fileSize,
      hasTransparency: typeof metadata.hasAlpha === 'boolean' ? metadata.hasAlpha : null,
      metadataRead: true,
      status: 'inspected',
      error: null,
    };
  } catch {
    return failedRecord(
      file.fileName,
      file.extension,
      file.relativeDirectory,
      file.fileSize,
      'The image metadata could not be read.',
    );
  }
}

function failedRecord(
  fileName: string,
  extension: string,
  relativeDirectory: string,
  fileSize: number,
  error: string,
): ScanImageRecord {
  return {
    fileName,
    extension,
    relativeDirectory,
    width: null,
    height: null,
    format: null,
    fileSize,
    hasTransparency: null,
    metadataRead: false,
    status: 'failed',
    error,
  };
}

function remember(seen: Set<string>, filePath: string, info: Stats): boolean {
  const pathKey = `path:${process.platform === 'win32' ? filePath.toLowerCase() : filePath}`;
  if (seen.has(pathKey)) return false;
  const inodeKey = info.ino > 0 ? `ino:${info.dev}:${info.ino}` : '';
  if (inodeKey.length > 0 && seen.has(inodeKey)) return false;
  seen.add(pathKey);
  if (inodeKey.length > 0) seen.add(inodeKey);
  return true;
}

function buildNote(
  status: 'completed' | 'cancelled',
  outputExcluded: boolean,
  outputIsInput: boolean,
  summary: ScanSummary,
): string | null {
  const parts: string[] = [];
  if (status === 'cancelled') parts.push('The scan was cancelled.');
  if (outputIsInput) {
    parts.push('The output folder is the same as the input folder, so it was excluded from the scan.');
  } else if (outputExcluded) {
    parts.push('The output folder is inside the input folder, so it was excluded from the scan.');
  }
  if (summary.unreadableDirectories > 0) {
    parts.push(
      summary.unreadableDirectories === 1
        ? '1 folder could not be read.'
        : `${summary.unreadableDirectories} folders could not be read.`,
    );
  }
  if (summary.skippedLinks > 0) parts.push('Symbolic links were skipped.');
  return parts.length > 0 ? parts.join(' ') : null;
}

function isPositive(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

async function mapPool<T>(
  items: readonly T[],
  limit: number,
  signal: AbortSignal | undefined,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (signal?.aborted !== true) {
      const current = next;
      next += 1;
      if (current >= items.length) return;
      const item = items[current];
      if (item === undefined) return;
      await worker(item);
    }
  });
  await Promise.all(runners);
}
