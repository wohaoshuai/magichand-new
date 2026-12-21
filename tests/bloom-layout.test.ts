import { describe, expect, it } from 'vitest'
import {
  BASE_WORLD_HEIGHT,
  BASE_WORLD_WIDTH,
  layoutBloomNodes,
  slotFor,
  worldSizeForBounds,
  type BloomPlacement,
} from '../src/lib/layout'

interface Ref {
  id: string
  parentId: string | null
}

function chain(count: number, prefix = 'n'): Ref[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index}`,
    parentId: index === 0 ? null : `${prefix}${index - 1}`,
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

describe('bloom-cloud flow layout', () => {
  it('assigns each node the next organic slot in creation order', () => {
    const nodes = chain(8)
    const layout = layoutBloomNodes(nodes)

    expect(layout.placements.map((placement) => placement.id)).toEqual(
      nodes.map((node) => node.id),
    )
    nodes.forEach((node, index) => {
      const placement = layout.byId.get(node.id)!
      expect(placement).toMatchObject({
        id: node.id,
        parentId: node.parentId,
        ...slotFor(index),
      })
    })
  })

  it('keeps flow in an irregular cloud instead of a rectangular lattice', () => {
    const layout = layoutBloomNodes(chain(12))
    const xs = new Set(layout.placements.map((placement) => placement.x))
    const ys = new Set(layout.placements.map((placement) => placement.y))
    const xSteps = new Set(
      layout.placements.slice(1).map((placement, index) =>
        Math.round(placement.x - layout.placements[index].x),
      ),
    )
    const ySteps = new Set(
      layout.placements.slice(1).map((placement, index) =>
        Math.round(placement.y - layout.placements[index].y),
      ),
    )

    expect(xs.size).toBeGreaterThan(7)
    expect(ys.size).toBeGreaterThan(7)
    expect(xSteps.size).toBeGreaterThan(7)
    expect(ySteps.size).toBeGreaterThan(7)
  })

  it('keeps existing cards exactly where they were when a child is added', () => {
    const before = chain(8)
    const after = [...before, { id: 'n8', parentId: 'n7' }]
    const first = layoutBloomNodes(before)
    const second = layoutBloomNodes(after)

    for (const node of before) {
      const a = first.byId.get(node.id)!
      const b = second.byId.get(node.id)!
      expect({ x: b.x, y: b.y, w: b.w, h: b.h }).toEqual({
        x: a.x,
        y: a.y,
        w: a.w,
        h: a.h,
      })
    }
    expect(second.byId.get('n8')).toMatchObject(slotFor(8))
  })

  it('keeps large trees collision-free as the cloud extends outward', () => {
    const layout = layoutBloomNodes(chain(60))
    expectNoOverlap(layout.placements)
    layout.placements.forEach((placement, index) => {
      expect(placement).toMatchObject(slotFor(index))
    })
    expect(layout.placements[25].x).toBeGreaterThan(layout.placements[0].x)
  })

  it('keeps expanding collision-free beyond the first hundred outer slots', () => {
    const layout = layoutBloomNodes(chain(200))
    expectNoOverlap(layout.placements)
    // The cloud grows outward instead of piling new cards onto old slots.
    expect(layout.placements[150].x).toBeGreaterThan(0)
    expect(layout.bounds.maxX).toBeGreaterThan(3200)
  })

  it('scatters outer slots organically instead of snapping to a grid', () => {
    const layout = layoutBloomNodes(chain(131))
    expectNoOverlap(layout.placements)
    const outer = layout.placements.slice(20)
    const distinctX = new Set(outer.map((placement) => placement.x))
    const distinctY = new Set(outer.map((placement) => placement.y))
    expect(distinctX.size).toBeGreaterThan(outer.length * 0.9)
    expect(distinctY.size).toBeGreaterThan(outer.length * 0.9)
    // Coordinates should not sit on repeated lattice lines.
    const modes = (values: number[]) => {
      const counts = new Map<number, number>()
      for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
      return Math.max(...counts.values())
    }
    expect(modes(outer.map((placement) => placement.x))).toBeLessThan(5)
    expect(modes(outer.map((placement) => placement.y))).toBeLessThan(5)
  })

  it('grows the canvas with the bloom cloud and keeps the base size otherwise', () => {
    const small = layoutBloomNodes(chain(20)).bounds
    const large = layoutBloomNodes(chain(200)).bounds
    expect(worldSizeForBounds(null)).toEqual({
      width: BASE_WORLD_WIDTH,
      height: BASE_WORLD_HEIGHT,
    })
    const smallCanvas = worldSizeForBounds(small)
    const largeCanvas = worldSizeForBounds(large)
    expect(smallCanvas.width).toBe(BASE_WORLD_WIDTH)
    expect(largeCanvas.width).toBeGreaterThan(smallCanvas.width)
    expect(largeCanvas.width).toBeGreaterThan(large.maxX)
    expect(largeCanvas.height).toBeGreaterThan(large.maxY)
  })

  it('places roots and nodes with missing parents without crashing', () => {
    const layout = layoutBloomNodes([
      { id: 'root-a', parentId: null },
      { id: 'orphan', parentId: 'missing' },
      { id: 'root-b', parentId: null },
    ])
    expect(layout.placements).toHaveLength(3)
    expect(layout.byId.get('orphan')).toMatchObject(slotFor(1))
    expect(layout.byId.get('root-b')).toMatchObject(slotFor(2))

    for (const placement of layout.placements) {
      expect(layout.bounds.minX).toBeLessThanOrEqual(placement.x - placement.w / 2)
      expect(layout.bounds.maxX).toBeGreaterThanOrEqual(placement.x + placement.w / 2)
      expect(layout.bounds.minY).toBeLessThanOrEqual(placement.y - placement.h / 2)
      expect(layout.bounds.maxY).toBeGreaterThanOrEqual(placement.y + placement.h / 2)
    }
  })

  it('reports empty bounds when a tree has no nodes', () => {
    expect(layoutBloomNodes([])).toEqual({
      placements: [],
      byId: new Map(),
      bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 },
    })
  })
})
