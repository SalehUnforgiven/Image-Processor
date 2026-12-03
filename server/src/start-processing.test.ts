import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDefaultJobDraft } from '../../shared/defaults';
import {
  canStartProcessing,
  startProcessingBlocker,
  type ProcessingReadiness,
} from '../../shared/validate-job';

function readyState(): ProcessingReadiness {
  const draft = createDefaultJobDraft();
  draft.inputDir = 'C:\\photos\\input';
  draft.outputDir = 'C:\\photos\\output';
  return {
    draft,
    inputReady: true,
    outputReady: true,
    inputError: null,
    outputError: null,
    scanPhase: 'completed',
    inspectedCount: 2,
    scanInProgress: false,
    processing: false,
  };
}

test('enables Start after a completed scan with valid images and settings', () => {
  const state = readyState();
  assert.equal(canStartProcessing(state), true);
  assert.equal(startProcessingBlocker(state), null);
});

test('keeps Start disabled until both folders are selected and validated', () => {
  const missingInput = readyState();
  missingInput.draft.inputDir = null;
  missingInput.inputReady = false;
  assert.equal(canStartProcessing(missingInput), false);
  assert.equal(startProcessingBlocker(missingInput), 'Choose an input folder.');

  const missingOutput = readyState();
  missingOutput.draft.outputDir = null;
  assert.equal(canStartProcessing(missingOutput), false);
  assert.equal(startProcessingBlocker(missingOutput), 'Choose an output folder.');

  const uncheckedOutput = readyState();
  uncheckedOutput.outputReady = false;
  assert.equal(canStartProcessing(uncheckedOutput), false);
  assert.equal(startProcessingBlocker(uncheckedOutput), 'Checking the output folder.');

  const unreadableInput = readyState();
  unreadableInput.inputError = 'The input folder is not readable.';
  assert.equal(canStartProcessing(unreadableInput), false);
  assert.equal(startProcessingBlocker(unreadableInput), 'The input folder is not readable.');
});

test('requires a completed scan and at least one valid image', () => {
  for (const scanPhase of ['idle', 'cancelled', 'error'] as const) {
    const state = readyState();
    state.scanPhase = scanPhase;
    assert.equal(canStartProcessing(state), false);
    assert.equal(startProcessingBlocker(state), 'Scan the input folder before processing.');
  }

  const scanning = readyState();
  scanning.scanPhase = 'scanning';
  scanning.scanInProgress = true;
  assert.equal(canStartProcessing(scanning), false);
  assert.equal(startProcessingBlocker(scanning), 'Wait for the scan to finish.');

  const starting = readyState();
  starting.scanInProgress = true;
  assert.equal(canStartProcessing(starting), false);

  const noneValid = readyState();
  noneValid.inspectedCount = 0;
  assert.equal(canStartProcessing(noneValid), false);
  assert.equal(startProcessingBlocker(noneValid), 'No valid images are available to process.');
});

test('allows Start when some images failed and at least one was inspected', () => {
  const state = readyState();
  state.inspectedCount = 1;
  assert.equal(canStartProcessing(state), true);
});

test('disables Start when the input change clears the previous scan', () => {
  const state = readyState();
  state.scanPhase = 'idle';
  state.inspectedCount = 0;
  assert.equal(canStartProcessing(state), false);
  assert.equal(startProcessingBlocker(state), 'Scan the input folder before processing.');
});

test('disables Start for overlapping folders, invalid settings, or a running job', () => {
  const overlap = readyState();
  overlap.draft.outputDir = 'C:\\photos\\input\\exports';
  assert.equal(canStartProcessing(overlap), false);
  assert.equal(startProcessingBlocker(overlap), 'Output folder is outside the input folder');

  const noFormat = readyState();
  noFormat.draft.formats.jpeg.enabled = false;
  assert.equal(canStartProcessing(noFormat), false);
  assert.equal(startProcessingBlocker(noFormat), 'At least one output format selected');

  const badSize = readyState();
  badSize.draft.resize.width = 0;
  assert.equal(canStartProcessing(badSize), false);
  assert.equal(startProcessingBlocker(badSize), 'Dimensions are within range');

  for (const width of [Number.NaN, -4, 1.5, 16001]) {
    const invalid = readyState();
    invalid.draft.resize.mode = 'fixed';
    invalid.draft.resize.width = width;
    assert.equal(canStartProcessing(invalid), false);
  }

  const heightOnly = readyState();
  heightOnly.draft.resize.mode = 'height';
  heightOnly.draft.resize.width = Number.NaN;
  heightOnly.draft.resize.height = 1080;
  assert.equal(canStartProcessing(heightOnly), true);

  const running = readyState();
  running.processing = true;
  assert.equal(canStartProcessing(running), false);
  assert.equal(startProcessingBlocker(running), 'A processing job is already running.');
});
