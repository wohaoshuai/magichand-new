import { memo, useCallback, useMemo, useState, type CSSProperties } from 'react'
import { edgePathBetween, graphGeometry } from '../graph-model'
import type { CardDisplayMode, DrawNode, GraphModel, Rect, Vec2 } from '../types'
import type { DrawNodeRun } from '../node-runs'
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
          {edges.map(({ edge, optional, d }) => {
            const hot = effectiveActiveId !== null && (edge.from === effectiveActiveId || edge.to === effectiveActiveId)
            return (
              <g
                key={`${edge.from}-${edge.to}-${edge.index}`}
                className={`draw-edge-group${optional ? ' is-optional' : ''}${hot ? ' is-hot' : ''}`}
              >
                <path
                  className={`draw-edge${optional ? ' is-optional' : ''}${hot ? ' is-hot' : ''}`}
                  d={d}
                />
                <path className="draw-edge-hit" d={d} />
              </g>
            )
          })}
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
            onCardClick={handleCardClick}
            onCardHover={handleCardHover}
            onCardFocus={handleCardFocus}
            onCardContextMenu={handleCardContextMenu}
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
    previous.onCardClick === next.onCardClick &&
    previous.onCardFocus === next.onCardFocus &&
    previous.onCardHover === next.onCardHover &&
    previous.onCardContextMenu === next.onCardContextMenu
  )
})
