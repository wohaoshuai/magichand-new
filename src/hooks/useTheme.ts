import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import {
  normalizeThemePreference,
  resolveThemePreference,
  THEME_STORAGE_KEY,
  themeColor,
  type Theme,
  type ThemePreference,
} from '../lib/theme'

function storedPreference(): ThemePreference {
  try {
    return normalizeThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'system'
  }
}

function prefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch {
    return false
  }
}

function initialPreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system'
  return storedPreference()
}

function applyTheme(theme: Theme): void {
  const root = document.documentElement
  root.dataset.theme = theme
  root.style.colorScheme = theme
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', themeColor(theme))
}

export function useTheme() {
  const [themePreference, setThemePreferenceState] =
    useState<ThemePreference>(initialPreference)
  const [systemDark, setSystemDark] = useState<boolean>(prefersDark)
  const theme = resolveThemePreference(themePreference, systemDark)

  // The inline script in index.html applies the same value before first paint;
  // this keeps React state, the DOM, and the browser chrome in sync afterwards.
  useLayoutEffect(() => {
    applyTheme(theme)
  }, [theme])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const cleanups: Array<() => void> = []
    if (typeof window.matchMedia === 'function') {
      const query = window.matchMedia('(prefers-color-scheme: dark)')
      const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
      query.addEventListener('change', onChange)
      cleanups.push(() => query.removeEventListener('change', onChange))
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return
      setThemePreferenceState(normalizeThemePreference(event.newValue))
    }
    window.addEventListener('storage', onStorage)
    cleanups.push(() => window.removeEventListener('storage', onStorage))
    return () => cleanups.forEach((cleanup) => cleanup())
  }, [])

  const setThemePreference = useCallback((next: ThemePreference) => {
    const normalized = normalizeThemePreference(next)
    setThemePreferenceState(normalized)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, normalized)
    } catch {
      // Persistence is optional.
    }
  }, [])

  const setTheme = useCallback(
    (next: Theme) => setThemePreference(next),
    [setThemePreference],
  )

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark')
  }, [setTheme, theme])

  return {
    theme,
    themePreference,
    setThemePreference,
    setTheme,
    toggleTheme,
  }
}
