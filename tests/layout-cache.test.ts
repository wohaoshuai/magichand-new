import { describe, expect, it } from 'vitest'
import { createBloomLayoutCache } from '../src/lib/layout-cache'
import { layoutBloomNodes } from '../src/lib/layout'

const nodes = [
  { id: 'a', parentId: null },
  { id: 'b', parentId: 'a' },
  { id: 'c', parentId: 'b' },
]

describe('bloom layout cache', () => {
  it('reuses the exact layout when node ids and layout parameters match', () => {
    const cache = createBloomLayoutCache()
    const first = cache.get(nodes, 1, { minWidth: 173, maxWidth: 211 })
    const second = cache.get(
      nodes.map((node) => ({ ...node })),
      1,
      { minWidth: 173, maxWidth: 211 },
    )
    expect(second).toBe(first)
    expect(first).toEqual(layoutBloomNodes(nodes, 1, { minWidth: 173, maxWidth: 211 }))
  })

  it('invalidates on order, parent, density and card-size changes', () => {
    const cache = createBloomLayoutCache()
    const first = cache.get(nodes, 1)
    expect(cache.get([...nodes].reverse(), 1)).not.toBe(first)
    expect(cache.get([{ id: 'a', parentId: 'c' }, nodes[1], nodes[2]], 1)).not.toBe(first)
    expect(cache.get(nodes, 1.2)).not.toBe(first)
    expect(cache.get(nodes, 1, { minWidth: 190, maxWidth: 230 })).not.toBe(first)
    const widthOnly = cache.get(nodes, 1, { minWidth: 190, maxWidth: 230 })
    expect(
      cache.get(nodes, 1, {
        minWidth: 190,
        maxWidth: 230,
        minHeight: 90,
        maxHeight: 200,
      }),
    ).not.toBe(widthOnly)
  })

  it('evicts the least recently used layout beyond its limit', () => {
    const cache = createBloomLayoutCache(2)
    const one = cache.get(nodes, 1)
    const two = cache.get(nodes, 1.1)
    // Touch `one` so `two` becomes the oldest entry.
    expect(cache.get(nodes, 1)).toBe(one)
    cache.get(nodes, 1.2)
    expect(cache.get(nodes, 1)).toBe(one)
    expect(cache.get(nodes, 1.1)).not.toBe(two)
  })
})
