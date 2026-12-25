import { useEffect, useRef } from 'react'
import { subscribeLiveClock } from '../lib/live-clock'

/**
 * Subscribe to the shared live clock and write timing updates directly to DOM
 * nodes through refs, without scheduling React state updates. The callback
 * runs once on mount and on every clock tick while enabled.
 */
export function useLiveDomClock(
  onTick: (now: number) => void,
  intervalMs = 1000,
  enabled = true,
): void {
  const callbackRef = useRef(onTick)
  callbackRef.current = onTick

  useEffect(() => {
    if (!enabled) return
    const tick = (now: number) => callbackRef.current(now)
    tick(Date.now())
    return subscribeLiveClock(intervalMs, tick)
  }, [enabled, intervalMs])
}
