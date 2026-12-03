import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge, FolderPurpose } from '../../shared/desktop';

// Sandboxed preloads cannot import application modules.
// Keep these literals aligned with shared/constants.ts, shared/ipc.ts, and electron/src/main.ts.
const API_BASE_ARG = '--api-base-url=';
const API_TOKEN_ARG = '--api-token=';
const SELECT_DIRECTORY_CHANNEL = 'dialog:select-directory';
const FALLBACK_API_BASE_URL = 'http://127.0.0.1:3847';

function argumentValue(prefix: string): string {
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  if (!match) return '';
  return match.slice(prefix.length);
}

const desktop: DesktopBridge = {
  selectDirectory: async (purpose: FolderPurpose): Promise<string | null> => {
    const result: unknown = await ipcRenderer.invoke(SELECT_DIRECTORY_CHANNEL, purpose);
    return typeof result === 'string' && result.length > 0 ? result : null;
  },
  getApiBaseUrl: (): string => {
    const value = argumentValue(API_BASE_ARG);
    return value.length > 0 ? value : FALLBACK_API_BASE_URL;
  },
  getApiToken: (): string => argumentValue(API_TOKEN_ARG),
};

contextBridge.exposeInMainWorld('desktop', desktop);
