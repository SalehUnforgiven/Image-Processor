import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import type { ScanCompletePayload } from '../../../shared/scan';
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

async function readComplete(base: string, token: string, scanId: string): Promise<ScanCompletePayload> {
  const response = await fetch(`${base}/api/scans/${encodeURIComponent(scanId)}/events`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(response.status, 200);
  const text = await response.text();
  const block = text.split('\n\n').find((entry) => entry.includes('event: complete'));
  assert.ok(block);
  const dataLine = block.split('\n').find((line) => line.startsWith('data:'));
  assert.ok(dataLine);
  return JSON.parse(dataLine.slice(5).trim()) as ScanCompletePayload;
}

test('requires a token and reports scan results over SSE', async () => {
  const token = 'route-test-token';
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-route-'));
  try {
    await sharp({ create: { width: 2, height: 3, channels: 3, background: { r: 1, g: 2, b: 3 } } })
      .jpeg()
      .toFile(path.join(root, 'tiny.jpg'));

    await withServer(token, async (base) => {
      const health = await fetch(`${base}/api/health`);
      assert.equal(health.status, 200);

      const denied = await postJson(`${base}/api/scans`, null, { inputDir: root, outputDir: null });
      assert.equal(denied.status, 401);

      const invalid = await postJson(`${base}/api/scans`, token, { inputDir: 'not-absolute', outputDir: null });
      assert.equal(invalid.status, 400);

      const missing = await postJson(`${base}/api/folders/check`, token, { role: 'input', path: path.join(root, 'nope') });
      assert.equal(missing.status, 400);

      const checked = await postJson(`${base}/api/folders/check`, token, { role: 'input', path: root });
      assert.equal(checked.status, 200);
      assert.deepEqual(await checked.json(), { ok: true, exists: true });

      const created = await postJson(`${base}/api/scans`, token, { inputDir: root, outputDir: null });
      assert.equal(created.status, 202);
      const started = (await created.json()) as { scanId: string };
      const payload = await readComplete(base, token, started.scanId);
      assert.equal(payload.status, 'completed');
      assert.equal(payload.summary.inspected, 1);
      assert.equal(payload.images[0]?.width, 2);
      assert.equal(payload.images[0]?.height, 3);
      assert.equal(JSON.stringify(payload).toLowerCase().includes('image-processor-route-'), false);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects a second scan while one is running', async () => {
  const token = 'busy-test-token';
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-busy-'));
  try {
    await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } })
      .jpeg()
      .toFile(path.join(root, 'a.jpg'));
    await withServer(token, async (base) => {
      const [first, second] = await Promise.all([
        postJson(`${base}/api/scans`, token, { inputDir: root, outputDir: null }),
        postJson(`${base}/api/scans`, token, { inputDir: root, outputDir: null }),
      ]);
      const responses = [first, second];
      const accepted = responses.find((response) => response.status === 202);
      const busy = responses.find((response) => response.status === 409);
      assert.ok(accepted);
      assert.ok(busy);
      const body = (await busy.json()) as { error: string };
      assert.equal(body.error, 'A scan is already running.');
      const started = (await accepted.json()) as { scanId: string };
      await readComplete(base, token, started.scanId);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reports that the API token is not configured', async () => {
  await withServer('', async (base) => {
    const response = await postJson(`${base}/api/scans`, 'anything', { inputDir: 'C:\\', outputDir: null });
    assert.equal(response.status, 503);
    const body = (await response.json()) as { error: string };
    assert.equal(body.error, 'The API token is not configured.');
  });
});
