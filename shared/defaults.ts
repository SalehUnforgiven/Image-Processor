import {
  DEFAULT_AVIF_QUALITY,
  DEFAULT_HEIGHT,
  DEFAULT_JPEG_BACKGROUND,
  DEFAULT_JPEG_QUALITY,
  DEFAULT_PNG_COMPRESSION,
  DEFAULT_WEBP_QUALITY,
  DEFAULT_WIDTH,
} from './constants';
import type { JobDraft } from './types';

export function createDefaultJobDraft(): JobDraft {
  return {
    inputDir: null,
    outputDir: null,
    preserveFolderStructure: true,
    includeParentFolderName: false,
    resize: {
      mode: 'width',
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
      fit: 'contain',
      withoutEnlargement: true,
    },
    formats: {
      jpeg: {
        enabled: true,
        quality: DEFAULT_JPEG_QUALITY,
        background: DEFAULT_JPEG_BACKGROUND,
      },
      webp: {
        enabled: false,
        quality: DEFAULT_WEBP_QUALITY,
      },
      png: {
        enabled: false,
        compressionLevel: DEFAULT_PNG_COMPRESSION,
      },
      avif: {
        enabled: false,
        quality: DEFAULT_AVIF_QUALITY,
      },
    },
  };
}
