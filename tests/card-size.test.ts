import { describe, expect, it } from 'vitest'
import {
  CARD_HEIGHT_MAX,
  CARD_HEIGHT_MIN,
  CARD_WIDTH_MAX,
  CARD_WIDTH_MIN,
  DEFAULT_CARD_SIZE_RANGE,
  clampCardHeight,
  clampCardWidth,
  normalizeCardSizeRange,
  parseCardSizeRange,
  withCardMaxHeight,
  withCardMaxWidth,
  withCardMinHeight,
  withCardMinWidth,
  type CardSizeRange,
} from '../src/lib/card-size'
import {
  BLOOM_MIN_CARD_HEIGHT,
  BLOOM_MIN_CARD_WIDTH,
  BLOOM_SLOTS,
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

describe('runtime card size range preference', () => {
  it('defaults to the historical 173px–211px width and 120px–152px height ranges', () => {
    expect(DEFAULT_CARD_SIZE_RANGE).toEqual({
      minWidth: 173,
      maxWidth: 211,
      minHeight: 120,
      maxHeight: 152,
    })
    expect(CARD_WIDTH_MIN).toBe(100)
    expect(CARD_WIDTH_MAX).toBe(360)
    expect(CARD_HEIGHT_MIN).toBe(80)
    expect(CARD_HEIGHT_MAX).toBe(360)
    expect(normalizeCardSizeRange(DEFAULT_CARD_SIZE_RANGE)).toEqual(
      DEFAULT_CARD_SIZE_RANGE,
    )
  })

  it('clamps, rounds and orders persisted values safely', () => {
    expect(clampCardWidth(80, 173)).toBe(CARD_WIDTH_MIN)
    expect(clampCardWidth(900, 173)).toBe(CARD_WIDTH_MAX)
    expect(clampCardWidth(199.6, 173)).toBe(200)
    expect(clampCardWidth(Number.NaN, 211)).toBe(211)
    expect(clampCardHeight(20, 120)).toBe(CARD_HEIGHT_MIN)
    expect(clampCardHeight(900, 120)).toBe(CARD_HEIGHT_MAX)
    expect(clampCardHeight(130.6, 120)).toBe(131)
    expect(clampCardHeight(Number.NaN, 152)).toBe(152)
    expect(
      normalizeCardSizeRange({
        minWidth: 280,
        maxWidth: 160,
        minHeight: 240,
        maxHeight: 100,
      }),
    ).toEqual({
      minWidth: 160,
      maxWidth: 280,
      minHeight: 100,
      maxHeight: 240,
    })
    expect(normalizeCardSizeRange({ minWidth: 190, maxWidth: 260 })).toEqual({
      minWidth: 190,
      maxWidth: 260,
      minHeight: 120,
      maxHeight: 152,
    })
    expect(normalizeCardSizeRange(null)).toEqual(DEFAULT_CARD_SIZE_RANGE)
    expect(parseCardSizeRange('not json')).toEqual(DEFAULT_CARD_SIZE_RANGE)
    expect(parseCardSizeRange('{"minWidth":190,"maxWidth":260}')).toEqual({
      minWidth: 190,
      maxWidth: 260,
      minHeight: 120,
      maxHeight: 152,
    })
    expect(
      parseCardSizeRange(
        '{"minWidth":190,"maxWidth":260,"minHeight":90,"maxHeight":210}',
      ),
    ).toEqual({
      minWidth: 190,
      maxWidth: 260,
      minHeight: 90,
      maxHeight: 210,
    })
    expect(
      parseCardSizeRange(
        '{"minWidth":190,"maxWidth":260,"minHeight":"90","maxHeight":210}',
      ),
    ).toEqual({
      minWidth: 190,
      maxWidth: 260,
      minHeight: 120,
      maxHeight: 210,
    })
    expect(parseCardSizeRange('{"minWidth":"190","maxWidth":260}')).toEqual(
      DEFAULT_CARD_SIZE_RANGE,
    )
  })

  it('carries the other bound along when min and max cross', () => {
    const start: CardSizeRange = { ...DEFAULT_CARD_SIZE_RANGE }
    expect(withCardMinWidth(start, 240)).toEqual({
      minWidth: 240,
      maxWidth: 240,
      minHeight: 120,
      maxHeight: 152,
    })
    expect(withCardMinWidth(start, 999)).toEqual({
      minWidth: CARD_WIDTH_MAX,
      maxWidth: CARD_WIDTH_MAX,
      minHeight: 120,
      maxHeight: 152,
    })
    expect(withCardMaxWidth(start, 160)).toEqual({
      minWidth: 160,
      maxWidth: 160,
      minHeight: 120,
      maxHeight: 152,
    })
    expect(withCardMaxWidth(start, 10)).toEqual({
      minWidth: CARD_WIDTH_MIN,
      maxWidth: CARD_WIDTH_MIN,
      minHeight: 120,
      maxHeight: 152,
    })
    expect(withCardMinWidth(start, 180)).toEqual({
      minWidth: 180,
      maxWidth: 211,
      minHeight: 120,
      maxHeight: 152,
    })
    expect(withCardMaxWidth(start, 260)).toEqual({
      minWidth: 173,
      maxWidth: 260,
      minHeight: 120,
      maxHeight: 152,
    })
    expect(withCardMinHeight(start, 200)).toEqual({
      minWidth: 173,
      maxWidth: 211,
      minHeight: 200,
      maxHeight: 200,
    })
    expect(withCardMinHeight(start, 999)).toEqual({
      minWidth: 173,
      maxWidth: 211,
      minHeight: CARD_HEIGHT_MAX,
      maxHeight: CARD_HEIGHT_MAX,
    })
    expect(withCardMaxHeight(start, 100)).toEqual({
      minWidth: 173,
      maxWidth: 211,
      minHeight: 100,
      maxHeight: 100,
    })
    expect(withCardMaxHeight(start, 10)).toEqual({
      minWidth: 173,
      maxWidth: 211,
      minHeight: CARD_HEIGHT_MIN,
      maxHeight: CARD_HEIGHT_MIN,
    })
    expect(withCardMinHeight(start, 140)).toEqual({
      minWidth: 173,
      maxWidth: 211,
      minHeight: 140,
      maxHeight: 152,
    })
    expect(withCardMaxHeight(start, 200)).toEqual({
      minWidth: 173,
      maxWidth: 211,
      minHeight: 120,
      maxHeight: 200,
    })
  })

  it('keeps height bounds when width bounds change and vice versa', () => {
    const custom: CardSizeRange = {
      minWidth: 173,
      maxWidth: 211,
      minHeight: 90,
      maxHeight: 300,
    }
    expect(withCardMinWidth(custom, 200)).toEqual({
      minWidth: 200,
      maxWidth: 211,
      minHeight: 90,
      maxHeight: 300,
    })
    expect(withCardMaxWidth(custom, 180)).toEqual({
      minWidth: 173,
      maxWidth: 180,
      minHeight: 90,
      maxHeight: 300,
    })
    expect(withCardMinHeight(custom, 240)).toEqual({
      minWidth: 173,
      maxWidth: 211,
      minHeight: 240,
      maxHeight: 300,
    })
    expect(withCardMaxHeight(custom, 100)).toEqual({
      minWidth: 173,
      maxWidth: 211,
      minHeight: 90,
      maxHeight: 100,
    })
  })
})

describe('adjustable bloom card sizes', () => {
  it('leaves the default cloud exactly unchanged', () => {
    const nodes = chain(45)
    const layout = layoutBloomNodes(nodes)
    expect(layoutBloomNodes(nodes, 1, DEFAULT_CARD_SIZE_RANGE)).toEqual(layout)
    nodes.forEach((node, index) => {
      expect(layout.byId.get(node.id)).toMatchObject(slotFor(index))
    })
    expect(slotFor(0)).toMatchObject(BLOOM_SLOTS[0])
    expect(slotFor(0).w).toBeGreaterThanOrEqual(BLOOM_MIN_CARD_WIDTH)
    expect(slotFor(0).h).toBeGreaterThanOrEqual(BLOOM_MIN_CARD_HEIGHT)
  })

  it('remaps card widths and heights independently between their bounds', () => {
    const range = {
      minWidth: 160,
      maxWidth: 280,
      minHeight: 100,
      maxHeight: 220,
    }
    const layout = layoutBloomNodes(chain(60), 1, range)
    const widths = layout.placements.map((placement) => placement.w)
    const heights = layout.placements.map((placement) => placement.h)
    expect(Math.min(...widths)).toBe(range.minWidth)
    expect(Math.max(...widths)).toBe(range.maxWidth)
    expect(Math.min(...heights)).toBe(range.minHeight)
    expect(Math.max(...heights)).toBe(range.maxHeight)
    layout.placements.forEach((placement) => {
      expect(placement.w).toBeGreaterThanOrEqual(range.minWidth)
      expect(placement.w).toBeLessThanOrEqual(range.maxWidth)
      expect(placement.h).toBeGreaterThanOrEqual(range.minHeight)
      expect(placement.h).toBeLessThanOrEqual(range.maxHeight)
    })
    // Shape 0 keeps its relative position within each dimension separately
    // instead of stretching proportionally with its width.
    const first = layout.byId.get('n0')!
    expect(first.w).toBe(
      Math.round(160 + ((182 - 173) / (211 - 173)) * (280 - 160)),
    )
    expect(first.h).toBe(
      Math.round(100 + ((134 - 120) / (152 - 120)) * (220 - 100)),
    )
  })

  it('supports changing only the height range without altering widths', () => {
    const range = {
      minWidth: 173,
      maxWidth: 211,
      minHeight: 90,
      maxHeight: 260,
    }
    const layout = layoutBloomNodes(chain(40), 1, range)
    layout.placements.forEach((placement, index) => {
      const base = BLOOM_SLOTS[index % BLOOM_SLOTS.length]
      expect(placement.w).toBe(base.w)
    })
    const heights = layout.placements.map((placement) => placement.h)
    expect(Math.min(...heights)).toBe(range.minHeight)
    expect(Math.max(...heights)).toBe(range.maxHeight)
  })

  it('supports equal min and max for uniform-sized cards', () => {
    const sizes: [number, number][] = [
      [100, 80],
      [140, 120],
      [173, 152],
      [240, 200],
      [300, 100],
      [360, 360],
    ]
    for (const [width, height] of sizes) {
      const layout = layoutBloomNodes(chain(50), 1, {
        minWidth: width,
        maxWidth: width,
        minHeight: height,
        maxHeight: height,
      })
      layout.placements.forEach((placement) => {
        expect(placement.w).toBe(width)
        expect(placement.h).toBe(height)
      })
      expectNoOverlap(layout.placements)
    }
  })

  it('keeps every size and density combination collision-free', () => {
    const ranges = [
      { minWidth: 100, maxWidth: 100, minHeight: 80, maxHeight: 80 },
      { minWidth: 140, maxWidth: 140, minHeight: 120, maxHeight: 120 },
      { minWidth: 150, maxWidth: 280, minHeight: 100, maxHeight: 220 },
      { minWidth: 173, maxWidth: 211, minHeight: 120, maxHeight: 152 },
      { minWidth: 250, maxWidth: 300, minHeight: 180, maxHeight: 320 },
      { minWidth: 100, maxWidth: 360, minHeight: 80, maxHeight: 360 },
      { minWidth: 140, maxWidth: 360, minHeight: 120, maxHeight: 152 },
      { minWidth: 173, maxWidth: 211, minHeight: 80, maxHeight: 360 },
    ]
    for (const range of ranges) {
      for (const density of [0.5, 1, 1.5]) {
        const layout = layoutBloomNodes(chain(90), density, range)
        expectNoOverlap(layout.placements)
        layout.placements.forEach((placement) => {
          expect(placement.w).toBeGreaterThanOrEqual(range.minWidth)
          expect(placement.w).toBeLessThanOrEqual(range.maxWidth)
          expect(placement.h).toBeGreaterThanOrEqual(range.minHeight)
          expect(placement.h).toBeLessThanOrEqual(range.maxHeight)
        })
      }
    }
  })

  it('keeps existing slots stable when a child arrives at a custom size', () => {
    const range = {
      minWidth: 180,
      maxWidth: 260,
      minHeight: 100,
      maxHeight: 200,
    }
    const before = layoutBloomNodes(chain(40), 1, range)
    const after = layoutBloomNodes(chain(41), 1, range)
    for (const placement of before.placements) {
      expect(after.byId.get(placement.id)).toMatchObject({
        x: placement.x,
        y: placement.y,
        w: placement.w,
        h: placement.h,
      })
    }
  })

  it('is deterministic and ignores invalid card size input', () => {
    const range = {
      minWidth: 190,
      maxWidth: 275,
      minHeight: 95,
      maxHeight: 215,
    }
    expect(slotFor(35, 1.25, range)).toEqual(slotFor(35, 1.25, range))
    expect(slotFor(35, 1, { minWidth: Number.NaN, maxWidth: 999 })).toEqual(
      slotFor(35, 1, {
        minWidth: 173,
        maxWidth: CARD_WIDTH_MAX,
        minHeight: 120,
        maxHeight: 152,
      }),
    )
    expect(
      slotFor(35, 1, {
        minWidth: 173,
        maxWidth: 211,
        minHeight: Number.NaN,
        maxHeight: 999,
      }),
    ).toEqual(
      slotFor(35, 1, {
        minWidth: 173,
        maxWidth: 211,
        minHeight: 120,
        maxHeight: CARD_HEIGHT_MAX,
      }),
    )
  })
})
