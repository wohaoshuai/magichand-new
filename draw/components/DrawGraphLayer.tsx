import { memo, useCallback, useMemo, useState, type CSSProperties } from 'react'
import { edgePathBetween, graphGeometry, nodeRect } from '../graph-model'
import {
  drawEdgeKeys,
  type DrawLiveEdgeMark,
  type DrawLiveNodeMark,
} from '../live-crud'
import type {
  CardDisplayMode,
  DrawGraphDef,
  DrawNode,
  GraphModel,
  Rect,
  Vec2,
} from '../types'
import type { DrawNodeRun } from '../node-runs'
import type { RunAggregate } from '../run-aggregate'
import { DrawCard } from './DrawCard'

const ROOT_LAYER_ID = '__root__'

export interface GraphLayerProps {
  model: GraphModel
  view: { x: number; y: number; scale: number }
  className?: string
  origin?: Vec2 | null
  activeId: string | null
  interactive: boolean
  /** Card density scale: higher packs cards tighter; defaults to 100%. */
  density?: number
  /** Standard plates or title-only ultra-compact labels. */
  cardMode?: CardDisplayMode
  depth?: number
  /** Expansion node id for multi-branch trees. */
  expansionId?: string
  /** Layer offset in the shared tree camera world (used for imperative pan). */
  offsetX?: number
  offsetY?: number
  /** Cards in this graph whose child expansion is open. */
  expandedIds?: ReadonlySet<string>
  /** Latest RUN snapshots keyed by node id for this graph. */
  nodeRuns?: Record<string, DrawNodeRun>
  /** Aggregated descendant RUN statuses keyed by parent node id for this graph. */
  runAggregates?: Record<string, RunAggregate>
  /** Transient live CRUD node marks (create/update/delete transitions). */
  liveNodes?: Record<string, DrawLiveNodeMark>
  /** Transient live CRUD edge marks keyed by drawEdgeKeys(). */
  liveEdges?: Record<string, DrawLiveEdgeMark>
  onCardClick?: (expansionId: string, node: DrawNode, rect: Rect) => void
  onCardFocus?: (expansionId: string, node: DrawNode) => void
  onCardHover?: (expansionId: string, nodeId: string | null) => void
  onCardContextMenu?: (
    expansionId: string,
    node: DrawNode,
    x: number,
    y: number,
  ) => void
}

/** A single positioned graph layer: SVG edges plus its card buttons. */
export const GraphLayer = memo(function GraphLayer({
  model,
  view,
  className,
  origin,
  activeId,
  interactive,
  density = 1,
  cardMode = 'standard',
  depth,
  expansionId,
  offsetX = 0,
  offsetY = 0,
  expandedIds,
  nodeRuns,
  runAggregates,
  liveNodes,
  liveEdges,
  onCardClick,
  onCardFocus,
  onCardHover,
  onCardContextMenu,
}: GraphLayerProps) {
  // Hover is local to this layer: moving across cards only re-renders this
  // layer's edges/cards, never the whole app (top bar, composer, other layers).
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const effectiveActiveId = hoveredId ?? activeId
  // `loadDocument` mutates the exported start model in place so imported
  // references stay live; depend on the replaced nodes/edges arrays as well
  // as the model identity so switching boards always recomputes geometry.
  const geometry = useMemo(
    () => graphGeometry(model, density, cardMode),
    [model, model.nodes, model.cols, model.rows, density, cardMode],
  )
  const scale = view.scale || 1
  const scaledWidth = geometry.width * scale
  const scaledHeight = geometry.height * scale
  const edgeKeys = useMemo(() => drawEdgeKeys(model.edges), [model.edges])
  // Edge path geometry only depends on the model + density/card mode. Hover
  // and camera updates change the hot class, not the SVG path data.
  const edges = useMemo(
    () =>
      model.edges.map((edge) => {
        const from = model.nodeById.get(edge.from)
        const to = model.nodeById.get(edge.to)
        return {
          edge,
          optional: edge.kind === 'optional',
          d: from && to ? edgePathBetween(from, to, density, cardMode, geometry) : edge.d,
        }
      }),
    [model, model.edges, model.nodes, density, cardMode, geometry],
  )
  // Delete ghosts keep their pre-change coordinates for one exit transition;
  // the live model itself has already dropped them.
  const liveGhosts = useMemo(() => {
    const previousGeometries = new Map<DrawGraphDef, ReturnType<typeof graphGeometry>>()
    const previousGeometry = (graph: DrawGraphDef) => {
      let value = previousGeometries.get(graph)
      if (!value) {
        value = graphGeometry(
          {
            nodes: graph.nodes,
            cols: Math.max(1, ...graph.nodes.map((node) => node.col + 1)),
            rows: Math.max(1, ...graph.nodes.map((node) => node.row + 1)),
          },
          density,
          cardMode,
        )
        previousGeometries.set(graph, value)
      }
      return value
    }
    const ghostNodes: Array<{ mark: DrawLiveNodeMark; rect: Rect }> = []
    if (liveNodes) {
      for (const [nodeId, mark] of Object.entries(liveNodes)) {
        if (mark.kind !== 'delete' || model.nodeById.has(nodeId)) continue
        const prevGraph = mark.previousGraph
        const rect = prevGraph
          ? nodeRect(mark.node, previousGeometry(prevGraph))
          : nodeRect(
              mark.node,
              graphGeometry(
                {
                  nodes: [mark.node],
                  cols: Math.max(1, mark.node.col + 1),
                  rows: Math.max(1, mark.node.row + 1),
                },
                density,
                cardMode,
              ),
            )
        ghostNodes.push({ mark, rect })
      }
    }
    const ghostEdges: Array<{
      key: string
      mark: DrawLiveEdgeMark
      d: string
      optional: boolean
    }> = []
    if (liveEdges) {
      const currentKeys = new Set(edgeKeys)
      for (const [key, mark] of Object.entries(liveEdges)) {
        if (mark.kind !== 'delete' || currentKeys.has(key)) continue
        const prevGraph = mark.previousGraph
        if (!prevGraph) continue
        const from = prevGraph.nodes.find((node) => node.id === mark.from)
        const to = prevGraph.nodes.find((node) => node.id === mark.to)
        if (!from || !to) continue
        ghostEdges.push({
          key,
          mark,
          d: edgePathBetween(from, to, density, cardMode, previousGeometry(prevGraph)),
          optional: mark.edge.kind === 'optional',
        })
      }
    }
    return { ghostNodes, ghostEdges }
  }, [liveNodes, liveEdges, model, model.nodes, edgeKeys, density, cardMode])
  const layerId = expansionId ?? ROOT_LAYER_ID
  const handleCardClick = useCallback(
    (node: DrawNode, rect: Rect) => onCardClick?.(layerId, node, rect),
    [layerId, onCardClick],
  )
  const handleCardHover = useCallback(
    (id: string | null) => {
      setHoveredId(id)
      onCardHover?.(layerId, id)
    },
    [layerId, onCardHover],
  )
  const handleCardFocus = useCallback(
    (node: DrawNode) => onCardFocus?.(layerId, node),
    [layerId, onCardFocus],
  )
  const handleCardContextMenu = useCallback(
    (node: DrawNode, x: number, y: number) =>
      onCardContextMenu?.(layerId, node, x, y),
    [layerId, onCardContextMenu],
  )
  return (
    <div
      className={`draw-layer ${className ?? ''}`.trim()}
      data-layer-depth={depth}
      data-expansion-id={expansionId}
      data-offset-x={offsetX}
      data-offset-y={offsetY}
      style={{
        width: scaledWidth,
        height: scaledHeight,
        // Magic Hand-style scaling: lay the layer, cards and typography out at
        // the scaled size (crisp at any zoom, including Safari/iPadOS); the
        // transform only translates for panning.
        transform: `translate3d(${view.x}px, ${view.y}px, 0)`,
        '--draw-scale': scale,
      } as CSSProperties}
    >
      <div
        className="draw-graph"
        style={{
          width: scaledWidth,
          height: scaledHeight,
          transformOrigin: origin ? `${origin.x * scale}px ${origin.y * scale}px` : '50% 50%',
        }}
      >
        <svg
          className="draw-edges"
          width={scaledWidth}
          height={scaledHeight}
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          aria-hidden="true"
        >
          {edges.map(({ edge, optional, d }, index) => {
            const hot = effectiveActiveId !== null && (edge.from === effectiveActiveId || edge.to === effectiveActiveId)
            const edgeKey = edgeKeys[index] ?? ''
            const rawLive = liveEdges?.[edgeKey]
            const live = rawLive && rawLive.kind !== 'delete' ? rawLive : null
            return (
              <g
                key={`${edge.from}-${edge.to}-${edge.index}`}
                className={`draw-edge-group${optional ? ' is-optional' : ''}${hot ? ' is-hot' : ''}${live ? ` is-live-${live.kind}` : ''}`}
                data-edge-key={edgeKey}
              >
                <path
                  className={`draw-edge${optional ? ' is-optional' : ''}${hot ? ' is-hot' : ''}${live ? ` is-live-${live.kind}` : ''}`}
                  d={d}
                  pathLength={live?.kind === 'create' ? 1 : undefined}
                />
                {live?.kind === 'update' && (
                  <path
                    key={`live-edge-${live.at}`}
                    className={`draw-edge draw-edge--live-update${optional ? ' is-optional' : ''}`}
                    d={d}
                  />
                )}
                <path className="draw-edge-hit" d={d} />
              </g>
            )
          })}
          {liveGhosts.ghostEdges.map(({ key, mark, d, optional }) => (
            <g
              key={`ghost-edge-${key}-${mark.at}`}
              className={`draw-edge-group is-ghost is-live-delete${optional ? ' is-optional' : ''}`}
              data-edge-key={key}
            >
              <path
                className={`draw-edge draw-edge--live-delete${optional ? ' is-optional' : ''}`}
                d={d}
              />
            </g>
          ))}
        </svg>

        {model.nodes.map((node) => (
          <DrawCard
            key={node.id}
            node={node}
            scale={scale}
            active={effectiveActiveId === node.id}
            interactive={interactive}
            expanded={Boolean(expandedIds?.has(node.id))}
            density={density}
            cardMode={cardMode}
            geometry={geometry}
            run={nodeRuns?.[node.id]}
            runAggregate={runAggregates?.[node.id] ?? null}
            live={liveNodes?.[node.id] ?? null}
            onCardClick={handleCardClick}
            onCardHover={handleCardHover}
            onCardFocus={handleCardFocus}
            onCardContextMenu={handleCardContextMenu}
          />
        ))}
        {liveGhosts.ghostNodes.map(({ mark, rect }) => (
          <DrawCard
            key={`ghost-${mark.node.id}-${mark.at}`}
            node={mark.node}
            scale={scale}
            active={false}
            interactive={false}
            density={density}
            cardMode={cardMode}
            rectOverride={rect}
            live={mark}
            ghost
          />
        ))}
      </div>
    </div>
  )
}, function areGraphLayerPropsEqual(previous: GraphLayerProps, next: GraphLayerProps) {
  return (
    previous.model === next.model &&
    previous.model.nodes === next.model.nodes &&
    previous.model.edges === next.model.edges &&
    previous.view.x === next.view.x &&
    previous.view.y === next.view.y &&
    previous.view.scale === next.view.scale &&
    previous.className === next.className &&
    (previous.origin === next.origin ||
      (!!previous.origin &&
        !!next.origin &&
        previous.origin.x === next.origin.x &&
        previous.origin.y === next.origin.y)) &&
    previous.activeId === next.activeId &&
    previous.interactive === next.interactive &&
    (previous.density ?? 1) === (next.density ?? 1) &&
    (previous.cardMode ?? 'standard') === (next.cardMode ?? 'standard') &&
    previous.depth === next.depth &&
    previous.expansionId === next.expansionId &&
    (previous.offsetX ?? 0) === (next.offsetX ?? 0) &&
    (previous.offsetY ?? 0) === (next.offsetY ?? 0) &&
    previous.expandedIds === next.expandedIds &&
    previous.nodeRuns === next.nodeRuns &&
    previous.runAggregates === next.runAggregates &&
    previous.liveNodes === next.liveNodes &&
    previous.liveEdges === next.liveEdges &&
    previous.onCardClick === next.onCardClick &&
    previous.onCardFocus === next.onCardFocus &&
    previous.onCardHover === next.onCardHover &&
    previous.onCardContextMenu === next.onCardContextMenu
  )
})
