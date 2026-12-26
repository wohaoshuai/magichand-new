import { memo, useLayoutEffect, useRef, type CSSProperties } from 'react'
import type { DrawLiveNodeMark } from '../live-crud'
import type { RunAggregate } from '../run-aggregate'
import type { CardDisplayMode, DrawNode, Rect } from '../types'
import {
  drawRunProgressPercent,
  drawRunStatusLabel,
  isDrawRunActive,
  type DrawNodeRun,
} from '../node-runs'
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
  /** Latest RUN/task progress for this node, when it has been run. */
  run?: DrawNodeRun | null
  /** Aggregated RUN state of cards inside this card's child graph (and deeper). */
  runAggregate?: RunAggregate | null
  /** Transient live CRUD mark (create/update/delete transition). */
  live?: DrawLiveNodeMark | null
  /** Ghost copy rendered only while a deleted card plays its exit transition. */
  ghost?: boolean
  /** Explicit card geometry override for delete ghosts (old grid position). */
  rectOverride?: Rect
  onCardClick?: (node: DrawNode, rect: DOMRect) => void
  onCardHover?: (id: string | null) => void
  onCardFocus?: (node: DrawNode) => void
  onCardContextMenu?: (node: DrawNode, x: number, y: number) => void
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
  run,
  runAggregate,
  live,
  ghost = false,
  rectOverride,
  onCardClick,
  onCardHover,
  onCardFocus,
  onCardContextMenu,
}: DrawCardProps) {
  const promptRef = useRef<HTMLSpanElement>(null)
  const ultra = cardMode === 'ultra'
  const metrics =
    cardMode === 'ultra'
      ? ultraCardMetrics(node)
      : { width: CARD_W, height: CARD_H }
  const rect =
    rectOverride ??
    (geometry
      ? nodeRect(node, geometry)
      : {
          left: nodeX(node, density, cardMode),
          top: nodeY(node, density, cardMode),
          width: metrics.width,
          height: metrics.height,
        })
  const ultraWrap = ultra && metrics.height > ULTRA_CARD_H_SINGLE
  // Position-only updates animate as a reorg glide, not an UPD flash/badge.
  const visibleLive = live && !live.positionOnly ? live : null
  const phase = phaseById.get(node.phase)
  const isNote = node.kind === 'note'
  const isContract = node.kind === 'contract'
  const isItem = node.kind === 'item'
  const isWorkflow = Boolean(node.graph && graphModels[node.graph])
  const isPoints = !isWorkflow && !isItem && !isContract && Boolean(node.points?.length)
  const steps = isWorkflow && node.graph ? graphStepCounts[node.graph] ?? 0 : 0
  const runActive = run ? isDrawRunActive(run.status) : false
  const agg = runAggregate ?? null
  const aggActive = agg ? isDrawRunActive(agg.status) : false
  const runPercent = run ? drawRunProgressPercent(run) : null
  const runLabel = run
    ? `${drawRunStatusLabel(run.status)}${run.detail ? ` · ${run.detail}` : ''}${
        run.todosTotal > 0 ? ` (${run.todosDone}/${run.todosTotal})` : ''
      }`
    : ''
  const runChipText = !run
    ? ''
    : run.status === 'queued'
      ? 'WAIT'
      : run.status === 'running'
        ? runPercent !== null
          ? `RUN ${runPercent}%`
          : 'RUN'
        : run.status === 'done'
          ? 'DONE'
          : run.status === 'error'
            ? 'ERR'
            : 'STOP'
  const runFootLabel = !run
    ? ''
    : run.status === 'queued'
      ? 'Queued'
      : run.status === 'running'
        ? runPercent !== null
          ? `Running · ${runPercent}%`
          : 'Running'
        : run.status === 'done'
          ? 'Done'
          : run.status === 'error'
            ? 'Failed'
            : 'Stopped'
  const runFootText = !run
    ? ''
    : runActive
      ? run.detail || node.summary
      : run.status === 'error'
        ? run.error || run.detail || node.summary
        : run.outcome || run.detail || node.summary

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
      className={`draw-card${active ? ' is-active' : ''}${expanded ? ' is-expanded' : ''}${node.optional ? ' is-optional' : ''}${isNote ? ' is-note' : ''}${isContract ? ' is-contract' : ''}${isItem ? ' is-item' : ''}${isPoints ? ' is-points' : ''}${isWorkflow ? ' is-workflow' : ''}${ultra ? ' is-ultra' : ''}${ultraWrap ? ' is-ultra-wrap' : ''}${run ? ` is-run-${run.status}` : ''}${runActive ? ' is-running' : ''}${agg ? ` is-agg-${agg.status}${aggActive ? ' is-agg-active' : ''}` : ''}${visibleLive ? ` is-live-${visibleLive.kind}` : ''}${ghost ? ' is-live-ghost' : ''}`}
      data-node-id={node.id}
      data-live-kind={visibleLive?.kind}
      data-live-ghost={ghost ? 'true' : undefined}
      data-phase={node.phase}
      data-card-mode={cardMode}
      data-run-status={run?.status}
      data-agg-status={agg?.status}
      data-agg-total={agg ? agg.total : undefined}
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
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onCardContextMenu?.(node, event.clientX, event.clientY)
      }}
      tabIndex={interactive ? 0 : -1}
      aria-label={
        (isWorkflow
          ? `${node.title} workflow. Open ${steps} steps`
          : `${node.kicker}: ${node.title}`) +
        (run ? ` — ${runLabel}` : '') +
        (agg ? ` — ${agg.summary}` : '')
      }
      title={
        (isItem
          ? 'Click to view the full detail'
          : expanded
            ? 'Click to collapse this branch'
            : isWorkflow
              ? 'Click to expand workflow graph'
              : isContract
                ? 'Click to expand item graph'
                : isPoints
                  ? 'Click to expand key points'
                  : 'Click to expand detail graph') +
        (run ? ` · ${runLabel}` : '') +
        (agg ? ` · ${agg.summary}` : '')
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
            {run && (
              <span
                className={`draw-card__run-chip is-${run.status}`}
                title={runLabel}
              >
                <i aria-hidden="true" />
                {runChipText}
              </span>
            )}
            {agg && (
              <span
                key={`agg-${agg.status}-${agg.active}-${agg.total}`}
                className={`draw-card__run-chip draw-card__run-chip--agg is-${agg.status}`}
                data-agg-status={agg.status}
                title={agg.summary}
              >
                <i aria-hidden="true" />
                {agg.label}
              </span>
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
            {run
              ? runFootLabel
              : isWorkflow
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
          <span className="draw-card__foot-text">{run ? runFootText : node.summary}</span>
        </span>
      )}
      {run && ultra && (
        <span className={`draw-card__run-ultra is-${run.status}`} aria-hidden="true" />
      )}
      {agg && ultra && !run && (
        <span
          className={`draw-card__run-ultra draw-card__run-ultra--agg is-${agg.status}`}
          data-agg-status={agg.status}
          aria-hidden="true"
        />
      )}
      {run && runActive && (
        <span
          className={`draw-card__run-live is-${run.status}${runPercent === null ? ' is-indeterminate' : ''}`}
          aria-hidden="true"
        >
          <span className="draw-card__run-scan" />
          <span
            className="draw-card__run-bar"
            style={runPercent === null ? undefined : { width: `${Math.max(6, runPercent)}%` }}
          />
        </span>
      )}
      {visibleLive && (
        <span
          key={`live-flash-${visibleLive.at}`}
          className={`draw-card__live-flash is-${visibleLive.kind}`}
          aria-hidden="true"
        />
      )}
      {visibleLive && (
        <span
          key={`live-badge-${visibleLive.at}`}
          className={`draw-card__live-badge is-${visibleLive.kind}`}
          aria-hidden="true"
        >
          <i aria-hidden="true">{visibleLive.kind === 'create' ? '+' : visibleLive.kind === 'update' ? '~' : '−'}</i>
          {visibleLive.kind === 'create' ? 'NEW' : visibleLive.kind === 'update' ? 'UPD' : 'DEL'}
        </span>
      )}
    </button>
  )
})
