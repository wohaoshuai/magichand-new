import { useEffect, useRef, useState, type RefObject } from 'react'

// One observer for all Flow cards, including during overlapping tree switches.
// Watch the full-size anchor, not the zero-size positioned .bloom-node.
const listeners = new Map<Element, (visible: boolean) => void>()
let observer: IntersectionObserver | undefined

export function observeCard(element: Element, notify: (visible: boolean) => void) {
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting)
  }, { rootMargin: '480px' })
  listeners.set(element, notify)
  observer.observe(element)
  return () => {
    observer?.unobserve(element)
    listeners.delete(element)
    if (!listeners.size) {
      observer?.disconnect()
      observer = undefined
    }
  }
}

/**
 * Local updates only: camera movement must not reconcile the entire layer.
 * `refreshKey` changes when a filter/subtree focus compacts the layout; cards
 * can move into view while their `content-visibility: auto` wrapper is skipped,
 * so re-observe to avoid leaving the newly visible card's summary blank.
 */
export function useNearViewport(
  ref: RefObject<Element | null>,
  enabled: boolean,
  refreshKey?: string | number,
) {
  const [near, setNear] = useState(false)
  const supported = typeof IntersectionObserver !== 'undefined'
  // Keep observing once deferral has been used, even while `enabled` forces
  // summaries immediately. That way `near` is already accurate when deferred
  // rendering resumes (for example after a focus transition settles). Trees
  // that never defer summaries skip the observer entirely.
  const everObservedRef = useRef(false)
  if (enabled) everObservedRef.current = true
  const shouldObserve = supported && everObservedRef.current
  useEffect(() => {
    if (shouldObserve && ref.current) return observeCard(ref.current, setNear)
  }, [shouldObserve, ref, refreshKey])
  return !enabled || !supported || near
}
