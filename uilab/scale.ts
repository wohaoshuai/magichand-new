/** UILab UI scale (default 130%) and view-mode preferences. */

export const UILAB_SCALE_KEY = 'magichand.uilab-scale'
export const UILAB_VIEW_KEY = 'magichand.uilab-view'
export const UI_SCALE_MIN = 0.7
export const UI_SCALE_MAX = 1.6
export const UI_SCALE_STEP = 0.1
export const DEFAULT_UI_SCALE = 1.3

export type UiLabViewMode = 'canvas' | 'grid'

export function clampUiScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_UI_SCALE
  const rounded = Math.round(value * 100) / 100
  return Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, rounded))
}

export function parseStoredUiScale(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) return null
  return clampUiScale(value)
}

export function readInitialUiScale(): number {
  if (typeof window === 'undefined') return DEFAULT_UI_SCALE
  try {
    return parseStoredUiScale(window.localStorage.getItem(UILAB_SCALE_KEY)) ?? DEFAULT_UI_SCALE
  } catch {
    return DEFAULT_UI_SCALE
  }
}

export function persistUiScale(scale: number): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(UILAB_SCALE_KEY, String(clampUiScale(scale)))
  } catch {
    // Persistence is optional.
  }
}

export function stepUiScale(scale: number, direction: -1 | 1): number {
  return clampUiScale(scale + direction * UI_SCALE_STEP)
}

export function readInitialViewMode(): UiLabViewMode {
  if (typeof window === 'undefined') return 'canvas'
  try {
    return window.localStorage.getItem(UILAB_VIEW_KEY) === 'grid' ? 'grid' : 'canvas'
  } catch {
    return 'canvas'
  }
}

export function persistViewMode(mode: UiLabViewMode): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(UILAB_VIEW_KEY, mode)
  } catch {
    // Persistence is optional.
  }
}
