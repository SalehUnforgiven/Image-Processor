export type FolderPurpose = 'input' | 'output';

export interface DesktopBridge {
  selectDirectory: (purpose: FolderPurpose) => Promise<string | null>;
  getApiBaseUrl: () => string;
  getApiToken: () => string;
  loadSettings: () => Promise<unknown>;
  saveSettings: (settings: unknown) => Promise<boolean>;
  flushSettings: (settings: unknown) => boolean;
}
