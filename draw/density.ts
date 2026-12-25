/** Card density scale for /draw: lower spreads cards out, higher packs them tighter. */
export const CARD_DENSITY_MIN = 0.5
export const CARD_DENSITY_MAX = 3
export const CARD_DENSITY_STEP = 0.1
export const CARD_DENSITY_DEFAULT = 1
export const CARD_DENSITY_STORAGE_KEY = 'magichand.draw-density'

export function clampCardDensity(value: number): number {
  if (!Number.isFinite(value)) return CARD_DENSITY_DEFAULT
  const rounded = Math.round(value * 100) / 100
  return Math.min(CARD_DENSITY_MAX, Math.max(CARD_DENSITY_MIN, rounded))
}

export function readInitialCardDensity(): number {
  if (typeof window === 'undefined') return CARD_DENSITY_DEFAULT
  try {
    const raw = window.localStorage.getItem(CARD_DENSITY_STORAGE_KEY)
    if (raw !== null) {
      const stored = Number(raw)
      if (Number.isFinite(stored)) return clampCardDensity(stored)
    }
  } catch {
    // Storage may be disabled; keep the default.
  }
  return CARD_DENSITY_DEFAULT
}

export function persistCardDensity(density: number): void {
  try {
    window.localStorage.setItem(CARD_DENSITY_STORAGE_KEY, String(clampCardDensity(density)))
  } catch {
    // Persistence is optional.
  }
}
