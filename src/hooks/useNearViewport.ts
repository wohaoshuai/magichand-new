import { useEffect, useState, type RefObject } from 'react'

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

/** Local updates only: camera movement must not reconcile the entire layer. */
export function useNearViewport(ref: RefObject<Element | null>, enabled: boolean) {
  const [near, setNear] = useState(false)
  const observe = enabled && typeof IntersectionObserver !== 'undefined'
  useEffect(() => {
    if (observe && ref.current) return observeCard(ref.current, setNear)
  }, [observe, ref])
  return !observe || near
}
