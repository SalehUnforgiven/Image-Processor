import { lstat } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { isSupportedImageExtension } from '../../../shared/image-formats';
import { isSafeEntryName, isSameOrInside } from '../paths';
import { ScanPathError } from '../scan-errors';
import { validateInputDirectory } from './validate-directories';

const PREVIEW_EDGE = 720;

export async function readPreviewJpeg(inputDir: string, relativeDirectory: string, fileName: string): Promise<Buffer> {
  const root = await validateInputDirectory(inputDir);
  const parts = relativeDirectory.length === 0 ? [] : relativeDirectory.split('/');
  if (parts.some((part) => !isSafeEntryName(part))) throw new ScanPathError('The image folder is not valid.');
  if (!isSafeEntryName(fileName)) throw new ScanPathError('The image name is not valid.');
  if (!isSupportedImageExtension(path.extname(fileName))) throw new ScanPathError('The image format is not supported.');
  const absolute = path.resolve(root, ...parts, fileName);
  if (!isSameOrInside(root, absolute)) throw new ScanPathError('The image path is outside the input folder.');
  const info = await lstat(absolute).catch(() => {
    throw new ScanPathError('The image could not be read.');
  });
  if (info.isSymbolicLink() || !info.isFile()) throw new ScanPathError('The image could not be read.');
  try {
    return await sharp(absolute, { failOn: 'none', sequentialRead: true, pages: 1, animated: false })
      .rotate()
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .resize({ width: PREVIEW_EDGE, height: PREVIEW_EDGE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch (error) {
    if (error instanceof ScanPathError) throw error;
    throw new ScanPathError('The preview could not be created.');
  }
}
