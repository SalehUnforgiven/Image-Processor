import { Router } from 'express';
import type { FolderCheckResponse } from '../../../shared/scan';
import { requireToken } from '../auth';
import { ScanPathError } from '../scan-errors';
import { validateInputDirectory, validateOutputDirectory } from '../services/validate-directories';

export function createFolderRouter(token: string): Router {
  const router = Router();
  router.use(requireToken(token));

  router.post('/check', async (request, response) => {
    try {
      const body = readFolderCheck(request.body);
      if (body.role === 'input') {
        await validateInputDirectory(body.path);
        const payload: FolderCheckResponse = { ok: true, exists: true };
        response.json(payload);
        return;
      }
      const output = await validateOutputDirectory(body.path);
      const payload: FolderCheckResponse = { ok: true, exists: output.exists };
      response.json(payload);
    } catch (error) {
      if (error instanceof ScanPathError) {
        response.status(400).json({ error: error.message });
        return;
      }
      console.error(error);
      response.status(500).json({ error: 'The folder could not be checked.' });
    }
  });

  return router;
}

function readFolderCheck(body: unknown): { role: 'input' | 'output'; path: string } {
  if (typeof body !== 'object' || body === null) {
    throw new ScanPathError('The folder check is not valid.');
  }
  const record = body as Record<string, unknown>;
  if (record.role !== 'input' && record.role !== 'output') {
    throw new ScanPathError('The folder type is not valid.');
  }
  if (typeof record.path !== 'string') throw new ScanPathError('Choose a folder.');
  return { role: record.role, path: record.path };
}
