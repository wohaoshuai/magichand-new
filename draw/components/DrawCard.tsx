import { memo, useLayoutEffect, useRef, type CSSProperties } from 'react'
import type { CardDisplayMode, DrawNode } from '../types'
import {
  CARD_H,
  CARD_W,
  ULTRA_CARD_H_SINGLE,
  graphModels,
  graphStepCounts,
  nodeRect,
  nodeX,
  nodeY,
  phaseById,
  shortPhaseLabel,
  ultraCardMetrics,
  type GraphGeometry,
} from '../graph-model'

interface DrawCardProps {
  node: DrawNode
  active: boolean
  interactive: boolean
  /** Canvas scale: scales card geometry and typography (Magic Hand style). */
  scale?: number
  /** Card density scale: higher packs cards tighter; defaults to 100%. */
  density?: number
  /** Standard plates or title-only ultra-compact labels. */
  cardMode?: CardDisplayMode
  /** Shared per-graph grid geometry (adaptive column/row sizes in ultra mode). */
  geometry?: GraphGeometry
  /** True when this card's child expansion is currently open in the tree. */
  expanded?: boolean
  onCardClick?: (node: DrawNode, rect: DOMRect) => void
  onCardHover?: (id: string | null) => void
  onCardFocus?: (node: DrawNode) => void
}

/** One graph plate. Kept separate from edge/layer rendering so card UI tasks
 *  and canvas/edge tasks can evolve in parallel. */
export const DrawCard = memo(function DrawCard({
  node,
  active,
  interactive,
  scale = 1,
  density = 1,
  cardMode = 'standard',
  geometry,
  expanded = false,
  onCardClick,
  onCardHover,
  onCardFocus,
}: DrawCardProps) {
  const promptRef = useRef<HTMLSpanElement>(null)
  const ultra = cardMode === 'ultra'
  const metrics =
    cardMode === 'ultra'
      ? ultraCardMetrics(node)
      : { width: CARD_W, height: CARD_H }
  const rect = geometry
    ? nodeRect(node, geometry)
    : {
        left: nodeX(node, density, cardMode),
        top: nodeY(node, density, cardMode),
        width: metrics.width,
        height: metrics.height,
      }
  const ultraWrap = ultra && metrics.height > ULTRA_CARD_H_SINGLE
  const phase = phaseById.get(node.phase)
  const isNote = node.kind === 'note'
  const isContract = node.kind === 'contract'
  const isItem = node.kind === 'item'
  const isWorkflow = Boolean(node.graph && graphModels[node.graph])
  const isPoints = !isWorkflow && !isItem && !isContract && Boolean(node.points?.length)
  const steps = isWorkflow && node.graph ? graphStepCounts[node.graph] ?? 0 : 0

  // Titles are clamped to two lines. Toggle the helper class on the prompt
  // element directly instead of storing React state: a dense board can have
  // hundreds of cards, and per-card state updates would cause a second render
  // pass just to add a class. Wrapping depends on the title/card mode, not on
  // zoom scale (font-size and box scale together), so zooming skips measurement.
  useLayoutEffect(() => {
    const element = promptRef.current
    if (!element) return
    if (ultra) {
      element.classList.remove('is-two-line-title')
      return
    }
    const lineHeight = parseFloat(window.getComputedStyle(element).lineHeight) || 12.76
    element.classList.toggle('is-two-line-title', element.offsetHeight > lineHeight * 1.5)
  }, [node.title, cardMode, ultra])

  return (
    <button
      type="button"
      className={`draw-card${active ? ' is-active' : ''}${expanded ? ' is-expanded' : ''}${node.optional ? ' is-optional' : ''}${isNote ? ' is-note' : ''}${isContract ? ' is-contract' : ''}${isItem ? ' is-item' : ''}${isPoints ? ' is-points' : ''}${isWorkflow ? ' is-workflow' : ''}${ultra ? ' is-ultra' : ''}${ultraWrap ? ' is-ultra-wrap' : ''}`}
      data-node-id={node.id}
      data-phase={node.phase}
      data-card-mode={cardMode}
      aria-expanded={isItem ? undefined : Boolean(expanded)}
      style={{
        left: rect.left * scale,
        top: rect.top * scale,
        width: rect.width * scale,
        height: rect.height * scale,
        '--draw-scale': scale,
      } as CSSProperties}
      onClick={(event) => onCardClick?.(node, event.currentTarget.getBoundingClientRect())}
      onMouseEnter={() => onCardHover?.(node.id)}
      onMouseLeave={() => onCardHover?.(null)}
      onFocus={() => {
        onCardHover?.(node.id)
        onCardFocus?.(node)
      }}
      onBlur={() => onCardHover?.(null)}
      tabIndex={interactive ? 0 : -1}
      aria-label={
        isWorkflow
          ? `${node.title} workflow. Open ${steps} steps`
          : `${node.kicker}: ${node.title}`
      }
      title={
        isItem
          ? 'Click to view the full detail'
          : expanded
            ? 'Click to collapse this branch'
            : isWorkflow
              ? 'Click to expand workflow graph'
              : isContract
                ? 'Click to expand item graph'
                : isPoints
                  ? 'Click to expand key points'
                  : 'Click to expand detail graph'
      }
    >
      {!ultra && (
        <span className="draw-card__head">
          <span className="draw-card__ordinal">
            {isNote ? 'NOTE' : node.label ?? String(node.order).padStart(2, '0')}
          </span>
          <span className="draw-card__meta">
            {expanded && (
              <span className="draw-card__expanded" aria-hidden="true">▾</span>
            )}
            {node.optional && <span className="draw-card__pill draw-card__pill--muted">Optional</span>}
            <span className="draw-card__pill">
              <i className="draw-card__dot" aria-hidden="true" />
              {shortPhaseLabel(phase, node.phase)}
            </span>
          </span>
        </span>
      )}
      <span className="draw-card__prompt" ref={promptRef}>{node.title}</span>
      {!ultra && (
        <span className="draw-card__foot">
          <span className="draw-card__foot-label">
            {isWorkflow
              ? `Workflow · ${steps} steps`
              : isNote
                ? 'Guardrails'
                : isContract
                  ? 'Contract'
                  : isItem
                    ? node.order > 0
                      ? 'Item'
                      : 'Group'
                    : isPoints
                      ? `Points · ${node.points?.length ?? 0}`
                      : 'Detail'}
          </span>
          <span className="draw-card__foot-text">{node.summary}</span>
        </span>
      )}
    </button>
  )
})
