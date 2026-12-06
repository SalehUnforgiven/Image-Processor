import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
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

test('returns an oriented preview and rejects paths outside the input folder', async () => {
  const token = 'preview-token';
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-preview-'));
  const input = path.join(root, 'input');
  const outside = path.join(root, 'secret.png');
  try {
    await mkdir(path.join(input, 'nested'), { recursive: true });
    await sharp({ create: { width: 8, height: 4, channels: 3, background: { r: 20, g: 40, b: 60 } } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toFile(path.join(input, 'nested', 'turned.jpg'));
    await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 1, g: 1, b: 1 } } })
      .png()
      .toFile(outside);
    await withServer(token, async (base) => {
      const denied = await fetch(`${base}/api/previews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputDir: input, relativeDirectory: 'nested', fileName: 'turned.jpg' }),
      });
      assert.equal(denied.status, 401);

      const preview = await fetch(`${base}/api/previews`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputDir: input, relativeDirectory: 'nested', fileName: 'turned.jpg' }),
      });
      assert.equal(preview.status, 200);
      assert.match(preview.headers.get('content-type') ?? '', /image\/jpeg/);
      const metadata = await sharp(Buffer.from(await preview.arrayBuffer())).metadata();
      assert.equal(metadata.format, 'jpeg');
      assert.equal(metadata.width, 4);
      assert.equal(metadata.height, 8);

      const escaped = await fetch(`${base}/api/previews`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputDir: input, relativeDirectory: '..', fileName: 'secret.png' }),
      });
      assert.equal(escaped.status, 400);

      const named = await fetch(`${base}/api/previews`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputDir: input, relativeDirectory: '', fileName: '..\\secret.png' }),
      });
      assert.equal(named.status, 400);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
