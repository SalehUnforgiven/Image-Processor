import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge } from '../../shared/desktop';

// Sandboxed preloads cannot import application modules.
// Keep this aligned with shared/constants.ts and shared/ipc.ts.
const API_BASE_ARG = '--api-base-url=';
const SELECT_DIRECTORY_CHANNEL = 'dialog:select-directory';
const FALLBACK_API_BASE_URL = 'http://127.0.0.1:3847';

function apiBaseUrlFromArgs(): string {
  const match = process.argv.find((arg) => arg.startsWith(API_BASE_ARG));
  if (!match) return FALLBACK_API_BASE_URL;
  const value = match.slice(API_BASE_ARG.length);
  return value.length > 0 ? value : FALLBACK_API_BASE_URL;
}

const desktop: DesktopBridge = {
  selectDirectory: async (): Promise<string | null> => {
    const result: unknown = await ipcRenderer.invoke(SELECT_DIRECTORY_CHANNEL);
    return typeof result === 'string' && result.length > 0 ? result : null;
  },
  getApiBaseUrl: (): string => apiBaseUrlFromArgs(),
};

contextBridge.exposeInMainWorld('desktop', desktop);
