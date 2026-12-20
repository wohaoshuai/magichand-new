import { describe, expect, it } from 'vitest'
import {
  BLOOM_SLOTS,
  SESSION_Y_GAP,
  ancestorsOf,
  descendantsOf,
  rankNodesByDistance,
  sessionPillY,
  slotFor,
} from '../src/lib/layout'

describe('session positions', () => {
  it('keeps existing trees stable as the forest grows', () => {
    expect([0, 1, 2, 3, 4, 5].map(sessionPillY)).toEqual([
      0,
      -SESSION_Y_GAP,
      SESSION_Y_GAP,
      -2 * SESSION_Y_GAP,
      2 * SESSION_Y_GAP,
      -3 * SESSION_Y_GAP,
    ])
    expect(sessionPillY(1)).toBe(sessionPillY(1))
  })
})

describe('bloom slots', () => {
  it('returns stable slots and keeps the first eleven plates apart', () => {
    expect(slotFor(0)).toEqual(BLOOM_SLOTS[0])
    for (let index = 0; index < 11; index += 1) {
      const a = slotFor(index)
      for (let other = index + 1; other < 11; other += 1) {
        const b = slotFor(other)
        const overlapX = Math.abs(a.x - b.x) < (a.w + b.w) / 2
        const overlapY = Math.abs(a.y - b.y) < (a.h + b.h) / 2
        expect(overlapX && overlapY, `${index} overlaps ${other}`).toBe(false)
      }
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
