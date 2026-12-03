import { randomUUID } from 'node:crypto';
import type { JobCompletePayload, JobProgress, JobRequest } from '../../../shared/job';
import { ActivityLock } from '../activity-lock';
import { isSameOrInside } from '../paths';
import { ScanPathError } from '../scan-errors';
import { processImages, type ProcessImagesResult } from './process-images';
import { validateInputDirectory, validateOutputDirectory } from './validate-directories';

export type JobListenerEvent =
  | { type: 'progress'; progress: JobProgress }
  | { type: 'complete'; payload: JobCompletePayload }
  | { type: 'error'; error: string };

interface ActiveJob {
  id: string;
  status: 'running' | 'completed' | 'cancelled' | 'failed';
  controller: AbortController;
  progress: JobProgress;
  result: JobCompletePayload | null;
  error: string | null;
  listeners: Set<(event: JobListenerEvent) => void>;
}

const EMPTY_PROGRESS: JobProgress = { total: 0, succeeded: 0, failed: 0, currentFile: '' };

export class JobRegistry {
  private readonly jobs = new Map<string, ActiveJob>();

  constructor(private readonly activity: ActivityLock) {}

  get(id: string): ActiveJob | undefined {
    return this.jobs.get(id);
  }

  async start(request: JobRequest): Promise<string> {
    this.activity.claim('job');
    let started = false;
    try {
      const inputRoot = await validateInputDirectory(request.inputDir);
      const output = await validateOutputDirectory(request.outputDir);
      if (isSameOrInside(inputRoot, output.resolved) || isSameOrInside(output.resolved, inputRoot)) {
        throw new ScanPathError('The output folder must be outside the input folder.');
      }
      for (const [id, job] of this.jobs) {
        if (job.status !== 'running') this.jobs.delete(id);
      }
      const job: ActiveJob = {
        id: randomUUID(),
        status: 'running',
        controller: new AbortController(),
        progress: { ...EMPTY_PROGRESS },
        result: null,
        error: null,
        listeners: new Set(),
      };
      this.jobs.set(job.id, job);
      console.info('[START:JOB] created', { jobId: job.id });
      started = true;
      void this.execute(job, request);
      return job.id;
    } catch (error) {
      if (!started) this.activity.release('job');
      throw error;
    }
  }

  cancel(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (job.status === 'running') job.controller.abort();
    return true;
  }

  private async execute(job: ActiveJob, request: JobRequest): Promise<void> {
    try {
      const result = await processImages(request, {
        signal: job.controller.signal,
        onProgress: (progress) => {
          job.progress = progress;
          this.publish(job, { type: 'progress', progress });
        },
      });
      const payload = toPayload(result);
      job.status = result.status;
      job.result = payload;
      console.info('[START:JOB] finished', {
        jobId: job.id,
        status: result.status,
        succeeded: result.summary.succeeded,
        failed: result.summary.failed,
        outputFiles: result.summary.outputFiles,
      });
      this.publish(job, { type: 'complete', payload });
    } catch (error) {
      const message = error instanceof ScanPathError ? error.message : 'Processing failed.';
      job.status = 'failed';
      job.error = message;
      console.error('[START:ERROR]', { jobId: job.id, name: error instanceof Error ? error.name : 'Error' });
      this.publish(job, { type: 'error', error: message });
      if (!(error instanceof ScanPathError)) console.error(error);
    } finally {
      this.activity.release('job');
    }
  }

  private publish(job: ActiveJob, event: JobListenerEvent): void {
    for (const listener of job.listeners) listener(event);
  }
}

function toPayload(result: ProcessImagesResult): JobCompletePayload {
  return {
    status: result.status,
    summary: result.summary,
    failures: result.failures,
    note: result.note,
  };
}
