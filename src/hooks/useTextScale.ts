import { useCallback, useLayoutEffect, useState } from 'react'

export const TEXT_SCALES = [0.9, 1, 1.1, 1.2] as const
const STORAGE_KEY = 'magichand.text-scale'

function readInitialScale(): number {
  try {
    const stored = Number(window.localStorage.getItem(STORAGE_KEY))
    if (TEXT_SCALES.some((scale) => scale === stored)) return stored
  } catch {
    // Storage may be disabled; keep the default.
  }
  return 1
}

export function useTextScale() {
  const [scale, setScale] = useState(readInitialScale)

  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--ui-font-scale', String(scale))
    root.dataset.textScale = String(scale)
    try {
      window.localStorage.setItem(STORAGE_KEY, String(scale))
    } catch {
      // Persistence is optional.
    }
  }, [scale])

  const stepScale = useCallback(
    (direction: -1 | 1) => {
      const index = TEXT_SCALES.findIndex((item) => Math.abs(item - scale) < 0.001)
      const nextIndex = Math.max(0, Math.min(TEXT_SCALES.length - 1, index + direction))
      const next = TEXT_SCALES[nextIndex]
      setScale(next)
      return next
    },
    [scale],
  )

  return {
    scale,
    stepScale,
    canDecrease: scale > TEXT_SCALES[0],
    canIncrease: scale < TEXT_SCALES[TEXT_SCALES.length - 1],
  }
}
