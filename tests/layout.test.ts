import { describe, expect, it } from 'vitest'
import {
  BLOOM_MIN_CARD_HEIGHT,
  BLOOM_MIN_CARD_WIDTH,
  BLOOM_SLOTS,
  SESSION_Y_GAP,
  ancestorsOf,
  descendantsOf,
  rankNodesByDistance,
  sessionPillY,
  slotFor,
  treeCameraY,
} from '../src/lib/layout'

describe('session positions', () => {
  it('keeps existing trees stable as the forest grows', () => {
    expect([0, 1, 2, 3, 4, 5].map((index) => sessionPillY(index))).toEqual([
      0,
      -SESSION_Y_GAP,
      SESSION_Y_GAP,
      -2 * SESSION_Y_GAP,
      2 * SESSION_Y_GAP,
      -3 * SESSION_Y_GAP,
    ])
    expect(sessionPillY(1)).toBe(sessionPillY(1))
    expect(sessionPillY(1, 2)).toBe(-2 * SESSION_Y_GAP)
  })
})

describe('bloom slots', () => {
  it('returns stable slots and keeps every bloom plate apart', () => {
    expect(slotFor(0)).toEqual(BLOOM_SLOTS[0])
    for (let index = 0; index < BLOOM_SLOTS.length; index += 1) {
      const a = slotFor(index)
      for (let other = index + 1; other < BLOOM_SLOTS.length; other += 1) {
        const b = slotFor(other)
        const overlapX = Math.abs(a.x - b.x) < (a.w + b.w) / 2
        const overlapY = Math.abs(a.y - b.y) < (a.h + b.h) / 2
        expect(overlapX && overlapY, `${index} overlaps ${other}`).toBe(false)
      }
    }
  })

  it('keeps every card wide enough for the working progress badge', () => {
    for (let index = 0; index < 120; index += 1) {
      expect(slotFor(index).w).toBeGreaterThanOrEqual(BLOOM_MIN_CARD_WIDTH)
    }
  })

  it('keeps every card tall enough for at least one line of the todo', () => {
    for (let index = 0; index < 120; index += 1) {
      expect(slotFor(index).h).toBeGreaterThanOrEqual(BLOOM_MIN_CARD_HEIGHT)
    }
  })

  it('invents a deterministic outer ring for very large forests', () => {
    expect(slotFor(20)).toEqual(slotFor(20))
    expect(slotFor(20)).not.toEqual(slotFor(21))
    expect(slotFor(20).x).not.toBe(BLOOM_SLOTS[0].x)
  })
})

describe('tree relationships', () => {
  const nodes = [
    { id: 'a', parentId: null },
    { id: 'b', parentId: 'a' },
    { id: 'c', parentId: 'b' },
    { id: 'd', parentId: 'a' },
    { id: 'e', parentId: null },
  ]

  it('finds descendants', () => {
    expect([...descendantsOf(nodes, 'a')].sort()).toEqual(['a', 'b', 'c', 'd'])
    expect([...descendantsOf(nodes, 'c')]).toEqual(['c'])
  })

  it('finds the ancestor chain', () => {
    expect([...ancestorsOf(nodes, 'c')].sort()).toEqual(['a', 'b', 'c'])
    expect([...ancestorsOf(nodes, 'e')]).toEqual(['e'])
  })

  it('ranks nodes by distance from the session origin', () => {
    const ranks = rankNodesByDistance(
      [{ id: 'near' }, { id: 'far' }],
      {
        near: { x: 20, y: 0 },
        far: { x: 200, y: 0 },
      },
      { x: 0, y: 0 },
    )
    expect(ranks).toEqual({ near: 0, far: 1 })
  })
})

describe('flow camera framing', () => {
  it('centres the tree inside the canvas below the top bar', () => {
    expect(treeCameraY(900, 0, 0)).toBeCloseTo(900 * 0.491, 6)
    // The usable height is 900 - 74; the origin moves down by the inset but
    // not by the full inset, so the tree stays centred in the visible area.
    expect(treeCameraY(900, 74, 0)).toBeCloseTo(74 + (900 - 74) * 0.491, 6)
    expect(treeCameraY(900, 74, 120)).toBeCloseTo(treeCameraY(900, 74, 0) - 120, 6)
  })

  it('never moves the tree above the top of the viewport', () => {
    expect(treeCameraY(768, 0, 0)).toBeGreaterThan(0)
    expect(treeCameraY(768, 2000, 0)).toBe(768)
  })
})
