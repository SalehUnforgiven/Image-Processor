import { access, lstat, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Stats } from 'node:fs';
import { constants } from 'node:fs';
import { assertAbsolutePath } from '../paths';
import { ScanPathError } from '../scan-errors';

export interface OutputDirectoryCheck {
  resolved: string;
  exists: boolean;
}

async function directoryRealPath(resolved: string, missingMessage: string, notDirectoryMessage: string): Promise<string> {
  let info: Stats;
  try {
    info = await lstat(resolved);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new ScanPathError(missingMessage);
    throw new ScanPathError('The folder could not be opened.');
  }
  if (!info.isDirectory() && !info.isSymbolicLink()) {
    throw new ScanPathError(notDirectoryMessage);
  }

  let real: string;
  try {
    real = await realpath(resolved);
  } catch {
    throw new ScanPathError('The folder could not be opened.');
  }
  const realInfo = await stat(real);
  if (!realInfo.isDirectory()) throw new ScanPathError(notDirectoryMessage);
  return real;
}

export async function validateInputDirectory(input: string): Promise<string> {
  const resolved = assertAbsolutePath(input);
  const real = await directoryRealPath(resolved, 'The input folder does not exist.', 'The input path is not a folder.');
  try {
    await access(real, constants.R_OK);
    await readdir(real);
  } catch {
    throw new ScanPathError('The input folder is not readable.');
  }
  return real;
}

export async function validateOutputDirectory(output: string): Promise<OutputDirectoryCheck> {
  const resolved = assertAbsolutePath(output);
  let info: Stats | null = null;
  try {
    info = await lstat(resolved);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') throw new ScanPathError('The output folder could not be checked.');
  }

  if (info) {
    const real = await directoryRealPath(
      resolved,
      'The output folder does not exist.',
      'The output path is not a folder.',
    );
    try {
      await access(real, constants.W_OK);
    } catch {
      throw new ScanPathError('The output folder is not writable.');
    }
    return { resolved: real, exists: true };
  }

  await assertOutputCanBeCreated(resolved);
  return { resolved, exists: false };
}

async function assertOutputCanBeCreated(resolved: string): Promise<void> {
  let current = path.dirname(resolved);
  const root = path.parse(resolved).root;

  for (;;) {
    try {
      const parent = await stat(current);
      if (!parent.isDirectory()) {
        throw new ScanPathError('The output folder cannot be created because a parent path is a file.');
      }
      try {
        await access(current, constants.W_OK);
      } catch {
        throw new ScanPathError('The output folder cannot be created because the parent folder is not writable.');
      }
      return;
    } catch (error) {
      if (error instanceof ScanPathError) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' && current !== root && path.dirname(current) !== current) {
        current = path.dirname(current);
        continue;
      }
      throw new ScanPathError('The output folder cannot be created.');
    }
  }
}
