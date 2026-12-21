import { describe, expect, it } from 'vitest'
import {
  BLOOM_DENSITY_MAX,
  BLOOM_DENSITY_MIN,
  BLOOM_DENSITY_STEP,
  clampBloomDensity,
} from '../src/lib/bloom-density'
import {
  BLOOM_MIN_CARD_HEIGHT,
  BLOOM_MIN_CARD_WIDTH,
  layoutBloomNodes,
  slotFor,
  type BloomPlacement,
} from '../src/lib/layout'

function chain(count: number): { id: string; parentId: string | null }[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `n${index}`,
    parentId: index === 0 ? null : `n${index - 1}`,
  }))
}

function overlaps(a: BloomPlacement, b: BloomPlacement): boolean {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 &&
    Math.abs(a.y - b.y) < (a.h + b.h) / 2
  )
}

function expectNoOverlap(placements: BloomPlacement[]) {
  for (let index = 0; index < placements.length; index += 1) {
    for (let other = index + 1; other < placements.length; other += 1) {
      expect(
        overlaps(placements[index], placements[other]),
        `${placements[index].id} overlaps ${placements[other].id}`,
      ).toBe(false)
    }
  }
}

function area(layout: ReturnType<typeof layoutBloomNodes>): number {
  return (
    (layout.bounds.maxX - layout.bounds.minX) *
    (layout.bounds.maxY - layout.bounds.minY)
  )
}

describe('flow density preference', () => {
  it('clamps the adjustable 50%-150% range and rounds to two decimals', () => {
    expect(BLOOM_DENSITY_MIN).toBe(0.5)
    expect(BLOOM_DENSITY_MAX).toBe(1.5)
    expect(BLOOM_DENSITY_STEP).toBe(0.05)
    expect(clampBloomDensity(0.2)).toBe(0.5)
    expect(clampBloomDensity(3)).toBe(1.5)
    expect(clampBloomDensity(1.23)).toBe(1.23)
    expect(clampBloomDensity(1.234)).toBe(1.23)
    expect(clampBloomDensity(Number.NaN)).toBe(1)
  })
})

describe('adjustable bloom density', () => {
  it('keeps the default cloud unchanged at 100%', () => {
    const nodes = chain(30)
    const layout = layoutBloomNodes(nodes)
    nodes.forEach((node, index) => {
      expect(layout.byId.get(node.id)).toMatchObject(slotFor(index))
    })
    expect(layoutBloomNodes(nodes, 1)).toEqual(layout)
  })

  it('spreads cards apart when density is reduced', () => {
    const nodes = chain(60)
    const normal = layoutBloomNodes(nodes, 1)
    const loose = layoutBloomNodes(nodes, 0.5)
    expect(area(loose)).toBeGreaterThan(area(normal))
    expect(loose.bounds.minX).toBeGreaterThanOrEqual(360)
    expectNoOverlap(loose.placements)
  })

  it('packs cards tighter when density is increased without overlapping', () => {
    const nodes = chain(135)
    const normal = layoutBloomNodes(nodes, 1)
    const dense = layoutBloomNodes(nodes, 1.5)
    expect(area(dense)).toBeLessThan(area(normal))
    expect(dense.bounds.maxX - dense.bounds.minX).toBeLessThan(
      normal.bounds.maxX - normal.bounds.minX,
    )
    expectNoOverlap(dense.placements)
  })

  it('keeps every density collision-free and cards at their minimum readable size', () => {
    for (const density of [0.5, 0.75, 1, 1.25, 1.5]) {
      const layout = layoutBloomNodes(chain(131), density)
      expectNoOverlap(layout.placements)
      layout.placements.forEach((placement) => {
        expect(placement.w).toBeGreaterThanOrEqual(BLOOM_MIN_CARD_WIDTH)
        expect(placement.h).toBeGreaterThanOrEqual(BLOOM_MIN_CARD_HEIGHT)
      })
    }
  })

  it('moves the hand-placed inner ring too, so small trees respond to density', () => {
    const small = layoutBloomNodes(chain(5), 1.5)
    expect(small.byId.get('n0')).not.toMatchObject(slotFor(0))
    expect(small.byId.get('n2')).not.toMatchObject(slotFor(2))
    expect(layoutBloomNodes(chain(5), 1)).toEqual(layoutBloomNodes(chain(5)))
  })

  it('keeps existing slots stable when another node arrives', () => {
    for (const density of [0.5, 1, 1.25, 1.5]) {
      const before = layoutBloomNodes(chain(40), density)
      const after = layoutBloomNodes(chain(41), density)
      for (const placement of before.placements) {
        expect(after.byId.get(placement.id)).toMatchObject({
          x: placement.x,
          y: placement.y,
          w: placement.w,
          h: placement.h,
        })
      }
    }
  })

  it('is deterministic, including for arbitrary density values', () => {
    expect(slotFor(30, 1.25)).toEqual(slotFor(30, 1.25))
    expect(slotFor(30, 0.6)).toEqual(slotFor(30, 0.6))
    expect(slotFor(30, Number.NaN)).toEqual(slotFor(30))
    expect(slotFor(30, 9)).toEqual(slotFor(30, BLOOM_DENSITY_MAX))
  })
})
