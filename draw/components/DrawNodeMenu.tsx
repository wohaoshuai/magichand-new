import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DrawNode } from '../types'
import {
  drawRunStatusLabel,
  isDrawRunActive,
  type DrawNodeRun,
} from '../node-runs'

/**
 * Swallow the click synthesized by the pointer gesture that just dismissed the
 * menu, so closing on pointerdown never activates the card/canvas underneath.
 */
function swallowNextClick(): void {
  let fallback = 0
  let done = false
  const cleanup = () => {
    if (done) return
    done = true
    window.removeEventListener('click', swallow, true)
    window.removeEventListener('pointerdown', cleanupOnNext, true)
    window.removeEventListener('pointercancel', cleanupOnNext, true)
    window.clearTimeout(fallback)
  }
  const swallow = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    cleanup()
  }
  const cleanupOnNext = () => cleanup()
  window.addEventListener('click', swallow, true)
  window.addEventListener('pointerdown', cleanupOnNext, true)
  window.addEventListener('pointercancel', cleanupOnNext, true)
  // Fallback for gestures that never synthesize a click (e.g. a drag).
  fallback = window.setTimeout(cleanup, 800)
}

interface DrawNodeMenuProps {
  node: DrawNode
  run?: DrawNodeRun
  boundTreeName?: string
  /** Viewport coordinates of the right-click. */
  x: number
  y: number
  onRun: () => void
  onClose: () => void
}

/** Glass right-click menu for a draw node, matching the canvas chrome. */
export function DrawNodeMenu({
  node,
  run,
  boundTreeName,
  x,
  y,
  onRun,
  onClose,
}: DrawNodeMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  // Closing on pointerdown makes "tap anywhere else" cancel the menu
  // immediately. The trailing click from the gesture that opened the menu has
  // no catcher pointerdown (and is swallowed), so it cannot close/reopen it.
  const [position, setPosition] = useState({ left: x, top: y })
  const active = isDrawRunActive(run?.status)

  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    const rect = menu.getBoundingClientRect()
    const margin = 10
    const left = Math.min(Math.max(margin, x), Math.max(margin, window.innerWidth - rect.width - margin))
    const top = Math.min(Math.max(margin, y), Math.max(margin, window.innerHeight - rect.height - margin))
    setPosition({ left, top })
  }, [x, y, node.id, run?.status, boundTreeName])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  let statusLine: string | null = null
  if (run) {
    statusLine = drawRunStatusLabel(run.status)
    if (active && run.detail) statusLine += ` · ${run.detail}`
    if (run.todosTotal > 0) statusLine += ` (${run.todosDone}/${run.todosTotal})`
    if (run.status === 'error' && run.error) statusLine = `运行失败 · ${run.error}`
  }

  return (
    <div className="draw-node-menu-layer">
      <button
        type="button"
        className="draw-node-menu-catcher"
        aria-label="关闭节点菜单"
        onPointerDown={(event) => {
          if (event.pointerType === 'mouse' && event.button !== 0) return
          event.preventDefault()
          event.stopPropagation()
          swallowNextClick()
          onClose()
        }}
        onClick={(event) => {
          // Keyboard activation (Enter/Space) has detail 0; pointer clicks were
          // already handled on pointerdown.
          if (event.detail === 0) onClose()
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          onClose()
        }}
      />
      <div
        ref={menuRef}
        className="draw-node-menu"
        role="menu"
        aria-label={`节点 ${node.title} 操作`}
        style={{ left: position.left, top: position.top }}
      >
        <div className="draw-node-menu__head">
          <div className="draw-node-menu__kicker">
            {node.kicker || 'STEP'}
            {node.optional ? ' · OPTIONAL' : ''}
          </div>
          <div className="draw-node-menu__title" title={node.title}>
            {node.title}
          </div>
        </div>
        <div className="draw-node-menu__body">
          <button
            type="button"
            role="menuitem"
            className="draw-node-menu__item"
            disabled={active}
            onClick={onRun}
            title={
              active
                ? '该节点正在运行中'
                : '在绑定的 Tree 中运行此节点任务（⌘Enter / Ctrl+Enter）'
            }
          >
            <span className="draw-node-menu__item-icon" aria-hidden="true">
              {active ? (
                <span className="draw-node-menu__spinner" />
              ) : (
                <svg viewBox="0 0 16 16">
                  <path d="M5.4 3.6 12.2 8l-6.8 4.4V3.6Z" />
                </svg>
              )}
            </span>
            <span className="draw-node-menu__item-label">
              {active ? 'Running…' : 'Run task'}
            </span>
            <span className="draw-node-menu__shortcut" aria-hidden="true">⌘↵</span>
          </button>
        </div>
        <div className="draw-node-menu__foot">
          {statusLine ? (
            <span className={`draw-node-menu__status is-${run?.status ?? 'idle'}`} title={statusLine}>
              <i aria-hidden="true" />
              {statusLine}
            </span>
          ) : boundTreeName ? (
            <span className="draw-node-menu__tree" title={`已绑定 Tree：${boundTreeName}`}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 14V8.4M8 8.4 4.4 4.8M8 8.4l3.6-3.6M8 8.4V4.2" />
                <circle cx="8" cy="3.2" r="1.3" />
                <circle cx="3.8" cy="4.1" r="1.3" />
                <circle cx="12.2" cy="4.1" r="1.3" />
              </svg>
              <span>TREE</span>
              <b>{boundTreeName}</b>
            </span>
          ) : (
            <span className="draw-node-menu__tree is-unbound">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 14V8.4M8 8.4 4.4 4.8M8 8.4l3.6-3.6M8 8.4V4.2" />
                <circle cx="8" cy="3.2" r="1.3" />
                <circle cx="3.8" cy="4.1" r="1.3" />
                <circle cx="12.2" cy="4.1" r="1.3" />
              </svg>
              <span>未绑定 Tree · 运行前选择</span>
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
