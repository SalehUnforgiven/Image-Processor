import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { previewOutputSize } from '../../shared/resize-preview';
import type { FitMode, ResizeMode, ResizeSettings } from '../../shared/types';

function settings(overrides: Partial<ResizeSettings> = {}): ResizeSettings {
  return {
    mode: 'fixed',
    width: 800,
    height: 600,
    fit: 'contain',
    withoutEnlargement: false,
    ...overrides,
  };
}

const images = {
  landscape: { width: 1600, height: 900 },
  portrait: { width: 900, height: 1600 },
  square: { width: 1000, height: 1000 },
  wide: { width: 5000, height: 100 },
  tall: { width: 100, height: 5000 },
} as const;

test('calculates width-only and height-only sizes from the aspect ratio', () => {
  const widthOnly = settings({ mode: 'width', width: 800 });
  assert.deepEqual(previewOutputSize(images.landscape.width, images.landscape.height, widthOnly), { width: 800, height: 450 });
  assert.deepEqual(previewOutputSize(images.portrait.width, images.portrait.height, widthOnly), { width: 800, height: 1422 });
  assert.deepEqual(previewOutputSize(images.square.width, images.square.height, widthOnly), { width: 800, height: 800 });
  assert.deepEqual(previewOutputSize(images.wide.width, images.wide.height, settings({ mode: 'width', width: 250 })), {
    width: 250,
    height: 5,
  });

  const heightOnly = settings({ mode: 'height', height: 800 });
  assert.deepEqual(previewOutputSize(images.landscape.width, images.landscape.height, heightOnly), { width: 1422, height: 800 });
  assert.deepEqual(previewOutputSize(images.portrait.width, images.portrait.height, heightOnly), { width: 450, height: 800 });
  assert.deepEqual(previewOutputSize(images.square.width, images.square.height, heightOnly), { width: 800, height: 800 });
  assert.deepEqual(previewOutputSize(images.tall.width, images.tall.height, settings({ mode: 'height', height: 250 })), {
    width: 5,
    height: 250,
  });
});

test('calculates contain, cover, and fill for different aspect ratios', () => {
  const box = { width: 800, height: 800 };
  const expectSize = (name: keyof typeof images, fit: FitMode, width: number, height: number): void => {
    const source = images[name];
    assert.deepEqual(
      previewOutputSize(source.width, source.height, settings({ mode: 'fixed', fit, ...box })),
      { width, height },
      `${name} ${fit}`,
    );
  };

  expectSize('landscape', 'contain', 800, 450);
  expectSize('portrait', 'contain', 450, 800);
  expectSize('square', 'contain', 800, 800);
  expectSize('wide', 'contain', 800, 16);
  expectSize('tall', 'contain', 16, 800);

  expectSize('landscape', 'cover', 800, 800);
  expectSize('portrait', 'cover', 800, 800);
  expectSize('square', 'cover', 800, 800);
  expectSize('wide', 'cover', 800, 800);
  expectSize('tall', 'cover', 800, 800);

  expectSize('landscape', 'fill', 800, 800);
  expectSize('portrait', 'fill', 800, 800);
  expectSize('wide', 'fill', 800, 800);
  expectSize('tall', 'fill', 800, 800);
});

test('keeps smaller images unchanged when upscaling is disabled', () => {
  const source = { width: 100, height: 50 };
  const enlarged = settings({ mode: 'fixed', width: 800, height: 600, withoutEnlargement: false });
  const capped = settings({ ...enlarged, withoutEnlargement: true });

  assert.deepEqual(previewOutputSize(source.width, source.height, { ...capped, fit: 'contain' }), source);
  assert.deepEqual(previewOutputSize(source.width, source.height, { ...capped, fit: 'cover' }), source);
  assert.deepEqual(previewOutputSize(source.width, source.height, { ...capped, fit: 'fill' }), source);
  assert.deepEqual(previewOutputSize(source.width, source.height, { ...enlarged, fit: 'contain' }), { width: 800, height: 400 });
  assert.deepEqual(previewOutputSize(source.width, source.height, { ...enlarged, fit: 'cover' }), { width: 800, height: 600 });
  assert.deepEqual(previewOutputSize(source.width, source.height, { ...enlarged, fit: 'fill' }), { width: 800, height: 600 });

  const widthCap = settings({ mode: 'width', width: 200, withoutEnlargement: true });
  assert.deepEqual(previewOutputSize(80, 40, widthCap), { width: 80, height: 40 });
  assert.deepEqual(previewOutputSize(80, 40, { ...widthCap, withoutEnlargement: false }), { width: 200, height: 100 });

  const partial = settings({ mode: 'fixed', width: 400, height: 400, fit: 'fill', withoutEnlargement: true });
  assert.deepEqual(previewOutputSize(800, 200, partial), { width: 400, height: 200 });
});

test('rejects invalid source or target dimensions', () => {
  const valid = settings({ mode: 'width', width: 100 });
  assert.equal(previewOutputSize(0, 100, valid), null);
  assert.equal(previewOutputSize(100.5, 100, valid), null);
  assert.equal(previewOutputSize(100, 100, settings({ mode: 'width', width: 0 })), null);
  assert.equal(previewOutputSize(100, 100, settings({ mode: 'width', width: 1.5 })), null);
  assert.equal(previewOutputSize(100, 100, settings({ mode: 'width', width: -5 })), null);
  assert.equal(previewOutputSize(100, 100, settings({ mode: 'width', width: 16001 })), null);
  assert.equal(previewOutputSize(100, 100, settings({ mode: 'fixed', width: 100, height: Number.NaN })), null);
  assert.equal(previewOutputSize(100, 100, settings({ mode: 'fixed', fit: 'stretch' as FitMode })), null);
});

test('matches Sharp output dimensions for every mode and fit', async () => {
  const cases: Array<{ source: { width: number; height: number }; resize: ResizeSettings }> = [];
  for (const source of Object.values(images)) {
    for (const mode of ['width', 'height'] as ResizeMode[]) {
      cases.push({
        source,
        resize: settings({ mode, width: 250, height: 250, withoutEnlargement: false }),
      });
      cases.push({
        source,
        resize: settings({ mode, width: 8000, height: 8000, withoutEnlargement: true }),
      });
    }
    for (const fit of ['contain', 'cover', 'fill'] as FitMode[]) {
      for (const withoutEnlargement of [false, true]) {
        cases.push({
          source,
          resize: settings({ mode: 'fixed', fit, width: 800, height: 600, withoutEnlargement }),
        });
      }
    }
  }

  for (const { source, resize } of cases) {
    const expected = previewOutputSize(source.width, source.height, resize);
    const actual = await sharpSize(source.width, source.height, resize);
    assert.deepEqual(actual, expected, `${source.width}x${source.height} ${resize.mode} ${resize.fit}`);
  }
});

async function sharpSize(
  sourceWidth: number,
  sourceHeight: number,
  resize: ResizeSettings,
): Promise<{ width: number; height: number }> {
  const options: { width?: number; height?: number; fit?: 'inside' | 'cover' | 'fill'; withoutEnlargement: boolean } = {
    withoutEnlargement: resize.withoutEnlargement,
  };
  if (resize.mode === 'width') options.width = resize.width;
  else if (resize.mode === 'height') options.height = resize.height;
  else {
    options.width = resize.width;
    options.height = resize.height;
    options.fit = resize.fit === 'contain' ? 'inside' : resize.fit;
  }
  const buffer = await sharp({
    create: { width: sourceWidth, height: sourceHeight, channels: 3, background: { r: 8, g: 16, b: 24 } },
  })
    .resize(options)
    .png()
    .toBuffer();
  const metadata = await sharp(buffer).metadata();
  return { width: metadata.width ?? 0, height: metadata.height ?? 0 };
}
