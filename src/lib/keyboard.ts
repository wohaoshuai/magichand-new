/**
 * On-screen keyboard helpers for iPad / iPhone / Android browsers.
 *
 * Browsers differ in how a keyboard affects the viewport: some shrink only the
 * visual viewport, Safari may also pan the page and shrink `window.innerHeight`.
 * We keep the layout viewport measured before the keyboard appeared and only
 * move the composer above the covered area, so the tree itself never jumps.
 */

export interface VisualViewportMetrics {
  height: number
  offsetTop: number
  offsetLeft?: number
  scale: number
}

export interface KeyboardReading {
  open: boolean
  /** Height, in CSS px, covered at the bottom of the layout viewport. */
  inset: number
}

export const KEYBOARD_MIN_INSET = 80

/**
 * Read whether an on-screen keyboard covers the bottom of the layout viewport.
 *
 * A zoomed page (pinch-zoom) is left alone: the reduced visual viewport is the
 * person looking closer, not a keyboard. `offsetTop` is deliberately ignored:
 * once Safari pans the page to a focused field, `visualViewport.height` is
 * still only the part left above the keyboard.
 */
export function readKeyboard(
  layoutHeight: number,
  viewport: VisualViewportMetrics | null | undefined,
): KeyboardReading {
  if (!viewport || !Number.isFinite(layoutHeight) || !Number.isFinite(viewport.height)) {
    return { open: false, inset: 0 }
  }
  const scale = Number.isFinite(viewport.scale) ? viewport.scale : 1
  if (Math.abs(scale - 1) >= 0.01) return { open: false, inset: 0 }
  const inset = Math.max(0, Math.round(layoutHeight - viewport.height))
  if (inset <= KEYBOARD_MIN_INSET) return { open: false, inset: 0 }
  return { open: true, inset }
}

/**
 * iOS / iPadOS WebKit: an iPhone, iPad or iPod user agent, or iPadOS naming
 * itself a Mac while reporting touch points. Android and desktop Macs never
 * match.
 */
export function isIOSWebKit(nav: {
  userAgent?: string
  platform?: string
  maxTouchPoints?: number
}): boolean {
  const userAgent = nav.userAgent ?? ''
  if (/\b(iPhone|iPad|iPod)\b/.test(userAgent)) return true
  return nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1
}
