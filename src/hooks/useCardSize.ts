import { useCallback, useLayoutEffect, useState } from 'react'
import {
  CARD_SIZE_STORAGE_KEY,
  DEFAULT_CARD_SIZE_RANGE,
  parseCardSizeRange,
  withCardMaxHeight,
  withCardMaxWidth,
  withCardMinHeight,
  withCardMinWidth,
  type CardSizeRange,
} from '../lib/card-size'

function readInitialRange(): CardSizeRange {
  if (typeof window === 'undefined') return DEFAULT_CARD_SIZE_RANGE
  try {
    return parseCardSizeRange(window.localStorage.getItem(CARD_SIZE_STORAGE_KEY))
  } catch {
    return DEFAULT_CARD_SIZE_RANGE
  }
}

export function useCardSize() {
  const [range, setRange] = useState<CardSizeRange>(readInitialRange)

  useLayoutEffect(() => {
    try {
      window.localStorage.setItem(CARD_SIZE_STORAGE_KEY, JSON.stringify(range))
    } catch {
      // Persistence is optional.
    }
  }, [range])

  const setMinWidth = useCallback((value: number) => {
    setRange((current) => withCardMinWidth(current, value))
  }, [])

  const setMaxWidth = useCallback((value: number) => {
    setRange((current) => withCardMaxWidth(current, value))
  }, [])

  const setMinHeight = useCallback((value: number) => {
    setRange((current) => withCardMinHeight(current, value))
  }, [])

  const setMaxHeight = useCallback((value: number) => {
    setRange((current) => withCardMaxHeight(current, value))
  }, [])

  return { range, setMinWidth, setMaxWidth, setMinHeight, setMaxHeight }
}
