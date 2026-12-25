import { expect, it, vi } from 'vitest'
import { observeCard } from '../src/hooks/useNearViewport'

it('shares a buffered observer, routes only changed cards and drops detached targets', () => {
  const observe = vi.fn()
  const unobserve = vi.fn()
  const disconnect = vi.fn()
  type Entry = Pick<IntersectionObserverEntry, 'target' | 'isIntersecting'>
  const observers: Array<(entries: Entry[]) => void> = []
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: Entry[]) => void, options: IntersectionObserverInit) {
      expect(parseInt(options.rootMargin ?? '0')).toBeGreaterThan(0)
      observers.push(callback)
    }
    observe = observe
    unobserve = unobserve
    disconnect = disconnect
  })
  const cards = Array.from({ length: 360 }, () => ({ target: {} as Element, notify: vi.fn() }))
  const cleanups: Array<() => void> = []
  try {
    for (const card of cards) cleanups.push(observeCard(card.target, card.notify))
    expect(observers).toHaveLength(1)
    expect(observe).toHaveBeenCalledTimes(360)
    const last = cards[359]
    observers[0]([{ target: last.target, isIntersecting: true }])
    expect(last.notify).toHaveBeenCalledWith(true)
    expect(cards[0].notify).not.toHaveBeenCalled()
    cleanups.pop()?.()
    expect(unobserve).toHaveBeenCalledWith(last.target)
    expect(disconnect).not.toHaveBeenCalled()
    observers[0]([{ target: last.target, isIntersecting: false }])
    expect(last.notify).toHaveBeenCalledTimes(1)
  } finally {
    cleanups.forEach((cleanup) => cleanup())
    vi.unstubAllGlobals()
  }
  expect(disconnect).toHaveBeenCalledOnce()
})
