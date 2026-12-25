import { afterEach, describe, expect, it, vi } from 'vitest'
import { articleProductionDocument as rawGraph } from '../draw/data/article-production'
import {
  FOCUS_TRANSITION_MS,
  fitLayerScene,
  focusLayerScene,
  focusTransitionCurve,
  interpolateSceneView,
  layoutLayerTree,
  TREE_GAP,
} from '../draw/layer-scene'
import { buildExpansionLayout, buildTreeLayout } from '../draw/tree-layout'
import { CARD_DENSITY_MAX, clampCardDensity } from '../draw/density'
import {
  ensurePointsModel,
  layoutGapX,
  layoutGapY,
  layoutPad,
  modelWorldSize,
  resolveModel,
} from '../draw/graph-model'
import {
  EXPAND_MODE_STORAGE_KEY,
  MULTI_EXPAND_ENABLED,
  ROOT_EXPANSION_ID,
  addChildExpansion,
  collapseExpansion,
  createRootExpansion,
  expandedAnchorIdsByPanel,
  expansionPath,
  expansionStack,
  findChildExpansion,
  persistExpandMode,
  readInitialExpandMode,
  retainExpansionPath,
} from '../draw/expansion'

interface TestNode {
  id: string
  order: number
  phase: string
  title: string
  summary: string
  col: number
  row: number
  graph?: string
  optional?: boolean
  kind?: string
}

interface TestGraph {
  title: string
  nodes: TestNode[]
  edges: { from: string; to: string; kind?: string }[]
}

interface TestDocument {
  version: string
  startGraph: string
  phases: { id: string }[]
  graphs: Record<string, TestGraph>
}

const graph = rawGraph as unknown as TestDocument

describe('article production draw graph', () => {
  const graphEntries = Object.entries(graph.graphs)
  const phaseIds = new Set(graph.phases.map((phase) => phase.id))

  it('defines a valid start graph and nested graphs', () => {
    expect(graph.version).toBe('1.1')
    expect(graph.graphs[graph.startGraph]).toBeTruthy()
    expect(graphEntries.length).toBeGreaterThanOrEqual(6)
  })

  it('keeps node ids unique and edges inside each graph', () => {
    for (const [graphId, definition] of graphEntries) {
      const ids = new Set(definition.nodes.map((node) => node.id))
      expect(ids.size, `${graphId} node ids`).toBe(definition.nodes.length)
      for (const edge of definition.edges) {
        expect(ids.has(edge.from), `${graphId} edge from ${edge.from}`).toBe(true)
        expect(ids.has(edge.to), `${graphId} edge to ${edge.to}`).toBe(true)
      }
    }
  })

  it('resolves every nested graph reference and avoids self-loops', () => {
    const knownGraphs = new Set(graphEntries.map(([id]) => id))
    for (const [graphId, definition] of graphEntries) {
      for (const node of definition.nodes) {
        if (!node.graph) continue
        expect(knownGraphs.has(node.graph), `${graphId}.${node.id} -> ${node.graph}`).toBe(true)
        expect(node.graph).not.toBe(graphId)
      }
    }
  })

  it('maps every node to a known phase, unique order and valid grid slot', () => {
    for (const [graphId, definition] of graphEntries) {
      const orders = new Set<number>()
      for (const node of definition.nodes) {
        expect(phaseIds.has(node.phase), `${graphId}.${node.id} phase`).toBe(true)
        expect(node.col, `${graphId}.${node.id} col`).toBeGreaterThanOrEqual(0)
        expect(node.row, `${graphId}.${node.id} row`).toBeGreaterThanOrEqual(0)
        expect(node.title.length).toBeGreaterThan(0)
        expect(node.summary.length).toBeGreaterThan(0)
        if (node.order > 0) {
          expect(orders.has(node.order), `${graphId}.${node.id} order`).toBe(false)
          orders.add(node.order)
        }
      }
      const ordered = definition.nodes
        .filter((node) => node.order > 0)
        .sort((a, b) => a.order - b.order)
      expect(ordered.map((node) => node.order)).toEqual(
        Array.from({ length: ordered.length }, (_, index) => index + 1),
      )
    }
  })

  it('exposes workflow cards on the overview and optional publish/measure tail', () => {
    const overview = graph.graphs[graph.startGraph]
    const workflows = overview.nodes.filter((node) => node.graph)
    expect(workflows.length).toBe(5)
    expect(workflows.map((node) => node.graph)).toEqual([
      'brief',
      'research',
      'write',
      'ship',
      'after',
    ])
    const after = graph.graphs.after
    expect(after.nodes.map((node) => node.id)).toEqual(['publish', 'measure'])
    expect(after.nodes.every((node) => node.optional)).toBe(true)

    const noteIds = new Set(
      overview.nodes.filter((node) => node.kind === 'note').map((node) => node.id),
    )
    expect(noteIds.has('guardrails')).toBe(true)
    for (const edge of overview.edges) {
      expect(noteIds.has(edge.from)).toBe(false)
      expect(noteIds.has(edge.to)).toBe(false)
    }
  })
})

describe('points child layer', () => {
  it('surfaces bullet points as an expandable child card layer', () => {
    const model = ensurePointsModel('input', {
      id: 'card-with-points',
      order: 3,
      kicker: 'DRAG',
      phase: 'brief',
      title: 'Info card',
      summary: 'Summary',
      col: 0,
      row: 0,
      points: ['First important bullet', 'Second important bullet'],
    })
    expect(model.nodes.map((node) => node.title)).toEqual([
      'First important bullet',
      'Second important bullet',
    ])
    expect(model.nodes.every((node) => node.kind === 'item')).toBe(true)
    expect(resolveModel(model.id)).toBe(model)
  })
})

describe('expanded tree camera', () => {
  const anchor = { x: 56, y: 56, width: 228, height: 124, col: 0 }
  const topNodes = [{ x: 56, y: 56, width: 228, height: 124 }]
  const base = [
    { depth: 1, graphId: 'a', title: 'A', worldW: 1652, worldH: 394, topNodes, gapX: 100 },
    { depth: 2, graphId: 'b', title: 'B', worldW: 984, worldH: 236, anchor, topNodes, gapX: 100 },
    { depth: 3, graphId: 'c', title: 'C', worldW: 1324, worldH: 394, anchor, topNodes, gapX: 100 },
  ]
  const rect = { width: 1440, height: 900 }
  const top = 104
  const bottom = 48
  const side = 36
  const layout = layoutLayerTree(base)
  const full = layoutLayerTree([
    ...base,
    { depth: 4, graphId: 'd', title: 'D', worldW: 668, worldH: 868, anchor, topNodes, gapX: 100 },
  ])

  it('places each child layer under the card that opened it', () => {
    expect(layout.bands[1].offsetY).toBe(layout.bands[0].offsetY + 394 + TREE_GAP)
    expect(layout.bands[2].offsetY).toBe(layout.bands[1].offsetY + 236 + TREE_GAP)
    expect(layout.bands[1].offsetX).toBe(0)
    expect(layout.links.length).toBe(2)
    expect(layout.links[0].dots.length).toBe(1)
    expect(layout.links[0].paths[0]).toContain(' L ')
  })

  it('keeps the card scale and shifts the camera to focus the frontier layer', () => {
    const scale = 0.83
    const view = focusLayerScene(layout, 3, scale, rect)
    expect(view.scale).toBe(scale)

    const target = layout.bands[2]
    expect(view.y + (target.offsetY + target.worldH) * scale).toBeCloseTo(rect.height - bottom, 5)
    expect(view.y + target.offsetY * scale).toBeGreaterThan(top)
    expect(view.x + (target.offsetX + target.worldW / 2) * scale).toBeCloseTo(rect.width / 2, 5)
  })

  it('centers the tree when it already fits at the current scale', () => {
    const scale = 0.5
    const fit = fitLayerScene(layout, rect)
    expect(fit.scale).toBeCloseTo((rect.height - top - bottom) / layout.height, 5)
    const view = focusLayerScene(layout, 3, scale, rect)
    expect(view.scale).toBe(scale)
    expect(view.y).toBeCloseTo(top + (rect.height - top - bottom - layout.height * scale) / 2, 5)
    expect(view.x).toBeCloseTo(side + (rect.width - side * 2 - layout.width * scale) / 2, 5)
  })

  it('shows the top rows of a frontier layer taller than the viewport', () => {
    const scale = 0.83
    const view = focusLayerScene(full, 4, scale, rect)
    const target = full.bands[3]
    expect(view.scale).toBe(scale)
    expect(view.y + target.offsetY * scale).toBeCloseTo(top + 28, 5)
    expect(view.y + (target.offsetY + target.worldH) * scale).toBeGreaterThan(rect.height - bottom)
  })
})


describe('focus transition curve', () => {
  it('eases camera moves out with the archive curve', () => {
    expect(focusTransitionCurve(0)).toBe(0)
    expect(focusTransitionCurve(1)).toBe(1)
    expect(focusTransitionCurve(0.5)).toBeGreaterThan(0.5)
    let previous = 0
    for (let step = 1; step <= 10; step += 1) {
      const value = focusTransitionCurve(step / 10)
      expect(value).toBeGreaterThanOrEqual(previous)
      previous = value
    }
  })

  it('interpolates views on that curve and hits both endpoints exactly', () => {
    const from = { x: 100, y: -20, scale: 0.8 }
    const to = { x: -40, y: 200, scale: 0.8 }
    expect(interpolateSceneView(from, to, 0)).toEqual(from)
    expect(interpolateSceneView(from, to, 1)).toEqual(to)
    const mid = interpolateSceneView(from, to, 0.5)
    expect(mid.scale).toBe(0.8)
    expect(mid.x).toBeLessThan(from.x)
    expect(mid.x).toBeGreaterThan(to.x)
    expect(mid.y).toBeGreaterThan(from.y)
    expect(mid.y).toBeLessThan(to.y)
    // Ease-out: halfway through the time, most of the distance is covered.
    expect((mid.x - from.x) / (to.x - from.x)).toBeGreaterThan(0.5)
  })

  it('keeps the focus glide short enough for keyboard navigation', () => {
    expect(FOCUS_TRANSITION_MS).toBeGreaterThanOrEqual(180)
    expect(FOCUS_TRANSITION_MS).toBeLessThanOrEqual(300)
  })
})

describe('multi-branch expansion tree', () => {
  const buildExample = () => {
    const root = createRootExpansion('overview', 'Article Production Graph')
    const parent = root[ROOT_EXPANSION_ID]
    const brief = addChildExpansion(root, parent, 'flow-brief', 'brief', 'Brief & Context')
    const research = addChildExpansion(
      brief.expansions,
      parent,
      'flow-research',
      'research',
      'Research & Evidence',
    )
    return { expansions: research.expansions, briefChild: brief.child, researchChild: research.child, parent }
  }

  it('creates, finds and paths multiple expanded branches', () => {
    const { expansions, parent, briefChild, researchChild } = buildExample()
    expect(Object.keys(expansions)).toHaveLength(3)
    expect(findChildExpansion(expansions, ROOT_EXPANSION_ID, 'flow-brief')?.id).toBe(briefChild.id)
    expect(findChildExpansion(expansions, ROOT_EXPANSION_ID, 'flow-research')?.id).toBe(researchChild.id)
    expect(findChildExpansion(expansions, ROOT_EXPANSION_ID, 'flow-write')).toBeUndefined()
    expect(expansionPath(expansions, briefChild.id).map((node) => node.id)).toEqual([
      ROOT_EXPANSION_ID,
      briefChild.id,
    ])
    expect(expansionStack(expansions, researchChild.id)).toEqual([
      { graphId: 'overview', anchorNodeId: undefined },
      { graphId: 'research', anchorNodeId: 'flow-research' },
    ])
    const expanded = expandedAnchorIdsByPanel(expansions)
    expect([...expanded.get(parent.id)!].sort()).toEqual(['flow-brief', 'flow-research'])
  })

  it('lays out sibling panels side by side at the same depth without overlap', () => {
    const { expansions } = buildExample()
    const layout = buildExpansionLayout(expansions, 1)
    expect(layout.bands).toHaveLength(3)
    const root = layout.bands.find((band) => band.depth === 1)!
    const children = layout.bands.filter((band) => band.depth === 2)
    expect(children).toHaveLength(2)
    expect(children[0].offsetY).toBe(children[1].offsetY)
    expect(children[0].offsetY).toBe(root.offsetY + root.worldH + TREE_GAP)
    const [left, right] = [...children].sort((a, b) => a.offsetX - b.offsetX)
    expect(right.offsetX).toBeGreaterThanOrEqual(left.offsetX + left.worldW + TREE_GAP)
    expect(layout.width).toBe(right.offsetX + right.worldW)
    expect(layout.links).toHaveLength(2)
    expect(layout.links.map((link) => link.toId).sort()).toEqual([
      'root/flow-brief',
      'root/flow-research',
    ])
    for (const link of layout.links) {
      expect(link.paths.length).toBeGreaterThan(1)
      expect(link.dots.length).toBeGreaterThan(0)
      for (const d of link.paths) {
        expect(d).not.toContain(' C ')
        expect(d).toContain(' L ')
      }
    }
  })

  it('keeps single-chain geometry identical to the original tree layout', () => {
    const root = createRootExpansion('overview', 'Article Production Graph')
    const single = addChildExpansion(
      root,
      root[ROOT_EXPANSION_ID],
      'flow-brief',
      'brief',
      'Brief & Context',
    )
    const next = buildExpansionLayout(single.expansions, 1)
    const old = buildTreeLayout(
      [{ graphId: 'overview' }, { graphId: 'brief', anchorNodeId: 'flow-brief' }],
      2,
      1,
    )
    expect(next.width).toBe(old.width)
    expect(next.height).toBe(old.height)
    expect(next.bands.map((band) => [band.depth, band.offsetX, band.offsetY])).toEqual(
      old.bands.map((band) => [band.depth, band.offsetX, band.offsetY]),
    )
    expect(next.links[0].paths).toEqual(old.links[0].paths)
    expect(next.links[0].dots).toEqual(old.links[0].dots)
  })

  it('collapses a branch with all its descendants and keeps siblings', () => {
    const root = createRootExpansion('overview', 'Article Production Graph')
    const parent = root[ROOT_EXPANSION_ID]
    const brief = addChildExpansion(root, parent, 'flow-brief', 'brief', 'Brief & Context')
    const research = addChildExpansion(
      brief.expansions,
      parent,
      'flow-research',
      'research',
      'Research & Evidence',
    )
    const detail = addChildExpansion(
      research.expansions,
      research.child,
      'serp',
      'detail:research:serp',
      'SERP',
    )
    const collapsed = collapseExpansion(detail.expansions, brief.child.id)
    expect(collapsed.removed.size).toBe(1)
    expect(collapsed.expansions[research.child.id]).toBeTruthy()
    expect(collapsed.expansions[detail.child.id]).toBeTruthy()

    const collapsedDeep = collapseExpansion(detail.expansions, research.child.id)
    expect([...collapsedDeep.removed].sort()).toEqual(
      [research.child.id, detail.child.id].sort(),
    )
    expect(collapsedDeep.expansions[brief.child.id]).toBeTruthy()
    expect(Object.keys(collapsedDeep.expansions)).toHaveLength(2)
    expect(collapseExpansion(detail.expansions, ROOT_EXPANSION_ID).removed.size).toBe(0)
  })
})

describe('expand modes, row layout and dense mode', () => {
  type Point = { x: number; y: number }
  type Segment = { x1: number; y1: number; x2: number; y2: number }

  const parsePoints = (d: string): Point[] => {
    const nums = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? []
    const points: Point[] = []
    for (let i = 0; i + 1 < nums.length; i += 2) points.push({ x: nums[i], y: nums[i + 1] })
    return points
  }

  const linkSegments = (paths: string[]): Segment[] => {
    const segments: Segment[] = []
    for (const d of paths) {
      const points = parsePoints(d)
      for (let i = 1; i < points.length; i += 1) {
        segments.push({ x1: points[i - 1].x, y1: points[i - 1].y, x2: points[i].x, y2: points[i].y })
      }
    }
    return segments
  }

  const busYOf = (paths: string[]): number => {
    const horizontal = linkSegments(paths)
      .filter((seg) => Math.abs(seg.y1 - seg.y2) < 0.01 && Math.abs(seg.x2 - seg.x1) > 0.5)
      .sort((a, b) => Math.abs(b.x2 - b.x1) - Math.abs(a.x2 - a.x1))
    return horizontal[0].y1
  }

  const gutterXOf = (paths: string[]): number => {
    const points = parsePoints(paths[0])
    return points[2].x
  }

  const hasOverlappingLinkSegments = (links: Array<{ paths: string[] }>): boolean => {
    const all = links.map((link) => linkSegments(link.paths))
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        for (const a of all[i]) {
          for (const b of all[j]) {
            const aH = Math.abs(a.y1 - a.y2) < 0.01
            const bH = Math.abs(b.y1 - b.y2) < 0.01
            if (aH && bH && Math.abs(a.y1 - b.y1) < 0.01) {
              const lo = Math.max(Math.min(a.x1, a.x2), Math.min(b.x1, b.x2))
              const hi = Math.min(Math.max(a.x1, a.x2), Math.max(b.x1, b.x2))
              if (hi - lo > 0.5) return true
            } else if (!aH && !bH && Math.abs(a.x1 - b.x1) < 0.01) {
              const lo = Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2))
              const hi = Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2))
              if (hi - lo > 0.5) return true
            }
          }
        }
      }
    }
    return false
  }

  const buildBranches = () => {
    const root = createRootExpansion('overview', 'Article Production Graph')
    const parent = root[ROOT_EXPANSION_ID]
    const brief = addChildExpansion(root, parent, 'flow-brief', 'brief', 'Brief & Context')
    const research = addChildExpansion(
      brief.expansions,
      parent,
      'flow-research',
      'research',
      'Research & Evidence',
    )
    return research.expansions
  }

  const buildFiveBranches = () => {
    const root = createRootExpansion('overview', 'Article Production Graph')
    let expansions = root
    const parent = root[ROOT_EXPANSION_ID]
    for (const [anchor, graphId, title] of [
      ['flow-brief', 'brief', 'Brief & Context'],
      ['flow-research', 'research', 'Research & Evidence'],
      ['flow-write', 'write', 'Draft & Assets'],
      ['flow-ship', 'ship', 'Ship & Track'],
      ['flow-after', 'after', 'Publish & Measure'],
    ] as const) {
      expansions = addChildExpansion(expansions, parent, anchor, graphId, title).expansions
    }
    return expansions
  }

  it('retains only the active path when switching to single mode', () => {
    const expansions = buildBranches()
    const researchId = 'root/flow-research'
    const single = retainExpansionPath(expansions, researchId)
    expect(Object.keys(single).sort()).toEqual(['root', researchId])
    expect(retainExpansionPath(expansions, ROOT_EXPANSION_ID)).toEqual({
      root: expansions[ROOT_EXPANSION_ID],
    })
  })

  it('keeps multi-branch panels in one row with separated straight link lanes', () => {
    const expansions = buildBranches()
    const singleLayout = buildExpansionLayout(expansions, 1, 'single')
    const multiLayout = buildExpansionLayout(expansions, 1, 'multi')
    expect(multiLayout.bands.map((band) => [band.id, band.offsetX, band.offsetY])).toEqual(
      singleLayout.bands.map((band) => [band.id, band.offsetX, band.offsetY]),
    )

    const root = multiLayout.bands.find((band) => band.id === ROOT_EXPANSION_ID)!
    const children = multiLayout.bands.filter((band) => band.parentId === ROOT_EXPANSION_ID)
    expect(children).toHaveLength(2)
    expect(children[0].offsetY).toBe(children[1].offsetY)
    expect(children[0].offsetY).toBe(root.offsetY + root.worldH + TREE_GAP)
    const [left, right] = [...children].sort((a, b) => a.offsetX - b.offsetX)
    expect(right.offsetX).toBeGreaterThanOrEqual(left.offsetX + left.worldW + TREE_GAP)

    const busYs = multiLayout.links.map((link) => busYOf(link.paths))
    expect(new Set(busYs).size).toBe(2)
    expect(Math.abs(busYs[0] - busYs[1])).toBeGreaterThanOrEqual(10)
    const gutters = multiLayout.links.map((link) => gutterXOf(link.paths))
    expect(new Set(gutters).size).toBe(2)
    expect(hasOverlappingLinkSegments(multiLayout.links)).toBe(false)
  })

  it('packs all root branches into one row with separated straight link channels', () => {
    const expansions = buildFiveBranches()
    for (const density of [1, 2, 3]) {
      const layout = buildExpansionLayout(expansions, density, 'multi')
      expect(layout.bands).toHaveLength(6)
      const children = layout.bands.filter((band) => band.depth === 2)
      expect(children).toHaveLength(5)
      expect(new Set(children.map((child) => child.offsetY)).size).toBe(1)
      expect(layout.links).toHaveLength(5)
      const busYs = layout.links.map((link) => busYOf(link.paths)).sort((a, b) => a - b)
      for (let i = 1; i < busYs.length; i += 1) {
        expect(busYs[i] - busYs[i - 1], `density ${density} lane gap`).toBeGreaterThanOrEqual(10)
      }
      expect(new Set(layout.links.map((link) => gutterXOf(link.paths))).size).toBe(5)
      expect(hasOverlappingLinkSegments(layout.links), `density ${density} overlapping segments`).toBe(false)
      for (let i = 0; i < layout.bands.length; i += 1) {
        for (let j = i + 1; j < layout.bands.length; j += 1) {
          const a = layout.bands[i]
          const b = layout.bands[j]
          const overlaps =
            a.offsetX < b.offsetX + b.worldW &&
            a.offsetX + a.worldW > b.offsetX &&
            a.offsetY < b.offsetY + b.worldH &&
            a.offsetY + a.worldH > b.offsetY
          expect(overlaps, `${a.id} overlaps ${b.id}`).toBe(false)
        }
      }
    }
  })

  it('allows density up to 300% and scales gaps plus edge padding', () => {
    expect(CARD_DENSITY_MAX).toBe(3)
    expect(clampCardDensity(2.5)).toBe(2.5)
    expect(clampCardDensity(4)).toBe(3)
    expect(layoutGapX(2)).toBe(50)
    expect(layoutGapY(2)).toBe(17)
    expect(layoutPad(2)).toBe(28)
    expect(layoutGapX(3)).toBe(33)
    expect(layoutGapY(3)).toBe(11)
    expect(layoutPad(3)).toBe(24)
    const normal = modelWorldSize({ cols: 4, rows: 2 }, 1)
    const dense = modelWorldSize({ cols: 4, rows: 2 }, 2)
    const densest = modelWorldSize({ cols: 4, rows: 2 }, 3)
    expect(dense.width).toBeLessThan(normal.width)
    expect(dense.height).toBeLessThan(normal.height)
    expect(densest.width).toBeLessThan(dense.width)
    expect(densest.height).toBeLessThan(dense.height)
  })
})


describe('multi-leaf mode disabled', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('forces single mode even when multi was persisted', () => {
    const storage = new Map<string, string>([[EXPAND_MODE_STORAGE_KEY, 'multi']])
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storage.set(key, value)
        },
      },
    })
    expect(MULTI_EXPAND_ENABLED).toBe(false)
    expect(readInitialExpandMode()).toBe('single')
    persistExpandMode('multi')
    expect(storage.get(EXPAND_MODE_STORAGE_KEY)).toBe('single')
  })
})
