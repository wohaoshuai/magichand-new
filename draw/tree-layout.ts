import type { LayerTreeLayout, TreeAnchorInput, TreeLayerLayout, TreeLink } from './layer-scene'
import { layoutLayerTree, TREE_GAP } from './layer-scene'
import {
  graphGeometry,
  layoutGapX,
  layoutPad,
  nodeRect,
  resolveModel,
  startModel,
  type GraphGeometry,
} from './graph-model'
import { clampCardDensity } from './density'
import type { ExpandMode } from './expansion'
import type {
  CardDisplayMode,
  DrawNode,
  ExpansionMap,
  GraphModel,
  NavEntry,
} from './types'

/**
 * Build the expanded-tree layout for a single path layers 1..depth.
 * Kept for compatibility / tests; DrawApp uses `buildExpansionLayout`.
 */
export function buildTreeLayout(
  entries: NavEntry[],
  depth: number,
  density = 1,
  cardMode: CardDisplayMode = 'standard',
): LayerTreeLayout {
  const visibleDepth = Math.max(1, Math.min(entries.length, depth))
  const models: GraphModel[] = []
  const geometries: GraphGeometry[] = []
  const inputs = []

  for (let index = 0; index < visibleDepth; index += 1) {
    const entry = entries[index]
    const model = resolveModel(entry.graphId) ?? startModel
    const geometry = graphGeometry(model, density, cardMode)
    let anchor
    if (index > 0) {
      const parentModel = models[index - 1]
      const parentGeometry = geometries[index - 1]
      const anchorNode = entry.anchorNodeId
        ? parentModel.nodeById.get(entry.anchorNodeId)
        : undefined
      const fallbackNode = anchorNode ?? parentModel.nodes[0]
      if (fallbackNode) {
        const rect = nodeRect(fallbackNode, parentGeometry)
        anchor = {
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
          col: fallbackNode.col,
          row: fallbackNode.row,
        }
      }
    }

    const topByColumn = new Map<number, DrawNode>()
    for (const node of model.nodes) {
      const existing = topByColumn.get(node.col)
      if (!existing || node.row < existing.row) topByColumn.set(node.col, node)
    }
    const topNodes = [...topByColumn.values()].map((node) => {
      const rect = nodeRect(node, geometry)
      return { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
    })

    models.push(model)
    geometries.push(geometry)
    inputs.push({
      depth: index + 1,
      graphId: model.id,
      title: model.title,
      worldW: geometry.width,
      worldH: geometry.height,
      anchor,
      topNodes,
      gapX: layoutGapX(density),
    })
  }

  return layoutLayerTree(inputs)
}

export interface ExpansionPanelLayout extends TreeLayerLayout {
  id: string
  parentId: string | null
  anchorNodeId?: string
}

export interface ExpansionLinkLayout extends TreeLink {
  id: string
  fromId: string
  toId: string
}

export interface ExpansionTreeLayout extends LayerTreeLayout {
  bands: ExpansionPanelLayout[]
  links: ExpansionLinkLayout[]
}

/** Vertical gap between link bus lanes in the gutter between two panel rows. */
export const LINK_LANE_GAP = 12
/** Minimum clear space between a bus lane and the panels on either side. */
export const LINK_LANE_EDGE = 14

function panelGapFor(density: number, cardMode: CardDisplayMode = 'standard'): number {
  if (cardMode === 'ultra') {
    return Math.max(14, Math.round(32 / clampCardDensity(density)))
  }
  return Math.max(16, Math.round(TREE_GAP / clampCardDensity(density)))
}

/**
 * Lay out an expansion tree as tidy rows: one panel per depth in single mode,
 * and sibling panels side by side on the same depth row in multi mode.
 *
 * Links between two rows use one orthogonal bus lane per link (separated by
 * LINK_LANE_GAP); panels with multiple outgoing links also route each stem
 * through its own column gutter, so tree lines never sit on top of each other.
 * A single chain keeps the exact anchor-centered geometry of the old layout.
 */
export function buildExpansionLayout(
  expansions: ExpansionMap,
  density = 1,
  _mode: ExpandMode = 'single',
  cardMode: CardDisplayMode = 'standard',
): ExpansionTreeLayout {
  const nodes = Object.values(expansions)
  const panels = new Map<string, ExpansionPanelLayout>()
  const pad = layoutPad(density)
  const gapX = layoutGapX(density)
  const panelGap = panelGapFor(density, cardMode)
  const geometryByGraph = new Map<string, GraphGeometry>()
  const geometryFor = (model: GraphModel): GraphGeometry => {
    const existing = geometryByGraph.get(model.id)
    if (existing) return existing
    const geometry = graphGeometry(model, density, cardMode)
    geometryByGraph.set(model.id, geometry)
    return geometry
  }

  for (const node of nodes) {
    const model = resolveModel(node.graphId) ?? startModel
    const geometry = geometryFor(model)
    const topByColumn = new Map<number, DrawNode>()
    for (const card of model.nodes) {
      const existing = topByColumn.get(card.col)
      if (!existing || card.row < existing.row) topByColumn.set(card.col, card)
    }
    const topNodes = [...topByColumn.values()].map((card) => {
      const rect = nodeRect(card, geometry)
      return { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
    })

    let anchor: TreeAnchorInput | undefined
    if (node.parentId) {
      const parent = expansions[node.parentId]
      const parentModel = parent ? resolveModel(parent.graphId) ?? startModel : startModel
      const anchorNode = node.anchorNodeId
        ? parentModel.nodeById.get(node.anchorNodeId)
        : parentModel.nodes[0]
      const fallbackNode = anchorNode ?? parentModel.nodes[0]
      if (fallbackNode) {
        const rect = nodeRect(fallbackNode, geometryFor(parentModel))
        anchor = {
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
          col: fallbackNode.col,
          row: fallbackNode.row,
        }
      }
    }

    panels.set(node.id, {
      id: node.id,
      parentId: node.parentId,
      anchorNodeId: node.anchorNodeId,
      depth: node.depth,
      graphId: model.id,
      title: node.title || model.title,
      worldW: geometry.width,
      worldH: geometry.height,
      anchor,
      topNodes,
      gapX,
      offsetX: 0,
      offsetY: 0,
    })
  }

  const depths = [...new Set([...panels.values()].map((panel) => panel.depth))].sort(
    (a, b) => a - b,
  )
  const byDepth = new Map<number, ExpansionPanelLayout[]>()
  for (const panel of panels.values()) {
    const row = byDepth.get(panel.depth)
    if (row) row.push(panel)
    else byDepth.set(panel.depth, [panel])
  }

  // Reserve enough gutter height for every link bus lane at each depth, while
  // keeping single-link rows on the original panelGap geometry.
  const rowGapByDepth = new Map<number, number>()
  for (const depth of depths) {
    const count = depth === 1 ? 0 : byDepth.get(depth)?.length ?? 0
    const needed =
      count > 0
        ? 2 * LINK_LANE_EDGE + Math.max(0, count - 1) * LINK_LANE_GAP - pad
        : 0
    rowGapByDepth.set(depth, Math.max(panelGap, needed))
  }

  const rowBottom = new Map<number, number>()
  let previousBottom = 0

  depths.forEach((depth, rowIndex) => {
    const row = byDepth.get(depth) ?? []
    const rowY =
      rowIndex === 0 ? 0 : previousBottom + (rowGapByDepth.get(depth) ?? panelGap)

    if (rowIndex === 0) {
      let prevRight: number | null = null
      for (const panel of row.sort((a, b) => a.id.localeCompare(b.id))) {
        const x: number = prevRight === null ? 0 : Math.round(prevRight + panelGap)
        panel.offsetX = x
        panel.offsetY = rowY
        prevRight = x + panel.worldW
      }
    } else {
      const ordered = row
        .map((panel) => {
          const parent = panel.parentId ? panels.get(panel.parentId) : undefined
          const desiredCenter =
            parent && panel.anchor
              ? parent.offsetX + panel.anchor.x + panel.anchor.width / 2
              : parent
                ? parent.offsetX + parent.worldW / 2
                : 0
          return {
            panel,
            desiredX: desiredCenter - panel.worldW / 2,
            anchorCol: panel.anchor?.col ?? 0,
          }
        })
        .sort(
          (a, b) =>
            a.desiredX - b.desiredX ||
            a.anchorCol - b.anchorCol ||
            a.panel.id.localeCompare(b.panel.id),
        )

      let prevRight: number | null = null
      for (const item of ordered) {
        let x = Math.max(0, Math.round(item.desiredX))
        if (prevRight !== null) x = Math.max(x, Math.round(prevRight + panelGap))
        item.panel.offsetX = x
        item.panel.offsetY = rowY
        prevRight = x + item.panel.worldW
      }
    }

    previousBottom = Math.max(...row.map((panel) => panel.offsetY + panel.worldH))
    rowBottom.set(depth, previousBottom)
  })

  const drafts: Array<{ parent: ExpansionPanelLayout; child: ExpansionPanelLayout }> = []
  const outgoingByParent = new Map<string, number>()
  for (const node of nodes) {
    if (!node.parentId) continue
    const parent = panels.get(node.parentId)
    const child = panels.get(node.id)
    if (!parent || !child?.anchor || child.topNodes.length === 0) continue
    outgoingByParent.set(parent.id, (outgoingByParent.get(parent.id) ?? 0) + 1)
    drafts.push({ parent, child })
  }

  // Group links by target depth so each row gutter gets its own lane set.
  const draftsByDepth = new Map<number, typeof drafts>()
  for (const draft of drafts) {
    const group = draftsByDepth.get(draft.child.depth)
    if (group) group.push(draft)
    else draftsByDepth.set(draft.child.depth, [draft])
  }
  const laneIndexByChildId = new Map<string, number>()
  for (const group of draftsByDepth.values()) {
    const ordered = [...group].sort(
      (a, b) =>
        a.parent.offsetX - b.parent.offsetX ||
        (a.child.anchor?.x ?? 0) - (b.child.anchor?.x ?? 0) ||
        a.child.offsetX - b.child.offsetX ||
        a.child.id.localeCompare(b.child.id),
    )
    ordered.forEach((draft, index) => laneIndexByChildId.set(draft.child.id, index))
  }

  const links: ExpansionLinkLayout[] = []
  for (const { parent, child } of drafts) {
    const anchor = child.anchor
    if (!anchor) continue
    const group = draftsByDepth.get(child.depth) ?? []
    const laneCount = group.length
    const laneIndex = laneIndexByChildId.get(child.id) ?? 0
    const parentBottom = rowBottom.get(parent.depth) ?? parent.offsetY + parent.worldH
    const childTopY = child.offsetY + Math.min(...child.topNodes.map((card) => card.y))
    const centerY = (parentBottom + childTopY) / 2
    let busY = Math.round(centerY)
    if (laneCount > 1) {
      const raw = Math.round(
        centerY + (laneIndex - (laneCount - 1) / 2) * LINK_LANE_GAP,
      )
      busY = Math.max(
        parentBottom + LINK_LANE_EDGE,
        Math.min(childTopY - LINK_LANE_EDGE, raw),
      )
    }

    const fromX = parent.offsetX + anchor.x + anchor.width / 2
    const fromY = parent.offsetY + anchor.y + anchor.height
    const preferredGutterX =
      anchor.col > 0
        ? parent.offsetX + anchor.x - child.gapX / 2
        : parent.offsetX + anchor.x + anchor.width + child.gapX / 2
    // Adjacent anchors can share their nearest gutter; when one panel fans out
    // to several children, use the right-hand gutter of each column so every
    // vertical stem has its own channel.
    const gutterX =
      (outgoingByParent.get(parent.id) ?? 0) > 1
        ? parent.offsetX + anchor.x + anchor.width + child.gapX / 2
        : preferredGutterX
    const jogY = fromY + 14
    const paths: string[] = [
      `M ${fromX} ${fromY} L ${fromX} ${jogY} L ${gutterX} ${jogY} L ${gutterX} ${busY}`,
    ]
    const targets = child.topNodes.map((card) => ({
      x: child.offsetX + card.x + card.width / 2,
      y: child.offsetY + card.y,
    }))
    const xs = [gutterX, ...targets.map((target) => target.x)]
    const busMin = Math.min(...xs)
    const busMax = Math.max(...xs)
    if (busMax - busMin > 0.5) {
      paths.push(`M ${busMin} ${busY} L ${busMax} ${busY}`)
    }
    for (const target of targets) {
      paths.push(`M ${target.x} ${busY} L ${target.x} ${target.y}`)
    }
    links.push({
      id: `${parent.id}->${child.id}`,
      fromId: parent.id,
      toId: child.id,
      fromDepth: parent.depth,
      toDepth: child.depth,
      paths,
      dots: targets.map((target) => ({ x: target.x, y: target.y })),
    })
  }

  links.sort(
    (a, b) =>
      a.toDepth - b.toDepth ||
      a.fromId.localeCompare(b.fromId) ||
      a.toId.localeCompare(b.toId),
  )

  const bands = [...panels.values()].sort(
    (a, b) =>
      a.depth - b.depth ||
      a.offsetX - b.offsetX ||
      a.id.localeCompare(b.id),
  )
  const width = bands.reduce((max, panel) => Math.max(max, panel.offsetX + panel.worldW), 0)
  const height = bands.reduce((max, panel) => Math.max(max, panel.offsetY + panel.worldH), 0)
  return { width, height, bands, links }
}
