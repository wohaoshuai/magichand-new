import { useEffect, useState } from 'react'
import { subscribeLiveClock } from '../lib/live-clock'

/**
 * React state wrapper around the shared live clock. Prefer this for small or
 * infrequent panels; high-frequency surfaces such as working cards should use
 * useLiveDomClock so ticking does not trigger React commits.
 */
export function useLiveClock(enabled = true, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!enabled) return
    setNow(Date.now())
    return subscribeLiveClock(intervalMs, setNow)
  }, [enabled, intervalMs])

  return now
}
