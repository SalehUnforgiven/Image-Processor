import path from 'node:path';
import { ScanPathError } from './scan-errors';

const MAX_PATH_LENGTH = 4096;

export function assertAbsolutePath(input: string): string {
  if (input.includes('\0')) {
    throw new ScanPathError('The folder path is not valid.');
  }
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    throw new ScanPathError('Choose a folder.');
  }
  if (trimmed.length > MAX_PATH_LENGTH) {
    throw new ScanPathError('The folder path is too long.');
  }
  if (!path.isAbsolute(trimmed)) {
    throw new ScanPathError('The folder path must be absolute.');
  }
  return path.resolve(trimmed);
}

export function normalizePath(input: string): string {
  const resolved = path.resolve(input);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isSameOrInside(parent: string, child: string): boolean {
  const left = normalizePath(parent);
  const right = normalizePath(child);
  if (left === right) return true;
  const prefix = left.endsWith(path.sep) ? left : `${left}${path.sep}`;
  return right.startsWith(prefix);
}

export function isSafeEntryName(name: string): boolean {
  return (
    name.length > 0 &&
    name !== '.' &&
    name !== '..' &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes('\0')
  );
}

export function relativeDisplay(root: string, target: string): string {
  const relative = path.relative(root, target);
  if (relative.length === 0 || relative === '.') return '';
  if (relative.startsWith('..') || path.isAbsolute(relative)) return '';
  return relative.split(path.sep).join('/');
}
