import { randomBytes } from 'node:crypto';
import { app, BrowserWindow, Menu, dialog } from 'electron';
import path from 'node:path';
import { API_BASE_URL, WEB_BASE_URL } from '../../shared/constants';
import { registerIpc } from './ipc';
import { startProductionServices, stopProductionServices } from './services';

// --dev means the npm script already started Next.js and Express.
function isDevMode(): boolean {
  return process.argv.includes('--dev');
}

let mainWindow: BrowserWindow | null = null;

function createMainWindow(apiToken: string): BrowserWindow {
  const window = new BrowserWindow({
    width: 1200,
    height: 840,
    minWidth: 1040,
    minHeight: 720,
    show: false,
    backgroundColor: '#f2f4f7',
    autoHideMenuBar: true,
    title: 'Image Processor',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      additionalArguments: [`--api-base-url=${API_BASE_URL}`, `--api-token=${apiToken}`],
    },
  });

  window.once('ready-to-show', () => {
    window.show();
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  window.webContents.on('will-navigate', (event, url) => {
    if (url === WEB_BASE_URL || url.startsWith(`${WEB_BASE_URL}/`)) return;
    event.preventDefault();
  });

  window.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
  });

  return window;
}

async function bootstrap(): Promise<void> {
  const apiToken = isDevMode() ? (process.env.IMAGE_PROCESSOR_TOKEN ?? '') : randomBytes(32).toString('hex');
  if (apiToken.length === 0) {
    console.error('[image-processor] IMAGE_PROCESSOR_TOKEN is missing. Folder scans are disabled.');
  }
  if (!isDevMode()) {
    await startProductionServices(apiToken);
  }

  mainWindow = createMainWindow(apiToken);
  console.log(`[image-processor] Opening ${WEB_BASE_URL}`);
  await mainWindow.loadURL(WEB_BASE_URL);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('com.local.image-processor');

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    stopProductionServices();
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    registerIpc(() => mainWindow, app.getPath('userData'));

    void bootstrap().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'The application failed to start.';
      console.error(error);
      dialog.showErrorBox('Image Processor', message);
      app.quit();
    });
  });
}
