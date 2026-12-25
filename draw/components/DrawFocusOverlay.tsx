import type { ReactNode, RefObject } from 'react'
import { FOCUS_SCALE } from '../focus'
import { phaseById } from '../graph-model'
import type { DrawNode, GraphModel, Rect } from '../types'

interface DrawFocusOverlayProps {
  selectedNode: DrawNode
  focusPhase: 'origin' | 'open' | 'closing'
  focusRect: Rect
  focusTarget: Rect
  focusContextTitle: string
  activeModel: GraphModel
  stepIndex: number
  focusRailItems: DrawNode[]
  focusInfoRef: RefObject<HTMLDivElement | null>
  copied: boolean
  closeDetail: () => void
  copySelectedDetail: () => void
  goToStep: (offset: number) => void
  selectDetailNode: (id: string) => void
}

function ListBlock({ items }: { items?: string[] }) {
  if (!items || items.length === 0) return null
  return (
    <ul className="draw-list">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  )
}

function DetailSection({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <section className="draw-focus-section">
      <h3>{title}</h3>
      {children}
    </section>
  )
}

function PermissionGroup({
  label,
  items,
  tone,
}: {
  label: string
  items?: string[]
  tone?: 'read' | 'write' | 'deny'
}) {
  if (!items || items.length === 0) return null
  return (
    <div className={`draw-permission-group${tone ? ` is-${tone}` : ''}`}>
      <h4>
        <span className="draw-permission-mark" aria-hidden="true" />
        {label}
      </h4>
      <ListBlock items={items} />
    </div>
  )
}

/** Magic Hand-style morphing detail dialog for the selected atom card. */
export function DrawFocusOverlay({
  selectedNode,
  focusPhase,
  focusRect,
  focusTarget,
  focusContextTitle,
  activeModel,
  stepIndex,
  focusRailItems,
  focusInfoRef,
  copied,
  closeDetail,
  copySelectedDetail,
  goToStep,
  selectDetailNode,
}: DrawFocusOverlayProps) {
  const hasSummary = Boolean(selectedNode.summary?.trim())
  const hasPermissions = Boolean(
    selectedNode.reads?.length ||
      selectedNode.writes?.length ||
      selectedNode.apis?.length ||
      selectedNode.forbidden?.length,
  )
  const hasSections = Boolean(
    selectedNode.points?.length ||
      selectedNode.inputs?.length ||
      selectedNode.outputs?.length ||
      hasPermissions ||
      selectedNode.rules?.length ||
      selectedNode.gates?.length ||
      selectedNode.failures?.length,
  )

  return (
    <div
      className={`draw-focus-layer is-${focusPhase}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="draw-focus-title"
    >
      <div className="draw-focus-hit" role="presentation" onMouseDown={closeDetail} />

      <div
        className="draw-focus-bar"
        style={{
          left: focusTarget.left,
          top: focusTarget.top - 40 * Math.min(FOCUS_SCALE, 1.5),
          width: focusTarget.width,
        }}
      >
        <div className="draw-focus-bar__context">
          <span className="draw-focus-bar__graph">{focusContextTitle}</span>
          <span className="draw-focus-bar__slash" aria-hidden="true">/</span>
          <span className="draw-focus-bar__node">{selectedNode.title}</span>
        </div>
        <div className="draw-focus-bar__actions">
          {selectedNode.order > 0 && activeModel.sequence.length > 1 && (
            <>
              <button
                type="button"
                className="draw-focus-copy"
                onClick={() => goToStep(-1)}
                disabled={stepIndex <= 0}
                aria-label="上一步"
                title="上一步"
              >
                ←<span className="draw-focus-copy__label">上一步</span>
              </button>
              <button
                type="button"
                className="draw-focus-copy"
                onClick={() => goToStep(1)}
                disabled={stepIndex < 0 || stepIndex >= activeModel.sequence.length - 1}
                aria-label="下一步"
                title="下一步"
              >
                <span className="draw-focus-copy__label">下一步</span>→
              </button>
            </>
          )}
          <button
            type="button"
            className="draw-focus-copy"
            onClick={() => void copySelectedDetail()}
            title="复制当前详情文本"
          >
            <span>{copied ? '已复制' : '复制'}</span>
          </button>
          <button
            type="button"
            className="draw-focus-close"
            onClick={closeDetail}
            aria-label="关闭详情"
            title="关闭"
          >
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" /></svg>
          </button>
        </div>
      </div>

      <div
        className={`draw-focus-figure is-${focusPhase}`}
        style={{
          left: focusRect.left,
          top: focusRect.top,
          width: focusRect.width,
          height: focusRect.height,
        }}
      >
        <div className="draw-focus-info" ref={focusInfoRef}>
          <div className="draw-focus-info__inner">
            <div className="draw-focus-meta">
              <span>{selectedNode.kicker}</span>
              <span className="draw-focus-meta__sep" aria-hidden="true">/</span>
              <span>{phaseById.get(selectedNode.phase)?.label ?? selectedNode.phase}</span>
              {selectedNode.optional && <span className="draw-focus-badge">optional</span>}
              {selectedNode.order > 0 && (
                <span className="draw-focus-meta__count">
                  {stepIndex + 1} / {activeModel.sequence.length}
                </span>
              )}
            </div>
            <h2 id="draw-focus-title" className="draw-focus-title">{selectedNode.title}</h2>
            {hasSummary && <p className="draw-focus-summary">{selectedNode.summary}</p>}

            {hasSections && (
            <div className="draw-focus-sections">
              {selectedNode.points?.length ? (
                <section className="draw-focus-section draw-focus-section--points">
                  <ListBlock items={selectedNode.points} />
                </section>
              ) : null}
              {selectedNode.inputs?.length ? (
                <DetailSection title="输入">
                  <ListBlock items={selectedNode.inputs} />
                </DetailSection>
              ) : null}
              {selectedNode.outputs?.length ? (
                <DetailSection title="输出">
                  <ListBlock items={selectedNode.outputs} />
                </DetailSection>
              ) : null}
              {hasPermissions ? (
                <DetailSection title="数据权限">
                  <div className="draw-permissions">
                    <PermissionGroup label="允许读取" items={selectedNode.reads} tone="read" />
                    <PermissionGroup label="允许写入" items={selectedNode.writes} tone="write" />
                    <PermissionGroup label="接口 / 数据源" items={selectedNode.apis} />
                    <PermissionGroup label="禁止" items={selectedNode.forbidden} tone="deny" />
                  </div>
                </DetailSection>
              ) : null}
              {selectedNode.rules?.length ? (
                <DetailSection title="规则 / 处理">
                  <ListBlock items={selectedNode.rules} />
                </DetailSection>
              ) : null}
              {selectedNode.gates?.length ? (
                <DetailSection title="质量门禁">
                  <ListBlock items={selectedNode.gates} />
                </DetailSection>
              ) : null}
              {selectedNode.failures?.length ? (
                <DetailSection title="失败与降级">
                  <ListBlock items={selectedNode.failures} />
                </DetailSection>
              ) : null}
            </div>
            )}
          </div>
        </div>
      </div>

      {focusRailItems.length > 0 && (
        <div
          className="draw-focus-rail"
          style={{
            left: focusTarget.left,
            top: focusTarget.top + focusTarget.height + 16 * Math.min(FOCUS_SCALE, 1.25),
            width: focusTarget.width,
          }}
          aria-label="同组条目"
        >
          <div className="draw-focus-rail__tile is-id" aria-hidden="true">
            <span className="draw-focus-rail__kicker">{selectedNode.kicker}</span>
            <span className="draw-focus-rail__big">{String(stepIndex + 1).padStart(2, '0')}</span>
          </div>
          {focusRailItems.map((node) => {
            const nodeIndex = activeModel.sequence.findIndex((entry) => entry.id === node.id)
            return (
              <button
                key={node.id}
                type="button"
                className="draw-focus-rail__tile"
                onClick={() => selectDetailNode(node.id)}
                title={node.title}
              >
                <span className="draw-focus-rail__kicker">
                  {String(nodeIndex + 1).padStart(2, '0')}
                </span>
                <span className="draw-focus-rail__text">{node.title}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  
  )
}
