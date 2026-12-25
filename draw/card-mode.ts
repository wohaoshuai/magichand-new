/** Card presentation mode persistence for /draw. */
import type { CardDisplayMode } from './types'

export const CARD_MODE_DEFAULT: CardDisplayMode = 'standard'
export const CARD_MODE_STORAGE_KEY = 'magichand.draw-card-mode'

export function normalizeCardMode(value: unknown): CardDisplayMode {
  return value === 'ultra' ? 'ultra' : CARD_MODE_DEFAULT
}

export function readInitialCardMode(): CardDisplayMode {
  if (typeof window === 'undefined') return CARD_MODE_DEFAULT
  try {
    return normalizeCardMode(window.localStorage.getItem(CARD_MODE_STORAGE_KEY))
  } catch {
    // Storage may be disabled; keep the default.
    return CARD_MODE_DEFAULT
  }
}

export function persistCardMode(mode: CardDisplayMode): void {
  try {
    window.localStorage.setItem(CARD_MODE_STORAGE_KEY, normalizeCardMode(mode))
  } catch {
    // Persistence is optional.
  }
}
