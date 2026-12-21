import { clamp } from './motion'

/**
 * Camera motion used when keyboard navigation moves focus between cards.
 *
 * The curve has a quick, immediate start so a key press feels responsive, then
 * decelerates into a long, soft landing (no abrupt stop or overshoot). Short
 * hops settle slightly faster than long jumps across the cloud.
 */
export const CARD_NAV_PAN_BEZIER = [0.24, 0.74, 0.24, 1] as const
export const CARD_NAV_PAN_EASE = `cubic-bezier(${CARD_NAV_PAN_BEZIER.join(', ')})`

export const CARD_NAV_PAN_MIN_MS = 200
export const CARD_NAV_PAN_MAX_MS = 360
const DURATION_BASE_MS = 180
const DURATION_DISTANCE_SCALE = 4.5
/** Typical pan distance used when a transform string cannot be measured. */
const FALLBACK_DISTANCE = 600

export interface CssTranslate {
  x: number
  y: number
}

/** Distance-adaptive duration: ~225ms for 100px, ~315ms for 900px. */
export function cardNavPanDuration(distance: number): number {
  const safeDistance = Number.isFinite(distance)
    ? Math.max(0, distance)
    : FALLBACK_DISTANCE
  return Math.round(
    clamp(
      DURATION_BASE_MS + Math.sqrt(safeDistance) * DURATION_DISTANCE_SCALE,
      CARD_NAV_PAN_MIN_MS,
      CARD_NAV_PAN_MAX_MS,
    ),
  )
}

function parseLength(value: string): number | null {
  const trimmed = value.trim()
  if (trimmed === '0') return 0
  if (!trimmed.endsWith('px')) return null
  const parsed = Number(trimmed.slice(0, -2))
  return Number.isFinite(parsed) ? parsed : null
}

/** Reads the 2D translation from CSS computed/inline transforms. */
export function parseCssTranslate(transform: string | null | undefined): CssTranslate | null {
  if (!transform) return null
  const value = transform.trim()
  if (value === 'none') return { x: 0, y: 0 }

  const open = value.indexOf('(')
  if (open <= 0 || !value.endsWith(')')) return null
  const fn = value.slice(0, open).trim()
  const rawArgs = value
    .slice(open + 1, -1)
    .split(',')
    .map((part) => part.trim())
  if (!rawArgs.length || rawArgs.some((part) => part.length === 0)) return null

  if (fn === 'translate3d' || fn === 'translate') {
    const lengths = rawArgs.map(parseLength)
    if (lengths.some((part): part is null => part === null)) return null
    if (fn === 'translate3d') {
      if (lengths.length < 2 || lengths.length > 3) return null
      return { x: lengths[0] as number, y: lengths[1] as number }
    }
    if (lengths.length > 2) return null
    return { x: lengths[0] as number, y: (lengths[1] ?? 0) as number }
  }

  if (fn === 'matrix' || fn === 'matrix3d') {
    const numbers = rawArgs.map(Number)
    if (numbers.some((part) => !Number.isFinite(part))) return null
    if (fn === 'matrix') {
      if (numbers.length !== 6) return null
      return { x: numbers[4], y: numbers[5] }
    }
    if (numbers.length !== 16) return null
    return { x: numbers[12], y: numbers[13] }
  }

  return null
}

/** Translation distance between two CSS transform strings, in pixels. */
export function cardNavPanDistance(
  from: string | null | undefined,
  to: string | null | undefined,
): number {
  const fromPoint = parseCssTranslate(from) ?? { x: 0, y: 0 }
  const toPoint = parseCssTranslate(to)
  if (!toPoint) return FALLBACK_DISTANCE
  return Math.hypot(toPoint.x - fromPoint.x, toPoint.y - fromPoint.y)
}
