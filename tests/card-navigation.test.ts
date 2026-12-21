import { describe, expect, it } from 'vitest'
import {
  cardNavigationDirection,
  pickCardInDirection,
  pickInitialCard,
  type CardNavigationPoint,
} from '../src/lib/card-navigation'
import { layoutBloomNodes } from '../src/lib/layout'
import { panToRevealTarget } from '../src/lib/locate'

const point = (id: string, x: number, y: number): CardNavigationPoint => ({ id, x, y })

const grid = [
  point('top-left', 0, 0),
  point('top', 100, 0),
  point('top-right', 200, 0),
  point('left', 0, 100),
  point('center', 100, 100),
  point('right', 200, 100),
  point('bottom-left', 0, 200),
  point('bottom', 100, 200),
  point('bottom-right', 200, 200),
]
const center = grid[4]

describe('cardNavigationDirection', () => {
  it('maps the four arrow keys and ignores other keys', () => {
    expect(cardNavigationDirection('ArrowUp')).toBe('up')
    expect(cardNavigationDirection('ArrowDown')).toBe('down')
    expect(cardNavigationDirection('ArrowLeft')).toBe('left')
    expect(cardNavigationDirection('ArrowRight')).toBe('right')
    expect(cardNavigationDirection('Enter')).toBeNull()
    expect(cardNavigationDirection('Tab')).toBeNull()
  })
})

describe('pickCardInDirection', () => {
  it('moves to the adjacent card in each cardinal direction', () => {
    expect(pickCardInDirection(center, grid, 'up')?.id).toBe('top')
    expect(pickCardInDirection(center, grid, 'down')?.id).toBe('bottom')
    expect(pickCardInDirection(center, grid, 'left')?.id).toBe('left')
    expect(pickCardInDirection(center, grid, 'right')?.id).toBe('right')
  })

  it('prefers an aligned neighbour over a similar-distance diagonal one', () => {
    const candidates = [point('diagonal', 240, 40), point('straight', 260, 100)]
    expect(pickCardInDirection(center, candidates, 'right')?.id).toBe('straight')
  })

  it('does not jump to a card that is almost directly above or below', () => {
    const candidates = [point('far-above', 30, -500)]
    expect(pickCardInDirection(center, candidates, 'right')).toBeNull()
  })

  it('still moves diagonally when the cloud has no straight neighbour', () => {
    const candidates = [point('up-right', 180, 30), point('behind', 0, 100)]
    expect(pickCardInDirection(center, candidates, 'right')?.id).toBe('up-right')
  })

  it('stays put at the edge instead of wrapping or jumping backwards', () => {
    expect(pickCardInDirection(grid[2], grid, 'right')).toBeNull()
    expect(pickCardInDirection(grid[2], grid, 'up')).toBeNull()
    expect(pickCardInDirection(center, [point('barely-left', 99, 100)], 'left')).toBeNull()
  })

  it('ignores the current card itself', () => {
    expect(pickCardInDirection(center, [center], 'right')).toBeNull()
  })

  it('navigates the irregular bloom cloud spatially', () => {
    const layout = layoutBloomNodes([
      { id: 'slot-0', parentId: null },
      { id: 'slot-1', parentId: null },
      { id: 'slot-2', parentId: null },
      { id: 'slot-3', parentId: null },
      { id: 'slot-4', parentId: null },
      { id: 'slot-5', parentId: null },
      { id: 'slot-6', parentId: null },
      { id: 'slot-7', parentId: null },
      { id: 'slot-8', parentId: null },
      { id: 'slot-9', parentId: null },
    ])
    const points = layout.placements.map((placement) =>
      point(placement.id, placement.x, placement.y),
    )
    const slot0 = points.find((item) => item.id === 'slot-0')!
    const slot3 = points.find((item) => item.id === 'slot-3')!
    // Slot 3 is the closest card below slot 0 in the cloud.
    expect(pickCardInDirection(slot0, points, 'down')?.id).toBe(slot3.id)
    // There is no card to the left of the first slot.
    expect(pickCardInDirection(slot0, points, 'left')).toBeNull()
  })
})

describe('pickInitialCard', () => {
  it('prefers the tree current node when it is visible', () => {
    expect(pickInitialCard(grid, 'right')?.id).toBe('right')
  })

  it('falls back to the top-left-most visible card', () => {
    expect(pickInitialCard(grid, 'missing')?.id).toBe('top-left')
    expect(pickInitialCard([point('b', 50, 20), point('a', 10, 20)], null)?.id).toBe('a')
    expect(pickInitialCard([], 'right')).toBeNull()
  })
})

describe('panToRevealTarget', () => {
  const base = {
    cameraX: 0,
    cameraY: 0,
    viewportWidth: 1000,
    viewportHeight: 800,
    topInset: 60,
    bottomInset: 100,
    margin: 20,
    panLimitX: 2000,
    panLimitY: 2000,
    maxPositivePan: 600,
    maxPositivePanY: 600,
    cardWidth: 100,
    cardHeight: 80,
    currentPan: { x: 0, y: 0 },
  }

  it('leaves the camera alone when the card is fully in the safe area', () => {
    expect(
      panToRevealTarget({ ...base, targetX: 500, targetY: 400 }),
    ).toEqual({ x: 0, y: 0 })
  })

  it('pans just enough to reveal a card past the right or left edge', () => {
    // Safe horizontal range is 20..980; card spans 1450..1550.
    expect(panToRevealTarget({ ...base, targetX: 1500, targetY: 400 }).x).toBe(-570)
    // Card spans -80..20, so move it right until its left edge clears x=20.
    expect(panToRevealTarget({ ...base, targetX: -30, targetY: 400 }).x).toBe(100)
  })

  it('keeps cards below the top bar and above the composer', () => {
    // Safe vertical range is 80..680.
    expect(panToRevealTarget({ ...base, targetX: 500, targetY: 80 }).y).toBe(40)
    expect(panToRevealTarget({ ...base, targetX: 500, targetY: 700 }).y).toBe(-60)
  })

  it('centers cards larger than the safe area', () => {
    const pan = panToRevealTarget({
      ...base,
      targetX: 500,
      targetY: 400,
      cardWidth: 100,
      cardHeight: 700,
    })
    const safeCenterY = (80 + 680) / 2
    // Card center lands on the middle of the safe vertical area.
    expect(pan.y + 400).toBe(safeCenterY)
  })

  it('respects pan limits and the existing camera offset', () => {
    const pan = panToRevealTarget({
      ...base,
      cameraX: -304,
      cameraY: 200,
      targetX: 5000,
      targetY: 400,
      panLimitX: 300,
    })
    expect(pan.x).toBe(-300)
    const farLeft = panToRevealTarget({
      ...base,
      targetX: -5000,
      targetY: 400,
      maxPositivePan: 120,
    })
    expect(farLeft.x).toBe(120)
  })
})
