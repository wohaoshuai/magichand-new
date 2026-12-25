import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { UiLabBoard } from '../types'
import { SendIcon, SparkIcon } from './icons'

interface UiLabComposerProps {
  open: boolean
  board: UiLabBoard
  busy: boolean
  progress: { status: 'queued' | 'running'; detail?: string } | null
  error: string | null
  lastSummary: string | null
  onSubmit: (prompt: string) => Promise<boolean>
}

const SUGGESTIONS = [
  '把全部组件排成一个 HTML demo 页面',
  '用 task-summary-card + curved-connector 组合一张新卡片',
  '只保留卡片、连线和 Focus Sheet，移除其余组件',
]

export function UiLabComposer({
  open,
  board,
  busy,
  progress,
  error,
  lastSummary,
  onSubmit,
}: UiLabComposerProps) {
  const [prompt, setPrompt] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => textareaRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    const node = textareaRef.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${Math.min(node.scrollHeight, 132)}px`
  }, [prompt, open])

  const disabled = busy || submitting
  const trimmed = prompt.trim()

  const submit = async () => {
    if (!trimmed || disabled) return
    setSubmitting(true)
    try {
      const ok = await onSubmit(trimmed)
      if (ok) setPrompt('')
    } finally {
      setSubmitting(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
  }

  const statusClass = error ? 'is-error' : busy ? 'is-live' : lastSummary ? 'is-done' : ''
  const statusText = error
    ? error
    : busy
      ? progress?.status === 'running'
        ? progress.detail || '正在整理 Board…'
        : '排队中…'
      : lastSummary
        ? lastSummary
        : '等待指令'

  return (
    <div className="uilab-composer-wrap" hidden={!open} data-testid="composer">
      <div className={`uilab-composer__status ${statusClass}`} role="status">
        <span className="uilab-composer__status-dot" aria-hidden="true" />
        <span className="uilab-composer__status-label">AGENT</span>
        {busy ? <span className="uilab-composer__spinner" aria-hidden="true" /> : <SparkIcon size={11} />}
        <span className="uilab-composer__status-text">{statusText}</span>
      </div>

      {open && !prompt.trim() && (
        <div className="uilab-composer__suggestions" aria-label="Prompt 示例">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="uilab-suggestion"
              onClick={() => {
                setPrompt(suggestion)
                textareaRef.current?.focus()
              }}
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      <form
        className={`uilab-composer${prompt.trim() ? ' is-expanded' : ''}`}
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="uilab-composer__row">
          <span className="uilab-composer__context" title={board.title}>
            <span className="uilab-composer__context-mark" aria-hidden="true">UI</span>
            <span className="uilab-composer__context-title">{board.title}</span>
          </span>
          <div className="uilab-composer__input-wrap">
            <textarea
              ref={textareaRef}
              className="uilab-composer__input"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              placeholder="让 Agent 放组件、重组 Component 或生成 HTML demo…"
              aria-label="UILab Agent prompt"
              disabled={busy}
            />
          </div>
          <button
            type="submit"
            className={`uilab-composer__send${submitting || busy ? ' is-loading' : ''}`}
            disabled={!trimmed || disabled}
            aria-label="发送给 Agent"
          >
            {submitting || busy ? <span className="uilab-composer__send-spinner" aria-hidden="true" /> : <SendIcon size={15} />}
          </button>
        </div>
        <div className="uilab-composer__hint">
          <span className="uilab-mode-chip">inherit</span>
          <span>可复用 catalog 或生成 HTML demo</span>
          <span className="uilab-composer__keys">↵ 发送 · ⇧↵ 换行</span>
        </div>
      </form>
    </div>
  )
}
