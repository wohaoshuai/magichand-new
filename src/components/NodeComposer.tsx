import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import type { NodeCreateMode, TaskNode } from '../../shared/types'
import { stripMarkdown } from '../../shared/title'
import { THINKING_PROMPTS, insertThinkingPrompt } from '../lib/mindmap'
import { ArrowUpIcon, CloseIcon, PlusIcon } from './Icons'

interface NodeComposerProps {
  parentNode: TaskNode
  onCreate: (content: string, mode: NodeCreateMode) => Promise<boolean>
  onClose: () => void
  className?: string
}

/**
 * Compact composer anchored to a specific map node. Enter adds a free thought
 * (no model call); ⌘/Ctrl+Enter queues the node for the agent at this exact
 * position in the tree.
 */
export function NodeComposer({ parentNode, onCreate, onClose, className }: NodeComposerProps) {
  const [value, setValue] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const parentLabel =
    stripMarkdown(parentNode.summary || parentNode.title || parentNode.prompt || 'this node').slice(0, 36)

  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  useEffect(() => {
    const node = textareaRef.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${Math.min(node.scrollHeight, 112)}px`
  }, [value])

  const canSubmit = value.trim().length > 0 && !submitting

  const submit = async (mode: NodeCreateMode) => {
    if (!canSubmit) return
    setSubmitting(true)
    try {
      const ok = await onCreate(value, mode)
      if (ok) {
        setValue('')
        onClose()
      }
    } finally {
      setSubmitting(false)
    }
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submit('thought')
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      if (event.shiftKey) return
      event.preventDefault()
      event.stopPropagation()
      void submit(event.metaKey || event.ctrlKey ? 'agent' : 'thought')
    }
  }

  return (
    <form
      className={`node-composer ${className ?? ''}`}
      onSubmit={onSubmit}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      aria-label="Add child node"
    >
      <div className="node-composer__head">
        <span className="node-composer__context">
          <span className="node-composer__eyebrow">ADD UNDER</span>
          <span className="node-composer__parent">{parentLabel}</span>
        </span>
        <button
          type="button"
          className="node-composer__close"
          onClick={onClose}
          aria-label="Close add node"
          title="Close"
        >
          <CloseIcon size={13} />
        </button>
      </div>
      <textarea
        ref={textareaRef}
        className="node-composer__input"
        rows={2}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Write a thought…"
        aria-label="New child node"
        spellCheck={false}
        maxLength={24000}
      />
      <div className="node-composer__prompts" aria-label="Thinking prompts">
        {THINKING_PROMPTS.map((prompt) => (
          <button
            key={prompt.id}
            type="button"
            className="node-composer__prompt"
            title={prompt.text.trim()}
            onClick={() => {
              setValue((current) => insertThinkingPrompt(current, prompt.text))
              requestAnimationFrame(() => textareaRef.current?.focus())
            }}
          >
            {prompt.label}
          </button>
        ))}
      </div>
      <div className="node-composer__foot">
        <span className="node-composer__hint">Enter free · ⌘↵ agent</span>
        <div className="node-composer__actions">
          <button
            type="button"
            className="node-composer__btn"
            disabled={!canSubmit}
            onClick={() => void submit('thought')}
            title="Add a free thought — no agent reply (Enter)"
          >
            <PlusIcon size={12} />
            <span>Thought</span>
          </button>
          <button
            type="button"
            className="node-composer__btn node-composer__btn--agent"
            disabled={!canSubmit}
            onClick={() => void submit('agent')}
            title="Ask the agent to read this node in tree context (⌘/Ctrl+Enter)"
          >
            <ArrowUpIcon size={12} />
            <span>Ask agent</span>
          </button>
        </div>
      </div>
    </form>
  )
}