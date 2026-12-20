import { useCallback, useLayoutEffect, useState } from 'react'

export const TEXT_SCALE_MIN = 0.7
export const TEXT_SCALE_MAX = 2
export const TEXT_SCALE_STEP = 0.1
const STORAGE_KEY = 'magichand.text-scale'

export function clampTextScale(value: number): number {
  if (!Number.isFinite(value)) return 1
  const rounded = Math.round(value * 100) / 100
  return Math.min(TEXT_SCALE_MAX, Math.max(TEXT_SCALE_MIN, rounded))
}

function readInitialScale(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw !== null) {
      const stored = Number(raw)
      if (Number.isFinite(stored)) return clampTextScale(stored)
    }
  } catch {
    // Storage may be disabled; keep the default.
  }
  return 1
}

export function useTextScale() {
  const [scale, setScaleState] = useState(readInitialScale)

  useLayoutEffect(() => {
    const root = document.documentElement
    // --ui-font-scale drives typography; --ui-scale drives matching layout
    // dimensions so cards, pills, panels, and controls grow together.
    root.style.setProperty('--ui-font-scale', String(scale))
    root.style.setProperty('--ui-scale', String(scale))
    root.dataset.textScale = String(scale)
    try {
      window.localStorage.setItem(STORAGE_KEY, String(scale))
    } catch {
      // Persistence is optional.
    }
  }, [scale])

  const setScale = useCallback((value: number) => {
    setScaleState(clampTextScale(value))
  }, [])

  const stepScale = useCallback(
    (direction: -1 | 1) => {
      const next = clampTextScale(scale + direction * TEXT_SCALE_STEP)
      setScaleState(next)
      return next
    },
    [scale],
  )

  return {
    scale,
    setScale,
    stepScale,
    canDecrease: scale > TEXT_SCALE_MIN + 0.001,
    canIncrease: scale < TEXT_SCALE_MAX - 0.001,
  }
}