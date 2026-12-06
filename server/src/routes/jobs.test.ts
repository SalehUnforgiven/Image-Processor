import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { createDefaultJobDraft } from '../../../shared/defaults';
import type { JobCompletePayload, JobRequest } from '../../../shared/job';
import { createApp } from '../app';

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

async function postJson(url: string, token: string | null, body: unknown): Promise<Response> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
}

async function readComplete(base: string, token: string, jobId: string): Promise<JobCompletePayload> {
  const response = await fetch(`${base}/api/jobs/${encodeURIComponent(jobId)}/events`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(response.status, 200);
  const text = await response.text();
  const block = text.split('\n\n').find((entry) => entry.includes('event: complete'));
  assert.ok(block);
  const dataLine = block.split('\n').find((line) => line.startsWith('data:'));
  assert.ok(dataLine);
  return JSON.parse(dataLine.slice(5).trim()) as JobCompletePayload;
}

test('processes one image through the jobs API', async () => {
  const token = 'job-route-token';
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-job-route-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  try {
    await mkdir(input, { recursive: true });
    await sharp({ create: { width: 32, height: 16, channels: 3, background: { r: 1, g: 2, b: 3 } } })
      .jpeg()
      .toFile(path.join(input, 'tiny.jpg'));
    const draft = createDefaultJobDraft();
    draft.resize = { mode: 'width', width: 16, height: 1080, fit: 'contain', withoutEnlargement: false };
    const request: JobRequest = {
      inputDir: input,
      outputDir: output,
      preserveFolderStructure: false,
      includeParentFolderName: false,
      processingMode: draft.processingMode,
      crop: draft.crop,
      resize: draft.resize,
      formats: draft.formats,
    };

    await withServer(token, async (base) => {
      const denied = await postJson(`${base}/api/jobs`, null, request);
      assert.equal(denied.status, 401);

      const overlap = await postJson(`${base}/api/jobs`, token, { ...request, outputDir: input });
      assert.equal(overlap.status, 400);

      const created = await postJson(`${base}/api/jobs`, token, request);
      assert.equal(created.status, 202);
      const started = (await created.json()) as { jobId: string };
      const payload = await readComplete(base, token, started.jobId);
      assert.equal(payload.status, 'completed');
      assert.equal(payload.summary.succeeded, 1);
      assert.equal(payload.summary.outputFiles, 1);
      const outputFile = path.join(output, 'tiny.jpg');
      const metadata = await sharp(outputFile).metadata();
      assert.equal(metadata.format, 'jpeg');
      assert.equal(metadata.width, 16);
      assert.equal(metadata.height, 8);
      assert.ok((await stat(outputFile)).size > 0);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
