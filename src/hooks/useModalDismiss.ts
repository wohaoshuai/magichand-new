import { useCallback, useEffect, useRef, useState } from 'react'

/** Matches the closing transition for modal cards and their buttons. */
export const MODAL_CLOSE_MS = 180

/**
 * Plays a short closing transition before reporting a modal as closed.
 * Repeated clicks/Escape presses while closing are ignored, and an external
 * unmount cancels the pending callback.
 */
export function useModalDismiss(onClose: () => void, delay = MODAL_CLOSE_MS) {
  const [closing, setClosing] = useState(false)
  const closingRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const requestClose = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    setClosing(true)
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const wait = reduced ? 0 : delay
    timerRef.current = window.setTimeout(() => {
      closingRef.current = false
      timerRef.current = null
      onCloseRef.current()
    }, wait)
  }, [delay])

  return { closing, requestClose }
}
