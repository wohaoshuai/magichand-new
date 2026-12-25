import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CARD_H,
  CARD_W,
  ULTRA_CARD_H,
  ULTRA_CARD_H_SINGLE,
  ULTRA_CARD_W,
  cardMetricsFor,
  graphGeometry,
  loadDocument,
  modelWorldSize,
  nodeRect,
  nodeX,
  nodeY,
} from '../draw/graph-model'
import {
  CARD_MODE_DEFAULT,
  CARD_MODE_STORAGE_KEY,
  normalizeCardMode,
  persistCardMode,
  readInitialCardMode,
} from '../draw/card-mode'
import {
  ROOT_EXPANSION_ID,
  addChildExpansion,
  createRootExpansion,
} from '../draw/expansion'
import { buildExpansionLayout } from '../draw/tree-layout'
import type { DrawDocument, DrawNode } from '../draw/types'

function installStorage() {
  const store = new Map<string, string>()
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, String(value))
        },
      },
    },
  })
  return {
    store,
    restore: () => {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
      else delete (globalThis as { window?: unknown }).window
    },
  }
}

function makeNode(overrides: Partial<DrawNode> & Pick<DrawNode, 'id' | 'title'>): DrawNode {
  return {
    order: 1,
    kicker: 'Step 01',
    phase: 'brief',
    summary: '',
    col: 0,
    row: 0,
    ...overrides,
  }
}

const cardModeDoc: DrawDocument = {
  version: '1.1',
  title: 'Synthetic',
  subtitle: '',
  startGraph: 'overview',
  phases: [{ id: 'brief', label: '01 · BRIEF', title: 'Brief' }],
  graphs: {
    overview: {
      title: 'Overview',
      nodes: [makeNode({ id: 'flow-brief', title: 'AI', graph: 'brief' })],
      edges: [],
    },
    brief: {
      title: 'Brief',
      nodes: [
        makeNode({ id: 'b1', title: 'AI', col: 0, row: 0 }),
        makeNode({ id: 'b2', title: 'SEO', col: 0, row: 1 }),
        makeNode({ id: 'b3', title: 'Child A', col: 1, row: 0 }),
        makeNode({ id: 'b4', title: '这是一个很长很长用来验证超紧凑模式会自动换行并限制最大宽度的标题', col: 1, row: 1 }),
      ],
      edges: [],
    },
  },
}
loadDocument(cardModeDoc)

describe('draw card display mode', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to standard and persists the ultra title-only mode', () => {
    const storage = installStorage()
    try {
      expect(CARD_MODE_DEFAULT).toBe('standard')
      expect(readInitialCardMode()).toBe('standard')
      persistCardMode('ultra')
      expect(storage.store.get(CARD_MODE_STORAGE_KEY)).toBe('ultra')
      expect(readInitialCardMode()).toBe('ultra')
      persistCardMode('standard')
      expect(readInitialCardMode()).toBe('standard')
    } finally {
      storage.restore()
    }
  })

  it('normalizes unknown stored values back to standard', () => {
    expect(normalizeCardMode('ultra')).toBe('ultra')
    expect(normalizeCardMode('standard')).toBe('standard')
    expect(normalizeCardMode('compact')).toBe('standard')
    expect(normalizeCardMode(null)).toBe('standard')
  })

  it('sizes ultra cards from their title instead of a fixed plate', () => {
    expect(cardMetricsFor()).toEqual({ width: CARD_W, height: CARD_H })

    const short = makeNode({ id: 'short', title: 'AI' })
    const medium = makeNode({ id: 'medium', title: 'Child A' })
    const long = makeNode({
      id: 'long',
      title: '这是一个很长很长用来验证超紧凑模式会自动换行并限制最大宽度的标题',
    })
    const shortMetrics = cardMetricsFor('ultra', short)
    const mediumMetrics = cardMetricsFor('ultra', medium)
    const longMetrics = cardMetricsFor('ultra', long)

    expect(shortMetrics.height).toBe(ULTRA_CARD_H_SINGLE)
    expect(mediumMetrics.height).toBe(ULTRA_CARD_H_SINGLE)
    expect(shortMetrics.width).toBeLessThan(mediumMetrics.width)
    expect(mediumMetrics.width).toBeLessThan(ULTRA_CARD_W)
    expect(longMetrics).toEqual({ width: ULTRA_CARD_W, height: ULTRA_CARD_H })
    expect(ULTRA_CARD_H_SINGLE).toBeLessThan(ULTRA_CARD_H)
    expect(ULTRA_CARD_H).toBeLessThan(CARD_H)

    // Standard mode geometry is unchanged.
    expect(nodeX(short, 1, 'standard')).toBe(56)
    expect(nodeY(short, 1, 'standard')).toBe(56)
  })

  it('shrinks ultra columns to their widest title and rows to their tallest label', () => {
    const shortA = makeNode({ id: 'a', title: 'AI', col: 0, row: 0 })
    const shortB = makeNode({ id: 'b', title: 'SEO', col: 0, row: 1 })
    const medium = makeNode({ id: 'c', title: 'Child A', col: 1, row: 0 })
    const long = makeNode({
      id: 'd',
      title: '这是一个很长很长用来验证超紧凑模式会自动换行并限制最大宽度的标题',
      col: 1,
      row: 1,
    })
    const model = { cols: 2, rows: 2, nodes: [shortA, shortB, medium, long] }
    const standard = graphGeometry(model, 1, 'standard')
    const ultra = graphGeometry(model, 1, 'ultra')

    expect(standard.colWidths).toEqual([CARD_W, CARD_W])
    expect(standard.rowHeights).toEqual([CARD_H, CARD_H])
    expect(ultra.colWidths[0]).toBe(
      Math.max(
        cardMetricsFor('ultra', shortA).width,
        cardMetricsFor('ultra', shortB).width,
      ),
    )
    expect(ultra.colWidths[0]).toBeLessThan(ultra.colWidths[1])
    expect(ultra.colWidths[1]).toBe(ULTRA_CARD_W)
    expect(ultra.rowHeights).toEqual([ULTRA_CARD_H_SINGLE, ULTRA_CARD_H])
    expect(ultra.width).toBeLessThan(standard.width)
    expect(ultra.height).toBeLessThan(standard.height)
    expect(modelWorldSize(model, 1, 'ultra')).toEqual({
      width: ultra.width,
      height: ultra.height,
    })

    const shortRect = nodeRect(shortA, ultra)
    expect(shortRect).toEqual({
      left: ultra.pad,
      top: ultra.pad,
      width: cardMetricsFor('ultra', shortA).width,
      height: ULTRA_CARD_H_SINGLE,
    })
    const longRect = nodeRect(long, ultra)
    expect(longRect.width).toBe(ULTRA_CARD_W)
    expect(longRect.height).toBe(ULTRA_CARD_H)
    expect(longRect.left).toBe(ultra.colLefts[1])
    expect(longRect.top).toBe(ultra.rowTops[1])
    expect(longRect.top).toBeGreaterThanOrEqual(shortRect.top + shortRect.height + ultra.gapY)
    expect(longRect.left).toBeGreaterThanOrEqual(
      shortRect.left + ultra.colWidths[0] + ultra.gapX,
    )
  })

  it('shrinks the expanded tree layout in ultra mode and keeps cards non-overlapping', () => {
    const root = createRootExpansion('overview', 'Synthetic Graph')
    const brief = addChildExpansion(
      root,
      root[ROOT_EXPANSION_ID],
      'flow-brief',
      'brief',
      'Child A',
    )
    const standard = buildExpansionLayout(brief.expansions, 3, 'single', 'standard')
    const ultra = buildExpansionLayout(brief.expansions, 3, 'single', 'ultra')
    expect(ultra.height).toBeLessThan(standard.height)
    expect(ultra.width).toBeLessThan(standard.width)
    const widths = ultra.bands.flatMap((band) => band.topNodes.map((card) => card.width))
    expect(widths.some((width) => width < ULTRA_CARD_W)).toBe(true)
    expect(Math.max(...widths)).toBeLessThanOrEqual(ULTRA_CARD_W)
    for (const band of ultra.bands) {
      for (const card of band.topNodes) {
        expect(card.width).toBeGreaterThan(0)
        expect(card.width).toBeLessThanOrEqual(ULTRA_CARD_W)
        expect([ULTRA_CARD_H_SINGLE, ULTRA_CARD_H]).toContain(card.height)
      }
      if (band.anchor) {
        expect(band.anchor.width).toBeLessThanOrEqual(ULTRA_CARD_W)
        expect([ULTRA_CARD_H_SINGLE, ULTRA_CARD_H]).toContain(band.anchor.height)
      }
    }
    for (const band of standard.bands) {
      for (const card of band.topNodes) {
        expect(card.width).toBe(CARD_W)
        expect(card.height).toBe(CARD_H)
      }
    }
    for (let i = 0; i < ultra.bands.length; i += 1) {
      for (let j = i + 1; j < ultra.bands.length; j += 1) {
        const a = ultra.bands[i]
        const b = ultra.bands[j]
        const overlaps =
          a.offsetX < b.offsetX + b.worldW &&
          a.offsetX + a.worldW > b.offsetX &&
          a.offsetY < b.offsetY + b.worldH &&
          a.offsetY + a.worldH > b.offsetY
        expect(overlaps, `${a.id} overlaps ${b.id}`).toBe(false)
      }
    }
  })
})
