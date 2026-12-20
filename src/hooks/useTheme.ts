import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import {
  isTheme,
  resolveTheme,
  THEME_STORAGE_KEY,
  themeColor,
  type Theme,
} from '../lib/theme'

function storedTheme(): string | null {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY)
  } catch {
    return null
  }
}

function prefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch {
    return false
  }
}

function initialTheme(): Theme {
  if (typeof window === 'undefined') return 'light'
  return resolveTheme(storedTheme(), prefersDark())
}

function applyTheme(theme: Theme): void {
  const root = document.documentElement
  root.dataset.theme = theme
  root.style.colorScheme = theme
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', themeColor(theme))
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(initialTheme)

  // The inline script in index.html applies the same value before first paint;
  // this keeps React state, the DOM, and the browser chrome in sync afterwards.
  useLayoutEffect(() => {
    applyTheme(theme)
  }, [theme])

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => {
      // A stored choice is explicit; only follow the OS while no choice exists.
      const stored = storedTheme()
      if (!isTheme(stored)) setThemeState(resolveTheme(null, event.matches))
    }
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // Persistence is optional.
    }
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark')
  }, [setTheme, theme])

  return { theme, setTheme, toggleTheme }
}
