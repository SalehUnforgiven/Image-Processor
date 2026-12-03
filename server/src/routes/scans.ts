import { Router } from 'express';
import type { Response } from 'express';
import type { ScanRequest } from '../../../shared/scan';
import { requireToken } from '../auth';
import { ScanBusyError, ScanPathError } from '../scan-errors';
import { ScanRegistry, type ScanListenerEvent } from '../services/scan-registry';

const SCAN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createScanRouter(token: string, registry: ScanRegistry): Router {
  const router = Router();
  router.use(requireToken(token));

  router.post('/', async (request, response) => {
    try {
      const body = readScanRequest(request.body);
      const scanId = await registry.start(body.inputDir, body.outputDir);
      response.status(202).json({ scanId });
    } catch (error) {
      if (error instanceof ScanPathError) {
        response.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof ScanBusyError) {
        response.status(409).json({ error: error.message });
        return;
      }
      console.error(error);
      response.status(500).json({ error: 'The scan could not be started.' });
    }
  });

  router.post('/:id/cancel', (request, response) => {
    const id = readScanId(request.params.id);
    if (!id) {
      response.status(400).json({ error: 'The scan id is not valid.' });
      return;
    }
    if (!registry.cancel(id)) {
      response.status(404).json({ error: 'Scan not found.' });
      return;
    }
    response.json({ ok: true });
  });

  router.get('/:id/events', (request, response) => {
    const id = readScanId(request.params.id);
    if (!id) {
      response.status(400).json({ error: 'The scan id is not valid.' });
      return;
    }
    const scan = registry.get(id);
    if (!scan) {
      response.status(404).json({ error: 'Scan not found.' });
      return;
    }

    response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    response.flushHeaders();

    const send = (event: ScanListenerEvent): void => {
      if (event.type === 'progress') writeEvent(response, 'progress', event.progress);
      if (event.type === 'complete') writeEvent(response, 'complete', event.payload);
      if (event.type === 'error') writeEvent(response, 'error', { error: event.error });
      if (event.type !== 'progress') response.end();
    };

    if (scan.status !== 'running') {
      if (scan.result) send({ type: 'complete', payload: scan.result });
      else send({ type: 'error', error: scan.error ?? 'The scan failed.' });
      return;
    }

    const listener = (event: ScanListenerEvent): void => {
      send(event);
      if (event.type !== 'progress') scan.listeners.delete(listener);
    };
    scan.listeners.add(listener);
    send({ type: 'progress', progress: scan.progress });
    request.on('close', () => {
      scan.listeners.delete(listener);
      if (scan.status === 'running') registry.cancel(id);
    });
  });

  return router;
}

function readScanRequest(body: unknown): ScanRequest {
  if (typeof body !== 'object' || body === null) {
    throw new ScanPathError('The scan request is not valid.');
  }
  const record = body as Record<string, unknown>;
  if (typeof record.inputDir !== 'string') throw new ScanPathError('Choose an input folder.');
  if (record.outputDir !== null && record.outputDir !== undefined && typeof record.outputDir !== 'string') {
    throw new ScanPathError('The output folder is not valid.');
  }
  const outputDir = typeof record.outputDir === 'string' && record.outputDir.trim().length > 0 ? record.outputDir : null;
  return { inputDir: record.inputDir, outputDir };
}

function readScanId(value: string | string[] | undefined): string | null {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !SCAN_ID.test(id)) return null;
  return id;
}

function writeEvent(response: Response, event: string, data: unknown): void {
  response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
