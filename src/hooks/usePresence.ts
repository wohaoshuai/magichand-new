import { useEffect, useState } from 'react'

/**
 * Keeps a conditionally rendered element mounted for a short exit transition.
 * `closing` is true while the element is fading out after `open` became false.
 */
export function usePresence(open: boolean, duration = 160) {
  const [mounted, setMounted] = useState(open)

  useEffect(() => {
    let timer: number | undefined
    if (open) {
      setMounted(true)
      return
    }
    if (mounted) {
      timer = window.setTimeout(() => setMounted(false), duration)
    }
    return () => {
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [duration, mounted, open])

  return { mounted, closing: mounted && !open }
}
