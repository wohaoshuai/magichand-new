/**
 * Shared non-React clock for live timing text.
 *
 * One interval per request interval feeds every subscriber, so working cards
 * can refresh their timing text directly through DOM refs without scheduling
 * a React state update every second. Ticks are held while the canvas is being
 * panned or while the user is typing in a text field, then catch up on the
 * next tick after the interaction settles.
 */
export type LiveClockListener = (now: number) => void

interface SharedClock {
  listeners: Set<LiveClockListener>
  timer: ReturnType<typeof setInterval> | null
}

const clocks = new Map<number, SharedClock>()
const PAN_SELECTOR = '.node-archive.is-panning'

function shouldHoldTicks(): boolean {
  if (typeof document === 'undefined') return false
  if (document.hidden) return true
  if (document.querySelector(PAN_SELECTOR)) return true
  const root = document.documentElement
  return root.classList.contains('is-composer-focused') || root.classList.contains('is-text-entry-focused')
}

export function subscribeLiveClock(
  intervalMs: number,
  listener: LiveClockListener,
): () => void {
  let clock = clocks.get(intervalMs)
  if (!clock) {
    clock = { listeners: new Set(), timer: null }
    clocks.set(intervalMs, clock)
  }
  clock.listeners.add(listener)
  if (clock.timer === null) {
    clock.timer = globalThis.setInterval(() => {
      if (shouldHoldTicks()) return
      const now = Date.now()
      for (const notify of clock!.listeners) notify(now)
    }, intervalMs)
  }
  return () => {
    const current = clocks.get(intervalMs)
    if (!current) return
    current.listeners.delete(listener)
    if (current.listeners.size === 0 && current.timer !== null) {
      globalThis.clearInterval(current.timer)
      current.timer = null
      clocks.delete(intervalMs)
    }
  }
}
