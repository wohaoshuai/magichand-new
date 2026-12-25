import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import {
  applyPerformanceMode,
  normalizePerformanceMode,
  PERFORMANCE_MODE_STORAGE_KEY,
  persistPerformanceMode,
  readStoredPerformanceMode,
} from '../lib/performance-mode'

function initialPerformanceMode(): boolean {
  const enabled = readStoredPerformanceMode()
  applyPerformanceMode(enabled)
  return enabled
}

export function usePerformanceMode() {
  const [performanceMode, setPerformanceModeState] = useState<boolean>(
    initialPerformanceMode,
  )

  useLayoutEffect(() => {
    applyPerformanceMode(performanceMode)
    persistPerformanceMode(performanceMode)
  }, [performanceMode])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onStorage = (event: StorageEvent) => {
      if (event.key !== PERFORMANCE_MODE_STORAGE_KEY) return
      setPerformanceModeState(normalizePerformanceMode(event.newValue))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const setPerformanceMode = useCallback((next: boolean) => {
    applyPerformanceMode(next)
    persistPerformanceMode(next)
    setPerformanceModeState(next)
  }, [])

  const togglePerformanceMode = useCallback(() => {
    setPerformanceModeState((current) => !current)
  }, [])

  return { performanceMode, setPerformanceMode, togglePerformanceMode }
}
