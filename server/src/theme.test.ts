import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveTheme } from '../../shared/theme';

test('uses the saved theme and otherwise follows the system', () => {
  assert.equal(resolveTheme(null, false), 'light');
  assert.equal(resolveTheme(null, true), 'dark');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('', false), 'light');
});
