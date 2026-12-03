import { randomUUID } from 'node:crypto';
import type { ScanCompletePayload, ScanProgress } from '../../../shared/scan';
import { ActivityLock } from '../activity-lock';
import { ScanPathError } from '../scan-errors';
import { scanImages, type ScanImagesResult } from './scan-images';
import { validateInputDirectory, validateOutputDirectory } from './validate-directories';

export type ScanListenerEvent =
  | { type: 'progress'; progress: ScanProgress }
  | { type: 'complete'; payload: ScanCompletePayload }
  | { type: 'error'; error: string };

interface ActiveScan {
  id: string;
  status: 'running' | 'completed' | 'cancelled' | 'failed';
  controller: AbortController;
  progress: ScanProgress;
  result: ScanCompletePayload | null;
  error: string | null;
  listeners: Set<(event: ScanListenerEvent) => void>;
}

const EMPTY_PROGRESS: ScanProgress = {
  stage: 'walking',
  discovered: 0,
  inspected: 0,
  failed: 0,
  unsupported: 0,
  totalBytes: 0,
  currentDirectory: '',
};

export class ScanRegistry {
  private readonly scans = new Map<string, ActiveScan>();

  constructor(private readonly activity: ActivityLock) {}

  has(id: string): boolean {
    return this.scans.has(id);
  }

  get(id: string): ActiveScan | undefined {
    return this.scans.get(id);
  }

  async start(inputDir: string, outputDir: string | null): Promise<string> {
    this.activity.claim('scan');
    let started = false;
    try {
      await validateInputDirectory(inputDir);
      if (outputDir !== null) await validateOutputDirectory(outputDir);
      for (const [id, scan] of this.scans) {
        if (scan.status !== 'running') this.scans.delete(id);
      }
      const scan: ActiveScan = {
        id: randomUUID(),
        status: 'running',
        controller: new AbortController(),
        progress: { ...EMPTY_PROGRESS },
        result: null,
        error: null,
        listeners: new Set(),
      };
      this.scans.set(scan.id, scan);
      started = true;
      void this.execute(scan, inputDir, outputDir);
      return scan.id;
    } catch (error) {
      if (!started) this.activity.release('scan');
      throw error;
    }
  }

  cancel(id: string): boolean {
    const scan = this.scans.get(id);
    if (!scan) return false;
    if (scan.status === 'running') scan.controller.abort();
    return true;
  }

  private async execute(scan: ActiveScan, inputDir: string, outputDir: string | null): Promise<void> {
    try {
      const result = await scanImages(inputDir, outputDir, {
        signal: scan.controller.signal,
        onProgress: (progress) => {
          scan.progress = progress;
          this.publish(scan, { type: 'progress', progress });
        },
      });
      const payload = toPayload(result);
      scan.status = result.status;
      scan.result = payload;
      this.publish(scan, { type: 'complete', payload });
    } catch (error) {
      const message = error instanceof ScanPathError ? error.message : 'The scan failed.';
      scan.status = 'failed';
      scan.error = message;
      this.publish(scan, { type: 'error', error: message });
      if (!(error instanceof ScanPathError)) console.error(error);
    } finally {
      this.activity.release('scan');
    }
  }

  private publish(scan: ActiveScan, event: ScanListenerEvent): void {
    for (const listener of scan.listeners) listener(event);
  }
}

function toPayload(result: ScanImagesResult): ScanCompletePayload {
  return {
    status: result.status,
    summary: result.summary,
    images: result.images,
    note: result.note,
    warnings: result.warnings,
  };
}
