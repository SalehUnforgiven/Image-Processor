import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { createDefaultJobDraft } from '../../../shared/defaults';
import type { JobRequest } from '../../../shared/job';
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
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function post(url: string, token: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('rejects an unknown processing mode and an invalid custom ratio', async () => {
  const token = 'crop-api-token';
  const draft = createDefaultJobDraft();
  const resizeJob: JobRequest = {
    inputDir: 'C:\\photos\\input',
    outputDir: 'C:\\photos\\output',
    preserveFolderStructure: true,
    includeParentFolderName: false,
    processingMode: 'resize',
    crop: draft.crop,
    resize: draft.resize,
    formats: draft.formats,
  };
  await withServer(token, async (base) => {
    const unknown = await post(`${base}/api/jobs`, token, { ...resizeJob, processingMode: 'magic' });
    assert.equal(unknown.status, 400);
    const invalidRatio = await post(`${base}/api/jobs`, token, {
      ...resizeJob,
      processingMode: 'crop',
      crop: { preset: 'custom', ratioWidth: 0, ratioHeight: 1, anchor: 'center' },
    });
    assert.equal(invalidRatio.status, 400);
    const badAnchor = await post(`${base}/api/jobs`, token, {
      ...resizeJob,
      processingMode: 'crop-resize',
      crop: { preset: '1:1', ratioWidth: 1, ratioHeight: 1, anchor: 'middle' },
    });
    assert.equal(badAnchor.status, 400);
  });
});

test('accepts a resize job that omits the newer crop fields', async () => {
  const token = 'crop-api-legacy-token';
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-crop-api-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  try {
    await mkdir(input, { recursive: true });
    await sharp({ create: { width: 20, height: 10, channels: 3, background: { r: 1, g: 2, b: 3 } } })
      .png()
      .toFile(path.join(input, 'photo.png'));
    const draft = createDefaultJobDraft();
    const legacy = {
      inputDir: input,
      outputDir: output,
      preserveFolderStructure: false,
      includeParentFolderName: false,
      resize: { ...draft.resize, mode: 'width', width: 10, height: 10, withoutEnlargement: false },
      formats: draft.formats,
    };
    await withServer(token, async (base) => {
      const created = await post(`${base}/api/jobs`, token, legacy);
      assert.equal(created.status, 202);
      const started = (await created.json()) as { jobId: string };
      const events = await fetch(`${base}/api/jobs/${encodeURIComponent(started.jobId)}/events`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const text = await events.text();
      assert.match(text, /"status":"completed"/);
      const metadata = await sharp(path.join(output, 'photo.jpg')).metadata();
      assert.equal(metadata.width, 10);
      assert.equal(metadata.height, 5);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
