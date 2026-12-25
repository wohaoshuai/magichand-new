/**
 * Aggressive profiling mode: removes continuous/decorative motion, blur and
 * hover work so multi-node panning/hover performance can be measured without
 * animation noise. The preference is shared through localStorage.
 */
export const PERFORMANCE_MODE_STORAGE_KEY = 'magichand.performance-mode'
export const PERFORMANCE_MODE_EVENT = 'magichand:performance-mode'

let performanceEnabled = false

export function normalizePerformanceMode(value: unknown): boolean {
  return value === true || value === '1' || value === 'true' || value === 'on'
}

export function readStoredPerformanceMode(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return normalizePerformanceMode(
      window.localStorage.getItem(PERFORMANCE_MODE_STORAGE_KEY),
    )
  } catch {
    return false
  }
}

export function persistPerformanceMode(enabled: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(PERFORMANCE_MODE_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // Persistence is optional (private mode / full storage).
  }
}

export function applyPerformanceMode(enabled: boolean): void {
  const changed = performanceEnabled !== enabled
  performanceEnabled = enabled
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.performanceMode = enabled ? 'on' : 'off'
  }
  if (changed && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(PERFORMANCE_MODE_EVENT, { detail: { enabled } }),
    )
  }
}

export function isPerformanceMode(): boolean {
  return performanceEnabled
}
