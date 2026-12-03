import { dialog, ipcMain, type BrowserWindow, type OpenDialogOptions } from 'electron';
import { SELECT_DIRECTORY_CHANNEL } from '../../shared/ipc';

export function registerIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle(SELECT_DIRECTORY_CHANNEL, async (_event, purpose: unknown): Promise<string | null> => {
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
}
