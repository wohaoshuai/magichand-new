import { useCallback, useLayoutEffect, useState } from 'react'
import {
  BLOOM_DENSITY_MAX,
  BLOOM_DENSITY_MIN,
  BLOOM_DENSITY_STEP,
  BLOOM_DENSITY_STORAGE_KEY,
  clampBloomDensity,
} from '../lib/bloom-density'

export {
  BLOOM_DENSITY_MAX,
  BLOOM_DENSITY_MIN,
  BLOOM_DENSITY_STEP,
  BLOOM_DENSITY_STORAGE_KEY,
  clampBloomDensity,
}

function readInitialDensity(): number {
  if (typeof window === 'undefined') return 1
  try {
    const raw = window.localStorage.getItem(BLOOM_DENSITY_STORAGE_KEY)
    if (raw !== null) {
      const stored = Number(raw)
      if (Number.isFinite(stored)) return clampBloomDensity(stored)
    }
  } catch {
    // Storage may be disabled; keep the default.
  }
  return 1
}

export function useBloomDensity() {
  const [density, setDensityState] = useState(readInitialDensity)

  useLayoutEffect(() => {
    try {
      window.localStorage.setItem(BLOOM_DENSITY_STORAGE_KEY, String(density))
    } catch {
      // Persistence is optional.
    }
  }, [density])

  const setDensity = useCallback((value: number) => {
    setDensityState(clampBloomDensity(value))
  }, [])

  const stepDensity = useCallback(
    (direction: -1 | 1) => {
      const next = clampBloomDensity(density + direction * BLOOM_DENSITY_STEP)
      setDensityState(next)
      return next
    },
    [density],
  )

  return {
    density,
    setDensity,
    stepDensity,
    canDecrease: density > BLOOM_DENSITY_MIN + 0.001,
    canIncrease: density < BLOOM_DENSITY_MAX - 0.001,
  }
}
