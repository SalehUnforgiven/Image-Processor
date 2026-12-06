import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { createDefaultJobDraft } from '../../../shared/defaults';
import type { JobCompletePayload, JobRequest } from '../../../shared/job';
import { ActivityLock } from '../activity-lock';
import { createApp } from '../app';
import { ScanBusyError } from '../scan-errors';
import { JobRegistry } from '../services/job-registry';
import { ScanRegistry } from '../services/scan-registry';

sharp.cache(false);

async function withServer(token: string, run: (base: string) => Promise<void>): Promise<void> {
  const server = createServer(createApp({ token }));
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a TCP port.');
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await closeServer(server);
  }
}

async function closeServer(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function postJson(url: string, token: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function jobBody(inputDir: string, outputDir: string, width = 8): JobRequest {
  const draft = createDefaultJobDraft();
  return {
    inputDir,
    outputDir,
    preserveFolderStructure: true,
    includeParentFolderName: false,
    processingMode: draft.processingMode,
    crop: draft.crop,
    resize: { ...draft.resize, mode: 'width', width, height: 1080, withoutEnlargement: false },
    formats: draft.formats,
  };
}

async function readScanFinished(base: string, token: string, scanId: string): Promise<void> {
  const response = await fetch(`${base}/api/scans/${encodeURIComponent(scanId)}/events`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.ok(text.includes('event: complete') || text.includes('event: error'));
}

async function readJobComplete(base: string, token: string, jobId: string): Promise<JobCompletePayload> {
  const response = await fetch(`${base}/api/jobs/${encodeURIComponent(jobId)}/events`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(response.status, 200);
  const text = await response.text();
  const block = text.split('\n\n').find((entry) => entry.includes('event: complete') || entry.includes('event: error'));
  assert.ok(block);
  const dataLine = block.split('\n').find((line) => line.startsWith('data:'));
  assert.ok(dataLine);
  const data: unknown = JSON.parse(dataLine.slice(5).trim());
  if (typeof data === 'object' && data !== null && 'status' in data) return data as JobCompletePayload;
  throw new Error('The job ended with an error event.');
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > 5000) throw new Error('Timed out waiting for the activity lock.');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test('rejects a scan during a job and a job during a scan', async () => {
  const token = 'lifecycle-token';
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-exclusion-'));
  const jobInput = path.join(root, 'job-input');
  const jobOutput = path.join(root, 'job-output');
  const scanInput = path.join(root, 'scan-input');
  try {
    await mkdir(jobInput, { recursive: true });
    await sharp({ create: { width: 2400, height: 1600, channels: 3, background: { r: 40, g: 20, b: 10 } } })
      .png()
      .toFile(path.join(jobInput, 'large.png'));
    await mkdir(scanInput, { recursive: true });
    await Promise.all(
      Array.from({ length: 80 }, (_, index) =>
        sharp({ create: { width: 8, height: 8, channels: 3, background: { r: index, g: 0, b: 0 } } })
          .jpeg()
          .toFile(path.join(scanInput, `frame-${index}.jpg`)),
      ),
    );

    await withServer(token, async (base) => {
      const created = await postJson(`${base}/api/jobs`, token, jobBody(jobInput, jobOutput, 1800));
      assert.equal(created.status, 202);
      const started = (await created.json()) as { jobId: string };
      const duringJob = await postJson(`${base}/api/scans`, token, { inputDir: scanInput, outputDir: null });
      assert.equal(duringJob.status, 409);
      assert.equal(((await duringJob.json()) as { error: string }).error, 'A processing job is already running.');
      const completion = readJobComplete(base, token, started.jobId);
      const cancelled = await postJson(`${base}/api/jobs/${started.jobId}/cancel`, token, {});
      assert.equal(cancelled.status, 200);
      const payload = await completion;
      assert.equal(payload.status, 'cancelled');
      assert.equal(payload.summary.failed, 0);

      const scan = await postJson(`${base}/api/scans`, token, { inputDir: scanInput, outputDir: null });
      assert.equal(scan.status, 202);
      const scanStarted = (await scan.json()) as { scanId: string };
      const duringScan = await postJson(`${base}/api/jobs`, token, jobBody(jobInput, jobOutput, 8));
      assert.equal(duringScan.status, 409);
      assert.equal(((await duringScan.json()) as { error: string }).error, 'A scan is already running.');
      const stopScan = await postJson(`${base}/api/scans/${scanStarted.scanId}/cancel`, token, {});
      assert.equal(stopScan.status, 200);
    });
  } finally {
    await removeTemp(root);
  }
});

test('releases the activity lock after completion, failure, and cancellation', async () => {
  const token = 'lifecycle-release-token';
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-release-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const other = path.join(root, 'other');
  try {
    await mkdir(input, { recursive: true });
    await mkdir(other, { recursive: true });
    await sharp({ create: { width: 8, height: 8, channels: 3, background: 'green' } }).jpeg().toFile(path.join(input, 'tiny.jpg'));
    await sharp({ create: { width: 4, height: 4, channels: 3, background: 'blue' } }).jpeg().toFile(path.join(other, 'other.jpg'));

    await withServer(token, async (base) => {
      const overlap = await postJson(`${base}/api/jobs`, token, jobBody(input, input));
      assert.equal(overlap.status, 400);
      const afterFailure = await postJson(`${base}/api/scans`, token, { inputDir: other, outputDir: null });
      assert.equal(afterFailure.status, 202);
      await readScanFinished(base, token, ((await afterFailure.json()) as { scanId: string }).scanId);

      const created = await postJson(`${base}/api/jobs`, token, jobBody(input, output, 4));
      assert.equal(created.status, 202);
      const started = (await created.json()) as { jobId: string };
      const finished = await readJobComplete(base, token, started.jobId);
      assert.equal(finished.status, 'completed');
      const afterComplete = await postJson(`${base}/api/scans`, token, { inputDir: other, outputDir: null });
      assert.equal(afterComplete.status, 202);
    });

    const lock = new ActivityLock();
    const jobs = new JobRegistry(lock);
    const scans = new ScanRegistry(lock);
    const draft = createDefaultJobDraft();
    const failing = jobBody(input, output);
    failing.formats = { ...draft.formats, jpeg: { ...draft.formats.jpeg, quality: 500 } };
    const failedId = await jobs.start(failing);
    await waitFor(() => jobs.get(failedId)?.status === 'failed');
    const scanId = await scans.start(other, null);
    assert.equal(typeof scanId, 'string');
    await assert.rejects(scans.start(other, null), (error: unknown) => error instanceof ScanBusyError);
    scans.cancel(scanId);
  } finally {
    await removeTemp(root);
  }
});

async function removeTemp(target: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      await rm(target, { recursive: true, force: true });
      return;
    } catch (error) {
      lastError = error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') throw error;
      await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
    }
  }
  throw lastError;
}
