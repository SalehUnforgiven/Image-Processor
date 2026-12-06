import { Router } from 'express';
import type { Response } from 'express';
import { isAspectPreset, isCropAnchor, isPositiveRatio, isProcessingMode } from '../../../shared/crop';
import { createDefaultCropSettings } from '../../../shared/defaults';
import { DEFAULT_HEIGHT, DEFAULT_WIDTH } from '../../../shared/constants';
import type { JobRequest } from '../../../shared/job';
import type { CropSettings, FitMode, OutputSettings, ProcessingMode, ResizeMode, ResizeSettings } from '../../../shared/types';
import { jobSettingsAreValid } from '../../../shared/validate-job';
import { requireToken } from '../auth';
import { ScanBusyError, ScanPathError } from '../scan-errors';
import { JobRegistry, type JobListenerEvent } from '../services/job-registry';

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createJobRouter(token: string, registry: JobRegistry): Router {
  const router = Router();
  router.use(requireToken(token));

  router.post('/', async (request, response) => {
    try {
      console.info('[START:API] request received');
      const body = readJobRequest(request.body);
      if (!jobSettingsAreValid(body)) {
        throw new ScanPathError('The processing settings are not valid.');
      }
      const jobId = await registry.start(body);
      console.info('[START:BACKEND] job accepted', { jobId });
      response.status(202).json({ jobId });
    } catch (error) {
      if (error instanceof ScanPathError) {
        response.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof ScanBusyError) {
        response.status(409).json({ error: error.message });
        return;
      }
      console.error('[START:ERROR]', { name: error instanceof Error ? error.name : 'Error' });
      response.status(500).json({ error: 'Processing could not be started.' });
    }
  });

  router.post('/:id/cancel', (request, response) => {
    const id = readJobId(request.params.id);
    if (!id) {
      response.status(400).json({ error: 'The job id is not valid.' });
      return;
    }
    if (!registry.cancel(id)) {
      response.status(404).json({ error: 'Job not found.' });
      return;
    }
    response.json({ ok: true });
  });

  router.get('/:id/events', (request, response) => {
    const id = readJobId(request.params.id);
    if (!id) {
      response.status(400).json({ error: 'The job id is not valid.' });
      return;
    }
    const job = registry.get(id);
    if (!job) {
      response.status(404).json({ error: 'Job not found.' });
      return;
    }

    response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    response.flushHeaders();

    const send = (event: JobListenerEvent): void => {
      if (event.type === 'progress') writeEvent(response, 'progress', event.progress);
      if (event.type === 'complete') writeEvent(response, 'complete', event.payload);
      if (event.type === 'error') writeEvent(response, 'error', { error: event.error });
      if (event.type !== 'progress') response.end();
    };

    if (job.status !== 'running') {
      if (job.result) send({ type: 'complete', payload: job.result });
      else send({ type: 'error', error: job.error ?? 'Processing failed.' });
      return;
    }

    const listener = (event: JobListenerEvent): void => {
      send(event);
      if (event.type !== 'progress') job.listeners.delete(listener);
    };
    job.listeners.add(listener);
    send({ type: 'progress', progress: job.progress });
    request.on('close', () => {
      job.listeners.delete(listener);
    });
  });

  return router;
}

function readJobRequest(body: unknown): JobRequest {
  if (typeof body !== 'object' || body === null) throw new ScanPathError('The processing request is not valid.');
  const record = body as Record<string, unknown>;
  if (typeof record.inputDir !== 'string' || record.inputDir.trim().length === 0) {
    throw new ScanPathError('Choose an input folder.');
  }
  if (typeof record.outputDir !== 'string' || record.outputDir.trim().length === 0) {
    throw new ScanPathError('Choose an output folder.');
  }
  if (typeof record.preserveFolderStructure !== 'boolean' || typeof record.includeParentFolderName !== 'boolean') {
    throw new ScanPathError('The folder settings are not valid.');
  }
  const processingMode = readProcessingMode(record.processingMode);
  return {
    inputDir: record.inputDir,
    outputDir: record.outputDir,
    preserveFolderStructure: record.preserveFolderStructure,
    includeParentFolderName: record.includeParentFolderName,
    processingMode,
    crop: readCrop(record.crop, processingMode),
    resize: readResize(record.resize, processingMode),
    formats: readFormats(record.formats),
  };
}

function readProcessingMode(value: unknown): ProcessingMode {
  if (value === undefined) return 'resize';
  if (!isProcessingMode(value)) throw new ScanPathError('The processing mode is not valid.');
  return value;
}

function readCrop(value: unknown, processingMode: ProcessingMode): CropSettings {
  const fallback = createDefaultCropSettings();
  if (typeof value !== 'object' || value === null) {
    if (processingMode === 'resize') return fallback;
    throw new ScanPathError('The crop settings are not valid.');
  }
  const record = value as Record<string, unknown>;
  const anchor = isCropAnchor(record.anchor) ? record.anchor : null;
  const preset = isAspectPreset(record.preset) ? record.preset : null;
  const ratioWidth = isPositiveRatio(record.ratioWidth) ? record.ratioWidth : null;
  const ratioHeight = isPositiveRatio(record.ratioHeight) ? record.ratioHeight : null;
  if (processingMode === 'resize') {
    return {
      anchor: anchor ?? fallback.anchor,
      preset: preset ?? fallback.preset,
      ratioWidth: ratioWidth ?? fallback.ratioWidth,
      ratioHeight: ratioHeight ?? fallback.ratioHeight,
    };
  }
  if (anchor === null) throw new ScanPathError('The crop position is not valid.');
  if (processingMode === 'crop') {
    if (preset === null) throw new ScanPathError('The aspect ratio is not valid.');
    if (preset === 'custom' && (ratioWidth === null || ratioHeight === null)) {
      throw new ScanPathError('The custom aspect ratio is not valid.');
    }
  }
  return {
    anchor,
    preset: preset ?? fallback.preset,
    ratioWidth: ratioWidth ?? fallback.ratioWidth,
    ratioHeight: ratioHeight ?? fallback.ratioHeight,
  };
}

function readResizeMode(value: unknown): ResizeMode {
  if (value === 'fixed' || value === 'width' || value === 'height') return value;
  throw new ScanPathError('The resize mode is not valid.');
}

function readFitMode(value: unknown): FitMode {
  if (value === 'contain' || value === 'cover' || value === 'fill') return value;
  throw new ScanPathError('The fit mode is not valid.');
}

function readResize(value: unknown, processingMode: ProcessingMode): ResizeSettings {
  if (typeof value !== 'object' || value === null) throw new ScanPathError('The resize settings are not valid.');
  const record = value as Record<string, unknown>;
  const mode = readResizeMode(record.mode);
  const fit = readFitMode(record.fit);
  if (typeof record.withoutEnlargement !== 'boolean') {
    throw new ScanPathError('The resize settings are not valid.');
  }
  const width = typeof record.width === 'number' ? record.width : null;
  const height = typeof record.height === 'number' ? record.height : null;
  if (processingMode === 'crop') {
    return {
      mode,
      width: width ?? DEFAULT_WIDTH,
      height: height ?? DEFAULT_HEIGHT,
      fit,
      withoutEnlargement: record.withoutEnlargement,
    };
  }
  if (width === null || height === null) throw new ScanPathError('The resize settings are not valid.');
  return {
    mode,
    width,
    height,
    fit,
    withoutEnlargement: record.withoutEnlargement,
  };
}

function readFormats(value: unknown): OutputSettings {
  if (typeof value !== 'object' || value === null) throw new ScanPathError('The output formats are not valid.');
  const record = value as Record<string, unknown>;
  return {
    jpeg: readJpeg(record.jpeg),
    webp: readQuality(record.webp),
    png: readPng(record.png),
    avif: readQuality(record.avif),
  };
}

function readJpeg(value: unknown): OutputSettings['jpeg'] {
  const record = readRecord(value, 'The JPEG settings are not valid.');
  if (typeof record.enabled !== 'boolean' || typeof record.quality !== 'number' || typeof record.background !== 'string') {
    throw new ScanPathError('The JPEG settings are not valid.');
  }
  return { enabled: record.enabled, quality: record.quality, background: record.background };
}

function readQuality(value: unknown): OutputSettings['webp'] {
  const record = readRecord(value, 'The output format settings are not valid.');
  if (typeof record.enabled !== 'boolean' || typeof record.quality !== 'number') {
    throw new ScanPathError('The output format settings are not valid.');
  }
  return { enabled: record.enabled, quality: record.quality };
}

function readPng(value: unknown): OutputSettings['png'] {
  const record = readRecord(value, 'The PNG settings are not valid.');
  if (typeof record.enabled !== 'boolean' || typeof record.compressionLevel !== 'number') {
    throw new ScanPathError('The PNG settings are not valid.');
  }
  return { enabled: record.enabled, compressionLevel: record.compressionLevel };
}

function readRecord(value: unknown, message: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new ScanPathError(message);
  return value as Record<string, unknown>;
}

function readJobId(value: string | string[] | undefined): string | null {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !JOB_ID.test(id)) return null;
  return id;
}

function writeEvent(response: Response, event: string, data: unknown): void {
  response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
