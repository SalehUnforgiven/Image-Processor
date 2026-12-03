export type FolderPurpose = 'input' | 'output';

export interface DesktopBridge {
  selectDirectory: (purpose: FolderPurpose) => Promise<string | null>;
  getApiBaseUrl: () => string;
  getApiToken: () => string;
}
