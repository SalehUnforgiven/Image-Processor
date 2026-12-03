export interface DesktopBridge {
  selectDirectory: () => Promise<string | null>;
  getApiBaseUrl: () => string;
}
