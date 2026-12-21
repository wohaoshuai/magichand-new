export type Theme = 'light' | 'dark'
export type ThemePreference = 'system' | Theme

export const THEME_STORAGE_KEY = 'magichand.theme'
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'system'

export const THEME_PREFERENCE_OPTIONS: ReadonlyArray<{
  id: ThemePreference
  label: string
  hint: string
}> = [
  { id: 'system', label: 'System', hint: 'Follow device setting' },
  { id: 'light', label: 'Day', hint: 'Always light' },
  { id: 'dark', label: 'Night', hint: 'Always dark' },
]

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark'
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || isTheme(value)
}

/** Legacy or missing values mean "follow the operating system". */
export function normalizeThemePreference(value: unknown): ThemePreference {
  return isThemePreference(value) ? value : DEFAULT_THEME_PREFERENCE
}

/**
 * An explicit day/night choice wins; "system" (and legacy missing/invalid
 * values) follow the operating system.
 */
export function resolveThemePreference(
  preference: unknown,
  prefersDark: boolean,
): Theme {
  if (isTheme(preference)) return preference
  return prefersDark ? 'dark' : 'light'
}

export function resolveTheme(stored: unknown, prefersDark: boolean): Theme {
  return resolveThemePreference(normalizeThemePreference(stored), prefersDark)
}

/** Browser chrome colour that matches the active canvas. */
export function themeColor(theme: Theme): string {
  return theme === 'dark' ? '#000000' : '#ffffff'
}
