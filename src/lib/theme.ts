export type Theme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'magichand.theme'

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark'
}

/**
 * Stored choice wins; otherwise follow the operating system. This keeps the
 * first visit in step with a user's device while an explicit toggle persists.
 */
export function resolveTheme(stored: unknown, prefersDark: boolean): Theme {
  if (isTheme(stored)) return stored
  return prefersDark ? 'dark' : 'light'
}

/** Browser chrome colour that matches the active canvas. */
export function themeColor(theme: Theme): string {
  return theme === 'dark' ? '#000000' : '#ffffff'
}
