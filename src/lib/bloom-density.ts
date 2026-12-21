export const BLOOM_DENSITY_MIN = 0.5
export const BLOOM_DENSITY_MAX = 1.5
export const BLOOM_DENSITY_STEP = 0.05
export const BLOOM_DENSITY_STORAGE_KEY = 'magichand.bloom-density'

export function clampBloomDensity(value: number): number {
  if (!Number.isFinite(value)) return 1
  const rounded = Math.round(value * 100) / 100
  return Math.min(BLOOM_DENSITY_MAX, Math.max(BLOOM_DENSITY_MIN, rounded))
}
