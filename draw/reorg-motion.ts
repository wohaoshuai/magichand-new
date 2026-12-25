/** Reorg (layout tidy / position update) motion constants and easing helpers. */

export const DRAW_REORG_MS = 560
export const DRAW_REORG_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

const ARCHIVE_EASE = [0.22, 1, 0.36, 1] as const

function cubicBezierAt(
  t: number,
  p1: number,
  p2: number,
): number {
  const inv = 1 - t
  return 3 * inv * inv * t * p1 + 3 * inv * t * t * p2 + t * t * t
}

function cubicBezierDerivative(
  t: number,
  p1: number,
  p2: number,
  p3: number,
): number {
  const inv = 1 - t
  return 3 * inv * inv * p1 + 6 * inv * t * (p2 - p1) + 3 * t * t * (p3 - p2)
}

/**
 * Solve the CSS cubic-bezier(x1, y1, x2, y2) timing function at progress x.
 * Matches the `--archive-ease` motion used across Magic Hand so DOM card
 * animations and JS-interpolated edge paths stay in sync.
 */
export function cubicBezierY(
  x: number,
  curve: readonly [number, number, number, number] = ARCHIVE_EASE,
): number {
  const [x1, y1, x2, y2] = curve
  if (x <= 0) return 0
  if (x >= 1) return 1
  let t = x
  for (let i = 0; i < 8; i += 1) {
    const error = cubicBezierAt(t, x1, x2) - x
    if (Math.abs(error) < 1e-5) break
    const slope = cubicBezierDerivative(t, x1, x2, 1)
    if (Math.abs(slope) < 1e-6) break
    t -= error / slope
  }
  // Bisection fallback for extreme control points.
  if (t < 0 || t > 1) {
    let low = 0
    let high = 1
    t = x
    for (let i = 0; i < 20; i += 1) {
      const value = cubicBezierAt(t, x1, x2)
      if (Math.abs(value - x) < 1e-5) break
      if (value < x) low = t
      else high = t
      t = (low + high) / 2
    }
  }
  return cubicBezierAt(t, y1, y2)
}

/** Eased progress (0..1) for the reorg card/edge transition. */
export function reorgEase(progress: number): number {
  return cubicBezierY(progress)
}

export function easeValue(from: number, to: number, eased: number): number {
  return from + (to - from) * eased
}
