import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { previewCrop } from '../../../shared/crop';
import type { JobFailure, JobProgress, JobRequest, JobSummary } from '../../../shared/job';
import type { ScanImageRecord } from '../../../shared/scan';
import type { OutputFormat, ResizeSettings } from '../../../shared/types';
import { jobSettingsAreValid } from '../../../shared/validate-job';
import { isSafeEntryName, isSameOrInside } from '../paths';
import { ScanPathError } from '../scan-errors';
import { scanImages } from './scan-images';
import { validateInputDirectory, validateOutputDirectory } from './validate-directories';

const FAILURE_LIMIT = 100;

export interface ProcessImagesResult {
  status: 'completed' | 'cancelled';
  summary: JobSummary;
  failures: JobFailure[];
  note: string | null;
}

export interface ProcessImagesOptions {
  signal?: AbortSignal;
  onProgress?: (progress: JobProgress) => void;
}

export async function processImages(request: JobRequest, options: ProcessImagesOptions = {}): Promise<ProcessImagesResult> {
  const startedAt = Date.now();
  if (!jobSettingsAreValid(request)) {
    throw new ScanPathError('The processing settings are not valid.');
  }
  const inputRoot = await validateInputDirectory(request.inputDir);
  const output = await validateOutputDirectory(request.outputDir);
  if (isSameOrInside(inputRoot, output.resolved) || isSameOrInside(output.resolved, inputRoot)) {
    throw new ScanPathError('The output folder must be outside the input folder.');
  }
  await fs.mkdir(output.resolved, { recursive: true });

  const discovered = await scanImages(inputRoot, output.resolved, { signal: options.signal });
  if (options.signal?.aborted) return finish('cancelled', [], 0, 0, 0, startedAt, 0);

  const images = discovered.images.filter((image) => image.status === 'inspected' && image.width !== null && image.height !== null);
  const failures: JobFailure[] = [];
  let succeeded = 0;
  let failed = 0;
  let outputFiles = 0;
  let loggedFirst = false;
  const formats = enabledFormats(request);

  const emit = (currentFile: string): void => {
    options.onProgress?.({ total: images.length, succeeded, failed, currentFile });
  };
  emit('');

  for (const image of images) {
    if (options.signal?.aborted) {
      return finish('cancelled', failures, succeeded, failed, outputFiles, startedAt, images.length);
    }
    const relativePath = displayPath(image);
    emit(relativePath);
    if (!loggedFirst) {
      console.info('[START:SHARP] processing first image', { file: relativePath, formats });
      loggedFirst = true;
    }
    try {
      const written = await writeImageFormats(inputRoot, output.resolved, image, request, options.signal);
      outputFiles += written;
      succeeded += 1;
    } catch (error) {
      if (isCancelled(error, options.signal)) {
        return finish('cancelled', failures, succeeded, failed, outputFiles, startedAt, images.length);
      }
      failed += 1;
      if (error instanceof ImageSkipped) {
        pushFailure(failures, relativePath, error.message);
        console.info('[START:SKIP]', { file: relativePath });
      } else {
        pushFailure(failures, relativePath);
        console.error('[START:ERROR]', {
          file: relativePath,
          name: error instanceof Error ? error.name : 'Error',
        });
      }
    }
    console.info('[START:PROGRESS]', { succeeded, failed, total: images.length });
    emit(relativePath);
  }

  if (options.signal?.aborted) {
    return finish('cancelled', failures, succeeded, failed, outputFiles, startedAt, images.length);
  }
  return finish('completed', failures, succeeded, failed, outputFiles, startedAt, images.length);
}

function finish(
  status: 'completed' | 'cancelled',
  failures: JobFailure[],
  succeeded: number,
  failed: number,
  outputFiles: number,
  startedAt: number,
  total: number,
): ProcessImagesResult {
  const summary: JobSummary = {
    total,
    succeeded,
    failed,
    outputFiles,
    durationMs: Date.now() - startedAt,
  };
  const note = status === 'cancelled' ? 'Processing was cancelled.' : failures.length > FAILURE_LIMIT ? 'Some failures were omitted from the list.' : null;
  return { status, summary, failures, note };
}

class ProcessingCancelled extends Error {
  constructor() {
    super('Processing was cancelled.');
    this.name = 'ProcessingCancelled';
  }
}

class ImageSkipped extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageSkipped';
  }
}

function ensureActive(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new ProcessingCancelled();
}

function isCancelled(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || error instanceof ProcessingCancelled;
}

async function writeImageFormats(
  inputRoot: string,
  outputRoot: string,
  image: ScanImageRecord,
  request: JobRequest,
  signal: AbortSignal | undefined,
): Promise<number> {
  ensureActive(signal);
  const source = sourcePath(inputRoot, image);
  const directory = outputDirectory(outputRoot, image, request);
  const base = outputFileBase(image.relativeDirectory, image.fileName, request.includeParentFolderName);
  // Sharp's encode call runs to completion. Cancellation is observed before the
  // next format or image, and any files from this image are removed.
  const sourceWidth = image.width;
  const sourceHeight = image.height;
  if (sourceWidth === null || sourceHeight === null) {
    throw new ScanPathError('The image dimensions could not be read.');
  }
  // rotate() applies EXIF orientation before extract, matching the oriented
  // dimensions stored by the scan and used by the preview.
  const prepared = applyProcessing(
    sharp(source, { failOn: 'none', sequentialRead: true, pages: 1, animated: false }).rotate(),
    sourceWidth,
    sourceHeight,
    request,
  );
  const created: string[] = [];
  try {
    for (const format of enabledFormats(request)) {
      ensureActive(signal);
      const buffer = await encode(prepared.clone(), format, request);
      ensureActive(signal);
      const target = await publishOutput(directory, base, extensionFor(format), buffer);
      created.push(target);
    }
    return created.length;
  } catch (error) {
    await removeCreated(created);
    throw error;
  }
}

async function removeOne(target: string): Promise<void> {
  await removeCreated([target]);
}

async function removeCreated(created: string[]): Promise<void> {
  for (const target of created) {
    let removed = false;
    let lastError: unknown;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        await fs.rm(target, { force: true });
        removed = true;
        break;
      } catch (error) {
        lastError = error;
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') break;
        await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
      }
    }
    if (!removed) {
      console.error('[START:ERROR]', { name: lastError instanceof Error ? lastError.name : 'CleanupError' });
    }
  }
}

function applyProcessing(
  image: sharp.Sharp,
  sourceWidth: number,
  sourceHeight: number,
  request: JobRequest,
): sharp.Sharp {
  if (request.processingMode === 'resize') return applyResize(image, request.resize);
  const preview = previewCrop(sourceWidth, sourceHeight, request.processingMode, request.resize, request.crop);
  if (preview === null) throw new ScanPathError('The crop settings are not valid.');
  if (preview.skipped) {
    throw new ImageSkipped(
      preview.skipReason ?? 'Skipped because upscaling is disabled and the target size cannot be reached.',
    );
  }
  const extracted = image.extract({
    left: preview.crop.left,
    top: preview.crop.top,
    width: preview.crop.width,
    height: preview.crop.height,
  });
  if (request.processingMode === 'crop') return extracted;
  return extracted.resize({
    width: preview.outputWidth,
    height: preview.outputHeight,
    fit: 'fill',
    withoutEnlargement: false,
  });
}

function applyResize(image: sharp.Sharp, resize: ResizeSettings): sharp.Sharp {
  if (resize.mode === 'width') {
    return image.resize({ width: resize.width, withoutEnlargement: resize.withoutEnlargement });
  }
  if (resize.mode === 'height') {
    return image.resize({ height: resize.height, withoutEnlargement: resize.withoutEnlargement });
  }
  return image.resize({
    width: resize.width,
    height: resize.height,
    fit: resize.fit === 'contain' ? 'inside' : resize.fit,
    withoutEnlargement: resize.withoutEnlargement,
  });
}

async function encode(image: sharp.Sharp, format: OutputFormat, request: JobRequest): Promise<Buffer> {
  if (format === 'jpeg') {
    const background = parseBackground(request.formats.jpeg.background);
    if (!background) throw new ScanPathError('The JPEG background color is not valid.');
    return image.flatten({ background }).jpeg({ quality: request.formats.jpeg.quality }).toBuffer();
  }
  if (format === 'webp') return image.webp({ quality: request.formats.webp.quality }).toBuffer();
  if (format === 'png') return image.png({ compressionLevel: request.formats.png.compressionLevel }).toBuffer();
  return image.avif({ quality: request.formats.avif.quality }).toBuffer();
}

function enabledFormats(request: JobRequest): OutputFormat[] {
  const formats: OutputFormat[] = [];
  if (request.formats.jpeg.enabled) formats.push('jpeg');
  if (request.formats.webp.enabled) formats.push('webp');
  if (request.formats.png.enabled) formats.push('png');
  if (request.formats.avif.enabled) formats.push('avif');
  return formats;
}

function extensionFor(format: OutputFormat): string {
  if (format === 'jpeg') return '.jpg';
  if (format === 'webp') return '.webp';
  if (format === 'png') return '.png';
  return '.avif';
}

function sourcePath(root: string, image: ScanImageRecord): string {
  const directory = safeRelativeParts(image.relativeDirectory);
  if (!isSafeEntryName(image.fileName)) throw new ScanPathError('An image name is not valid.');
  const absolute = path.resolve(root, ...directory, image.fileName);
  if (!isSameOrInside(root, absolute)) throw new ScanPathError('An image path is outside the input folder.');
  return absolute;
}

function outputDirectory(outputRoot: string, image: ScanImageRecord, request: JobRequest): string {
  const parts = request.preserveFolderStructure ? safeRelativeParts(image.relativeDirectory) : [];
  const directory = path.resolve(outputRoot, ...parts);
  if (!isSameOrInside(outputRoot, directory)) throw new ScanPathError('The output path is not valid.');
  return directory;
}

function outputFileBase(relativeDirectory: string, fileName: string, includeParentFolderName: boolean): string {
  const base = baseName(fileName);
  if (!includeParentFolderName) return base;
  const parent = safeRelativeParts(relativeDirectory).at(-1);
  if (parent === undefined) return base;
  const prefixed = `${parent}-${base}`;
  if (!isSafeEntryName(prefixed)) throw new ScanPathError('The image folder name cannot be used in the output filename.');
  return prefixed;
}

function safeRelativeParts(relativeDirectory: string): string[] {
  if (relativeDirectory.length === 0) return [];
  const parts = relativeDirectory.split('/');
  if (parts.some((part) => !isSafeEntryName(part))) throw new ScanPathError('An image folder is not valid.');
  return parts;
}

function baseName(fileName: string): string {
  const extension = path.extname(fileName);
  const base = extension.length > 0 ? fileName.slice(0, -extension.length) : fileName;
  return base.length > 0 ? base : fileName;
}

async function publishOutput(directory: string, base: string, extension: string, data: Buffer): Promise<string> {
  await fs.mkdir(directory, { recursive: true });
  for (let suffix = 1; suffix < 10000; suffix += 1) {
    const name = suffix === 1 ? `${base}${extension}` : `${base}-${suffix}${extension}`;
    if (!isSafeEntryName(name)) continue;
    const target = path.resolve(directory, name);
    if (!isSameOrInside(directory, target)) continue;
    const tempName = `.${name}.${randomUUID()}.partial`;
    if (!isSafeEntryName(tempName)) continue;
    const temp = path.resolve(directory, tempName);
    if (!isSameOrInside(directory, temp)) continue;
    const linked = await writeTempAndLink(temp, target, data);
    if (linked) return target;
  }
  throw new ScanPathError('An output filename could not be reserved.');
}

async function writeTempAndLink(temp: string, target: string, data: Buffer): Promise<boolean> {
  let handle: FileHandle | undefined;
  try {
    handle = await fs.open(temp, 'wx');
    await handle.writeFile(data);
    await handle.close();
    handle = undefined;
  } catch (error) {
    await handle?.close().catch(() => undefined);
    if (handle) await removeOne(temp);
    throw error;
  }
  try {
    await fs.link(temp, target);
  } catch (error) {
    await removeOne(temp);
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
  await removeOne(temp);
  return true;
}

function parseBackground(value: string): { r: number; g: number; b: number } | null {
  const match = /^#([0-9a-fA-F]{6})$/.exec(value);
  const hex = match?.[1];
  if (!hex) return null;
  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
  };
}

function displayPath(image: ScanImageRecord): string {
  return image.relativeDirectory.length > 0 ? `${image.relativeDirectory}/${image.fileName}` : image.fileName;
}

function pushFailure(failures: JobFailure[], relativePath: string, reason = 'The image could not be processed.'): void {
  if (failures.length >= FAILURE_LIMIT) return;
  failures.push({ relativePath, error: reason });
}
