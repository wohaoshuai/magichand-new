import { MAX_SCALE, MIN_SCALE } from './graph-model'

/** Persisted canvas zoom scale for /draw, restored on the next visit. */
export const SCENE_SCALE_STORAGE_KEY = 'magichand.draw-scale'

export function normalizeSceneScale(value: number): number {
  const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
  return Math.round(clamped * 10000) / 10000
}

/** Parse a stored scale string; returns null for missing or unreadable values. */
export function parseStoredScale(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) return null
  return normalizeSceneScale(value)
}

export function readStoredScale(): number | null {
  if (typeof window === 'undefined') return null
  try {
    return parseStoredScale(window.localStorage.getItem(SCENE_SCALE_STORAGE_KEY))
  } catch {
    // Storage may be disabled; fall back to the regular fit behavior.
    return null
  }
}

export function persistStoredScale(scale: number): void {
  if (typeof window === 'undefined') return
  if (!Number.isFinite(scale) || scale <= 0) return
  try {
    window.localStorage.setItem(
      SCENE_SCALE_STORAGE_KEY,
      String(normalizeSceneScale(scale)),
    )
  } catch {
    // Persistence is optional.
  }
}
