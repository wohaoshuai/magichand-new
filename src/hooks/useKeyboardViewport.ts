import { useSyncExternalStore } from 'react'
import { isIOSWebKit, readKeyboard } from '../lib/keyboard'

export interface KeyboardViewportState {
  /** Stable layout viewport width (updated on real resizes / rotation). */
  width: number
  /** Stable layout viewport height; ignores the keyboard's height reduction. */
  height: number
  /** Height covered by the keyboard, for lifting the composer only. */
  inset: number
  open: boolean
}

const FALLBACK: KeyboardViewportState = { width: 1440, height: 900, inset: 0, open: false }
const FALLBACK_VIEWPORT = { width: 1440, height: 900 }

let snapshot: KeyboardViewportState = FALLBACK
let baseline = { ...FALLBACK_VIEWPORT }
let pinned = false
let started = false
let frame: number | null = null
let teardown: (() => void) | null = null
const listeners = new Set<() => void>()

function readLayoutViewport(): { width: number; height: number } {
  if (typeof window === 'undefined') return { ...FALLBACK_VIEWPORT }
  const root = document.documentElement
  return {
    width: window.innerWidth || root.clientWidth || FALLBACK.width,
    height: root.clientHeight || window.innerHeight || FALLBACK.height,
  }
}

function clearRootKeyboard() {
  const root = document.documentElement
  delete root.dataset.keyboardOpen
  delete root.dataset.keyboardPin
  root.style.removeProperty('--keyboard-vvh')
}

function compute() {
  if (typeof window === 'undefined') return
  const root = document.documentElement
  const vv = window.visualViewport
  let raw = readLayoutViewport()

  if (!pinned) {
    baseline = raw
  } else if (raw.width !== baseline.width) {
    // Rotation while the keyboard is up: drop the pin long enough to measure
    // the new full layout height, then re-evaluate with the current keyboard.
    clearRootKeyboard()
    raw = readLayoutViewport()
    baseline = raw
  }

  const reading = readKeyboard(
    baseline.height,
    vv ? { height: vv.height, offsetTop: vv.offsetTop, scale: vv.scale } : null,
  )

  const resetPan = () => {
    if (
      window.scrollX !== 0 ||
      window.scrollY !== 0 ||
      (vv && (vv.offsetTop !== 0 || vv.offsetLeft !== 0))
    ) {
      window.scrollTo(0, 0)
    }
  }

  if (reading.open) {
    const ios = isIOSWebKit(typeof navigator === 'undefined' ? {} : navigator)
    pinned = true
    // Every platform: shrink the app shell to the visible height so the
    // composer (absolute inside it) sits right above the keyboard, while the
    // tree keeps its pre-keyboard layout viewport and does not move.
    root.dataset.keyboardOpen = ''
    if (ios) {
      // iOS: also pin the document to the visible height so Safari has nothing
      // to pan while the keyboard is up.
      root.dataset.keyboardPin = ''
    } else {
      delete root.dataset.keyboardPin
    }
    root.style.setProperty('--keyboard-vvh', `${Math.max(0, Math.round(vv?.height ?? baseline.height))}px`)
    if (ios) resetPan()
  } else if (pinned) {
    clearRootKeyboard()
    pinned = false
    // Clear any pan Safari applied while the keyboard was up, including its
    // occasional leftover offset after dismissal.
    resetPan()
    baseline = readLayoutViewport()
  }

  const next: KeyboardViewportState = {
    width: baseline.width,
    height: baseline.height,
    inset: reading.open ? reading.inset : 0,
    open: reading.open,
  }
  if (
    next.width !== snapshot.width ||
    next.height !== snapshot.height ||
    next.inset !== snapshot.inset ||
    next.open !== snapshot.open
  ) {
    snapshot = next
    for (const listener of listeners) listener()
  }
}

function schedule() {
  if (frame !== null) return
  frame = requestAnimationFrame(() => {
    frame = null
    compute()
  })
}

function start() {
  if (started || typeof window === 'undefined') return
  started = true
  compute()
  const vv = window.visualViewport
  window.addEventListener('resize', schedule)
  window.addEventListener('orientationchange', schedule)
  window.addEventListener('scroll', schedule, { passive: true })
  document.addEventListener('visibilitychange', schedule)
  vv?.addEventListener('resize', schedule)
  vv?.addEventListener('scroll', schedule)
  teardown = () => {
    window.removeEventListener('resize', schedule)
    window.removeEventListener('orientationchange', schedule)
    window.removeEventListener('scroll', schedule)
    document.removeEventListener('visibilitychange', schedule)
    vv?.removeEventListener('resize', schedule)
    vv?.removeEventListener('scroll', schedule)
    if (frame !== null) {
      cancelAnimationFrame(frame)
      frame = null
    }
    if (pinned) {
      clearRootKeyboard()
      pinned = false
    }
    started = false
    teardown = null
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  start()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) teardown?.()
  }
}

function getSnapshot(): KeyboardViewportState {
  return snapshot
}

function getServerSnapshot(): KeyboardViewportState {
  return FALLBACK
}

export function useKeyboardViewport(): KeyboardViewportState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

export function useKeyboardInset(): number {
  return useKeyboardViewport().inset
}
