import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createDefaultJobDraft } from '../../shared/defaults';
import type { JobDraft } from '../../shared/types';
import { readStoredSettings, serializeUserSettings, SETTINGS_FILE_NAME } from '../../shared/user-settings';

const MAX_SETTINGS_BYTES = 65536;

export function settingsFilePath(directory: string): string {
  return path.join(directory, SETTINGS_FILE_NAME);
}

function directoryIsUsable(directory: string): boolean {
  return typeof directory === 'string' && directory.trim().length > 0 && !directory.includes('\0');
}

function errorCode(error: unknown): string {
  return error instanceof Error && 'code' in error ? String((error as NodeJS.ErrnoException).code) : '';
}

export function loadSettingsFile(directory: string): JobDraft {
  if (!directoryIsUsable(directory)) return createDefaultJobDraft();
  const filePath = settingsFilePath(directory);
  try {
    const info = statSync(filePath);
    if (!info.isFile() || info.size > MAX_SETTINGS_BYTES) return createDefaultJobDraft();
    const raw = readFileSync(filePath, 'utf8');
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    return readStoredSettings(JSON.parse(text) as unknown);
  } catch (error) {
    if (errorCode(error) !== 'ENOENT') console.error('[settings] Could not read settings.');
    return createDefaultJobDraft();
  }
}

// The destination directory comes from the main process, never from the renderer payload.
export function saveSettingsFileSync(directory: string, payload: unknown): boolean {
  if (!directoryIsUsable(directory)) return false;
  const contents = serializeUserSettings(payload);
  if (contents === null) return false;
  const target = settingsFilePath(directory);
  const temporary = path.join(directory, `${SETTINGS_FILE_NAME}.tmp`);
  try {
    mkdirSync(directory, { recursive: true });
    writeFileSync(temporary, contents, { encoding: 'utf8', mode: 0o600 });
    try {
      renameSync(temporary, target);
    } catch (error) {
      const code = errorCode(error);
      if (code !== 'EEXIST' && code !== 'EPERM') throw error;
      rmSync(target, { force: true });
      renameSync(temporary, target);
    }
    return true;
  } catch {
    try {
      rmSync(temporary, { force: true });
    } catch {
      // The original settings error is the one that matters.
    }
    console.error('[settings] Could not save settings.');
    return false;
  }
}

export async function saveSettingsFile(directory: string, payload: unknown): Promise<boolean> {
  return saveSettingsFileSync(directory, payload);
}
