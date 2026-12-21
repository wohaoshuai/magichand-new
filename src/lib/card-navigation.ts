/**
 * Spatial keyboard navigation between cards.
 *
 * Cards sit in an organic bloom cloud rather than a regular grid, so arrow-key
 * navigation cannot rely on row/column indices. Pick the nearest visible card
 * that lies ahead in the requested direction, preferring candidates that are
 * aligned with that axis over ones that are far off to the side.
 */
export type CardNavigationDirection = 'up' | 'down' | 'left' | 'right'

export interface CardNavigationPoint {
  id: string
  /** Center X in any one consistent coordinate space. */
  x: number
  /** Center Y in any one consistent coordinate space. */
  y: number
}

const KEY_DIRECTIONS: Record<string, CardNavigationDirection> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

/** Maps a keyboard event key to a navigation direction, or null. */
export function cardNavigationDirection(key: string): CardNavigationDirection | null {
  return KEY_DIRECTIONS[key] ?? null
}

/**
 * How strongly sideways displacement is penalised when comparing candidates.
 * A value above 1 keeps arrow keys moving in a mostly straight line while
 * still allowing diagonal moves when the cloud has no aligned neighbour.
 */
const LATERAL_WEIGHT = 1.6
/** Reject cards that are nearly perpendicular to the pressed arrow. */
const MAX_LATERAL_RATIO = 2.2
const MIN_FORWARD_DISTANCE = 2

function axisFor(direction: CardNavigationDirection): { x: number; y: number } {
  switch (direction) {
    case 'left':
      return { x: -1, y: 0 }
    case 'right':
      return { x: 1, y: 0 }
    case 'up':
      return { x: 0, y: -1 }
    case 'down':
      return { x: 0, y: 1 }
  }
}

/**
 * Picks the card the user most likely means when pressing an arrow key from
 * `current`. Returns null when no card lies ahead in that direction, so focus
 * stays put at the edge of the cloud instead of jumping backwards.
 */
export function pickCardInDirection(
  current: CardNavigationPoint,
  candidates: readonly CardNavigationPoint[],
  direction: CardNavigationDirection,
  minForwardDistance = MIN_FORWARD_DISTANCE,
): CardNavigationPoint | null {
  const axis = axisFor(direction)
  let best:
    | {
        candidate: CardNavigationPoint
        score: number
        lateral: number
        forward: number
        distance: number
      }
    | null = null

  for (const candidate of candidates) {
    if (candidate.id === current.id) continue
    const dx = candidate.x - current.x
    const dy = candidate.y - current.y
    const forward = dx * axis.x + dy * axis.y
    if (forward <= minForwardDistance) continue
    // Cross product magnitude: displacement perpendicular to the arrow axis.
    const lateral = Math.abs(dx * axis.y - dy * axis.x)
    if (lateral > forward * MAX_LATERAL_RATIO) continue
    const distance = Math.hypot(dx, dy)
    const score = Math.hypot(forward, lateral * LATERAL_WEIGHT)
    if (
      !best ||
      score < best.score - 1e-6 ||
      (Math.abs(score - best.score) <= 1e-6 &&
        (lateral < best.lateral - 1e-6 ||
          (Math.abs(lateral - best.lateral) <= 1e-6 &&
            (distance < best.distance - 1e-6 ||
              (Math.abs(distance - best.distance) <= 1e-6 &&
                candidate.id < best.candidate.id)))))
    ) {
      best = { candidate, score, lateral, forward, distance }
    }
  }

  return best?.candidate ?? null
}

/**
 * Chooses which card receives focus when arrow keys are pressed before any
 * card is focused. The tree's current (◆) card is the natural anchor; if it is
 * hidden, start from the top-left-most visible card.
 */
export function pickInitialCard(
  cards: readonly CardNavigationPoint[],
  preferredId?: string | null,
): CardNavigationPoint | null {
  if (!cards.length) return null
  if (preferredId) {
    const preferred = cards.find((card) => card.id === preferredId)
    if (preferred) return preferred
  }
  let first = cards[0]
  for (const card of cards.slice(1)) {
    if (
      card.y < first.y - 1e-6 ||
      (Math.abs(card.y - first.y) <= 1e-6 &&
        (card.x < first.x - 1e-6 ||
          (Math.abs(card.x - first.x) <= 1e-6 && card.id < first.id)))
    ) {
      first = card
    }
  }
  return first
}
