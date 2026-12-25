export type UiTheme = 'light' | 'dark'

export function readInitialTheme(): UiTheme {
  if (typeof window === 'undefined') return 'light'
  try {
    const stored = window.localStorage.getItem('magichand.theme')
    if (stored === 'dark' || stored === 'light') return stored
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark'
  } catch {
    // Fall back to light if storage/media queries are unavailable.
  }
  return 'light'
}

export function applyTheme(theme: UiTheme): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#000000' : '#ffffff')
  try {
    window.localStorage.setItem('magichand.theme', theme)
  } catch {
    // Ignore storage failures.
  }
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the legacy selection copy.
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

export function itemOrdinal(index: number): string {
  return String(index + 1).padStart(2, '0')
}
