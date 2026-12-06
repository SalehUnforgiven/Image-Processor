export const APP_NAME = 'image-processor';
export const APP_VERSION = '0.1.0';

export const API_HOST = '127.0.0.1';
export const API_PORT = 3847;
export const WEB_HOST = '127.0.0.1';
// package.json dev/start scripts must keep this port. 3000 is left free for other local apps.
export const WEB_PORT = 3010;

export const API_BASE_URL = `http://${API_HOST}:${API_PORT}`;
export const WEB_BASE_URL = `http://${WEB_HOST}:${WEB_PORT}`;

export const DIMENSION_MIN = 1;
export const DIMENSION_MAX = 16000;
export const RATIO_MAX = 100000;

export const QUALITY_MIN = 1;
export const QUALITY_MAX = 100;
export const PNG_COMPRESSION_MIN = 0;
export const PNG_COMPRESSION_MAX = 9;

export const DEFAULT_WIDTH = 1920;
export const DEFAULT_HEIGHT = 1080;
export const DEFAULT_JPEG_QUALITY = 85;
export const DEFAULT_WEBP_QUALITY = 80;
export const DEFAULT_AVIF_QUALITY = 65;
export const DEFAULT_PNG_COMPRESSION = 6;
export const DEFAULT_JPEG_BACKGROUND = '#ffffff';

export const SCAN_PAGE_SIZE = 50;
