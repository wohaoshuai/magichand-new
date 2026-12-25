import { afterEach, describe, expect, it, vi } from 'vitest'
import { subscribeLiveClock } from '../src/lib/live-clock'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function stubBrowserEnvironment() {
  const state = { hidden: false, panning: false, classes: new Set<string>() }
  vi.stubGlobal('document', {
    get hidden() {
      return state.hidden
    },
    querySelector: (selector: string) =>
      selector === '.node-archive.is-panning' && state.panning ? {} : null,
    documentElement: {
      classList: {
        contains: (name: string) => state.classes.has(name),
      },
    },
  })
  return state
}

describe('shared live clock', () => {
  it('shares one timer per interval and stops it after the last unsubscribe', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
    const slowA = vi.fn()
    const slowB = vi.fn()
    const fast = vi.fn()

    const offA = subscribeLiveClock(1000, slowA)
    const offB = subscribeLiveClock(1000, slowB)
    expect(vi.getTimerCount()).toBe(1)

    vi.advanceTimersByTime(1000)
    expect(slowA).toHaveBeenCalledTimes(1)
    expect(slowB).toHaveBeenCalledTimes(1)
    expect(slowA.mock.calls[0][0]).toBe(Date.parse('2026-01-01T00:00:01.000Z'))

    const offFast = subscribeLiveClock(500, fast)
    expect(vi.getTimerCount()).toBe(2)
    vi.advanceTimersByTime(500)
    expect(fast).toHaveBeenCalledTimes(1)
    expect(slowA).toHaveBeenCalledTimes(1)

    offA()
    offB()
    expect(vi.getTimerCount()).toBe(1)
    offFast()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('holds ticks while panning or typing, then catches up', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
    const env = stubBrowserEnvironment()
    const tick = vi.fn()
    const off = subscribeLiveClock(1000, tick)

    env.panning = true
    vi.advanceTimersByTime(2000)
    expect(tick).not.toHaveBeenCalled()

    env.panning = false
    env.classes.add('is-composer-focused')
    vi.advanceTimersByTime(1000)
    expect(tick).not.toHaveBeenCalled()

    env.classes.clear()
    env.classes.add('is-text-entry-focused')
    vi.advanceTimersByTime(1000)
    expect(tick).not.toHaveBeenCalled()

    env.classes.clear()
    env.hidden = true
    vi.advanceTimersByTime(1000)
    expect(tick).not.toHaveBeenCalled()

    env.hidden = false
    vi.advanceTimersByTime(1000)
    expect(tick).toHaveBeenCalledTimes(1)
    expect(tick.mock.calls[0][0]).toBe(Date.parse('2026-01-01T00:00:06.000Z'))
    off()
  })

  it('unsubscribes listeners independently for the same interval', () => {
    vi.useFakeTimers()
    const first = vi.fn()
    const second = vi.fn()
    const offFirst = subscribeLiveClock(1000, first)
    const offSecond = subscribeLiveClock(1000, second)
    offFirst()
    vi.advanceTimersByTime(1000)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    offSecond()
    expect(vi.getTimerCount()).toBe(0)
  })
})
