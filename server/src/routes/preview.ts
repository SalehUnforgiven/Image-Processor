import { Router } from 'express';
import { requireToken } from '../auth';
import { ScanPathError } from '../scan-errors';
import { readPreviewJpeg } from '../services/preview-image';

export function createPreviewRouter(token: string): Router {
  const router = Router();
  router.use(requireToken(token));

  router.post('/', async (request, response) => {
    try {
      const body = readPreviewRequest(request.body);
      const image = await readPreviewJpeg(body.inputDir, body.relativeDirectory, body.fileName);
      response.setHeader('Content-Type', 'image/jpeg');
      response.setHeader('Cache-Control', 'no-store');
      response.send(image);
    } catch (error) {
      if (error instanceof ScanPathError) {
        response.status(400).json({ error: error.message });
        return;
      }
      console.error('[preview]', { name: error instanceof Error ? error.name : 'Error' });
      response.status(500).json({ error: 'The preview could not be created.' });
    }
  });

  return router;
}

function readPreviewRequest(body: unknown): { inputDir: string; relativeDirectory: string; fileName: string } {
  if (typeof body !== 'object' || body === null) throw new ScanPathError('The preview request is not valid.');
  const record = body as Record<string, unknown>;
  if (typeof record.inputDir !== 'string' || record.inputDir.trim().length === 0) {
    throw new ScanPathError('Choose an input folder.');
  }
  if (typeof record.relativeDirectory !== 'string') throw new ScanPathError('The image folder is not valid.');
  if (typeof record.fileName !== 'string' || record.fileName.trim().length === 0) {
    throw new ScanPathError('The image name is not valid.');
  }
  return {
    inputDir: record.inputDir,
    relativeDirectory: record.relativeDirectory,
    fileName: record.fileName,
  };
}
