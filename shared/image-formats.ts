// BMP is intentionally absent. The installed Sharp build cannot decode it.
export const SUPPORTED_IMAGE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.tif',
  '.tiff',
  '.avif',
  '.gif',
] as const;

export function isSupportedImageExtension(extension: string): boolean {
  const normalized = extension.toLowerCase();
  return (SUPPORTED_IMAGE_EXTENSIONS as readonly string[]).includes(normalized);
}
