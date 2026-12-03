import { dialog, ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent, type OpenDialogOptions, type WebContents } from 'electron';
import {
  LOAD_SETTINGS_CHANNEL,
  SAVE_SETTINGS_CHANNEL,
  SAVE_SETTINGS_SYNC_CHANNEL,
  SELECT_DIRECTORY_CHANNEL,
} from '../../shared/ipc';
import { loadSettingsFile, saveSettingsFileSync } from './settings-store';

export function registerIpc(getWindow: () => BrowserWindow | null, userDataPath: string): void {
  ipcMain.handle(SELECT_DIRECTORY_CHANNEL, async (event, purpose: unknown): Promise<string | null> => {
    if (!isAppWindow(event, getWindow)) return null;
    if (purpose !== 'input' && purpose !== 'output') return null;
    const dialogOptions: OpenDialogOptions = {
      title: purpose === 'output' ? 'Select output folder' : 'Select input folder',
      buttonLabel: 'Select folder',
      properties: ['openDirectory'],
    };
    const parent = getWindow();
    const result = parent
      ? await dialog.showOpenDialog(parent, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);

    if (result.canceled) return null;
    const selected = result.filePaths[0];
    return typeof selected === 'string' && selected.length > 0 ? selected : null;
  });

  ipcMain.handle(LOAD_SETTINGS_CHANNEL, (event): unknown => {
    if (!isAppWindow(event, getWindow)) return null;
    return loadSettingsFile(userDataPath);
  });

  ipcMain.handle(SAVE_SETTINGS_CHANNEL, (event, payload: unknown): boolean => {
    if (!isAppWindow(event, getWindow)) return false;
    return saveSettingsFileSync(userDataPath, payload);
  });

  ipcMain.on(SAVE_SETTINGS_SYNC_CHANNEL, (event, payload: unknown) => {
    event.returnValue = isAppWindow(event, getWindow) ? saveSettingsFileSync(userDataPath, payload) : false;
  });
}

function isAppWindow(event: IpcMainInvokeEvent | IpcMainEvent, getWindow: () => BrowserWindow | null): boolean {
  return isAppContents(event.sender, getWindow);
}

function isAppContents(sender: WebContents, getWindow: () => BrowserWindow | null): boolean {
  const window = getWindow();
  return window !== null && sender === window.webContents;
}
