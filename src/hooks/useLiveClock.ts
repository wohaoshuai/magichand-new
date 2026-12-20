import { useEffect, useState } from 'react'

/**
 * A ticking clock for live working-time displays. Nothing is scheduled while
 * `enabled` is false, so idle cards with no running task do not re-render.
 */
export function useLiveClock(enabled = true, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!enabled) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(timer)
  }, [enabled, intervalMs])

  return now
}
