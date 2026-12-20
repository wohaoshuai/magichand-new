import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import type { SessionRecord, TaskNode } from '../../shared/types'
import { isActiveStatus } from '../lib/format'
import { ArrowUpIcon, PlusIcon } from './Icons'

type Mode = 'inherit' | 'new'

interface ComposerProps {
  activeSession: SessionRecord | undefined
  activeNodes: TaskNode[]
  onCreate: (prompt: string, mode: Mode) => Promise<boolean>
}

/**
 * The visual grammar stays quiet until you engage it: a compact prompt pill
 * expands into context controls only while the composer has focus.
 */
export function Composer({ activeSession, activeNodes, onCreate }: ComposerProps) {
  const [value, setValue] = useState('')
  const [mode, setMode] = useState<Mode>(activeSession ? 'inherit' : 'new')
  const [focused, setFocused] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const skipBlurRef = useRef(false)

  const latestNode = activeNodes.at(-1)
  const busy = latestNode ? isActiveStatus(latestNode.status) : false
  const canInherit = Boolean(activeSession && activeNodes.length > 0 && !busy)
  const expanded = focused || value.trim().length > 0
  const effectiveMode: Mode = mode === 'inherit' && !activeSession ? 'new' : mode
  const canSubmit =
    value.trim().length > 0 &&
    !submitting &&
    !(effectiveMode === 'inherit' && !canInherit)

  useEffect(() => {
    setMode(activeSession ? 'inherit' : 'new')
  }, [activeSession?.id])

  useEffect(() => {
    const node = textareaRef.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${Math.min(node.scrollHeight, 148)}px`
  }, [value, expanded])

  const placeholder = (() => {
    if (effectiveMode === 'inherit' && busy) return 'This tree is working — wait or start a new tree…'
    if (effectiveMode === 'inherit' && activeSession)
      return `Continue in “${activeSession.title}”…`
    return 'Give Magic Hand a new task…'
  })()

  const submit = async () => {
    if (!canSubmit) return
    setSubmitting(true)
    const ok = await onCreate(value, effectiveMode)
    setSubmitting(false)
    if (!ok) return
    skipBlurRef.current = true
    setValue('')
    setFocused(false)
    const form = textareaRef.current?.closest('form')
    const active = document.activeElement
    if (form && active instanceof HTMLElement && form.contains(active)) active.blur()
    window.setTimeout(() => {
      skipBlurRef.current = false
    }, 0)
    if (effectiveMode === 'new') setMode('inherit')
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submit()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
  }

  const focusInput = () => {
    textareaRef.current?.focus()
  }

  const switchToNewTree = () => {
    setMode('new')
    focusInput()
  }

  const toggleCompactMode = () => {
    if (!activeSession) return
    if (mode === 'inherit') {
      setMode('new')
    } else if (canInherit) {
      setMode('inherit')
    }
    focusInput()
  }

  return (
    <div className="composer-wrap">
      <form
        className={`composer ${expanded ? 'is-expanded' : ''}`}
        onSubmit={onSubmit}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={(event) => {
          if (skipBlurRef.current) {
            skipBlurRef.current = false
            setFocused(false)
            return
          }
          const next = event.relatedTarget as Node | null
          if (!next || !event.currentTarget.contains(next)) {
            setFocused(Boolean(value.trim()))
          }
        }}
      >
        <div className="composer__row">
          <button
            type="button"
            className="composer__plus"
            onClick={switchToNewTree}
            aria-label="Start a new tree"
            title="Start a new tree"
          >
            <PlusIcon size={17} />
          </button>
          <textarea
            ref={textareaRef}
            id="composer-input"
            className="composer__input"
            rows={1}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            aria-label="Prompt"
            spellCheck={false}
            maxLength={24000}
          />
          <button
            type="button"
            className={`mode-chip ${effectiveMode === 'inherit' && !canInherit ? 'is-unavailable' : ''}`}
            onClick={toggleCompactMode}
            aria-label={
              effectiveMode === 'inherit'
                ? `Continue in ${activeSession?.title ?? 'current tree'}; switch to a new tree`
                : canInherit
                  ? `New tree; switch to continuing ${activeSession?.title ?? 'the current tree'}`
                  : 'New tree'
            }
            title={
              effectiveMode === 'inherit'
                ? 'Click to switch to a new tree'
                : canInherit
                  ? 'Click to continue the current tree'
                  : 'Creates a new DSH session'
            }
          >
            {effectiveMode === 'inherit' && activeSession ? (
              <>
                <span className="mode-chip__arrow">↳</span>
                <span className="mode-chip__label">{activeSession.title}</span>
              </>
            ) : (
              <>
                <span className="mode-chip__mark" aria-hidden="true">✳</span>
                <span className="mode-chip__label">New tree</span>
              </>
            )}
          </button>
          <button
            type="submit"
            className={`composer__send ${submitting ? 'is-loading' : ''}`}
            disabled={!canSubmit}
            aria-label="Send task"
          >
            <ArrowUpIcon size={17} />
          </button>
        </div>

        <div className="composer__controls-wrap">
          <div className="composer__controls">
            <div className="mode-tabs" role="group" aria-label="Task context">
              <button
                type="button"
                className={`mode-tab ${effectiveMode === 'inherit' ? 'is-active' : ''}`}
                aria-pressed={effectiveMode === 'inherit'}
                disabled={!canInherit}
                onClick={() => {
                  setMode('inherit')
                  focusInput()
                }}
                title={
                  canInherit
                    ? `Inherit ${activeSession?.title ?? 'this tree'}`
                    : busy
                      ? 'Wait for the current task to finish'
                      : 'Start a tree first'
                }
              >
                <span className="mode-tab__title">Continue</span>
                <span className="mode-tab__sub">
                  {activeSession ? activeSession.title : 'No tree'}
                </span>
              </button>
              <button
                type="button"
                className={`mode-tab ${effectiveMode === 'new' ? 'is-active' : ''}`}
                aria-pressed={effectiveMode === 'new'}
                onClick={() => {
                  setMode('new')
                  focusInput()
                }}
              >
                <span className="mode-tab__title">New tree</span>
                <span className="mode-tab__sub">Fresh context</span>
              </button>
            </div>
            <div className="composer__hint">
              {effectiveMode === 'inherit' && activeSession ? (
                busy ? (
                  'Waiting for the current task · ⇧↵ for a newline'
                ) : (
                  <>Inherits the DSH session from “{activeSession.title}”</>
                )
              ) : (
                'Starts an independent DSH session at the forest root'
              )}
            </div>
            <div className="composer__keys" aria-hidden="true">
              <span>↵</span> send
            </div>
          </div>
        </div>
      </form>
    </div>
  )
}
