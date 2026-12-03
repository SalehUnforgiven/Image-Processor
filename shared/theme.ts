export const THEME_STORAGE_KEY = 'image-processor-theme';

export type ThemeName = 'light' | 'dark';

export function resolveTheme(stored: string | null, prefersDark: boolean): ThemeName {
  if (stored === 'light' || stored === 'dark') return stored;
  return prefersDark ? 'dark' : 'light';
}

// Runs before React so the first paint matches the saved theme.
export function themeBootScript(): string {
  const key = JSON.stringify(THEME_STORAGE_KEY);
  return `(function(){try{var stored=localStorage.getItem(${key});var prefersDark=window.matchMedia('(prefers-color-scheme: dark)').matches;var theme=stored==='light'||stored==='dark'?stored:(prefersDark?'dark':'light');document.documentElement.dataset.theme=theme;}catch(e){}})();`;
}
