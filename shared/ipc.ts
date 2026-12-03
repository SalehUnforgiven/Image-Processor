// Repeated as a literal in electron/src/preload.ts.
// The sandboxed preload cannot import application modules.
export const SELECT_DIRECTORY_CHANNEL = 'dialog:select-directory';
export const LOAD_SETTINGS_CHANNEL = 'settings:load';
export const SAVE_SETTINGS_CHANNEL = 'settings:save';
export const SAVE_SETTINGS_SYNC_CHANNEL = 'settings:save-sync';
