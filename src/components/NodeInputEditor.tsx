import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import type { TaskNode } from '../../shared/types'
import {
  canAskAgentAfterEdit,
  canReevaluateNode,
  editActionLabel,
  editHintForNode,
} from '../lib/node-edit'

interface NodeInputEditorProps {
  node: TaskNode
  onSave: (content: string, options: { reevaluate?: boolean }) => Promise<boolean>
  onCancel: () => void
  className?: string
}

/**
 * Inline editor for a node's human input. Draft nodes update in place; already
 * evaluated nodes can optionally re-queue the same node so the agent re-checks
 * the revised wording with full tree context.
 */
export function NodeInputEditor({ node, onSave, onCancel, className }: NodeInputEditorProps) {
  const [draft, setDraft] = useState(node.prompt)
  const [saving, setSaving] = useState(false)
  const [pending, setPending] = useState<'save' | 'reevaluate' | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const askAgent = canAskAgentAfterEdit(node)
  const canReevaluate = canReevaluateNode(node)
  const canSave = draft.trim().length > 0 && !saving

  useEffect(() => {
    const input = textareaRef.current
    if (!input) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [])

  useEffect(() => {
    const input = textareaRef.current
    if (!input) return
    input.style.height = 'auto'
    input.style.height = `${Math.min(input.scrollHeight, 260)}px`
  }, [draft])

  const commit = async (reevaluate: boolean) => {
    if (!canSave) return
    setSaving(true)
    setPending(reevaluate ? 'reevaluate' : 'save')
    try {
      const ok = await onSave(draft, reevaluate ? { reevaluate: true } : {})
      if (ok) onCancel()
    } finally {
      setSaving(false)
      setPending(null)
    }
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void commit(false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
      return
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void commit(false)
    }
  }

  return (
    <form
      className={`node-editor ${className ?? ''}`}
      onSubmit={onSubmit}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      aria-label="Edit node input"
    >
      <label className="node-editor__label" htmlFor={`node-editor-${node.id}`}>
        {askAgent ? 'THOUGHT' : node.kind === 'note' ? 'HUMAN NOTE' : 'PROMPT'}
      </label>
      <textarea
        ref={textareaRef}
        id={`node-editor-${node.id}`}
        className="node-editor__input"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        rows={4}
        maxLength={24000}
        spellCheck={false}
        placeholder="Write the input for this node…"
      />
      <p className="node-editor__hint">{editHintForNode(node)}</p>
      <div className="node-editor__foot">
        <span className="node-editor__shortcut">⌘/Ctrl + Enter to save</span>
        <div className="node-editor__actions">
          <button
            type="button"
            className="node-editor__btn"
            onClick={onCancel}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={`node-editor__btn ${canReevaluate ? '' : 'node-editor__btn--primary'}`}
            disabled={!canSave}
          >
            {saving && pending === 'save' ? 'Saving…' : 'Save'}
          </button>
          {canReevaluate && (
            <button
              type="button"
              className={`node-editor__btn node-editor__btn--primary ${
                askAgent ? 'node-editor__btn--agent' : ''
              }`}
              disabled={!canSave}
              onClick={() => void commit(true)}
              title={
                askAgent
                  ? 'Save the thought and ask the agent about it in tree context'
                  : 'Save the revised input and let the agent re-evaluate this node'
              }
            >
              {saving && pending === 'reevaluate' ? 'Saving…' : editActionLabel(node)}
            </button>
          )}
        </div>
      </div>
    </form>
  )
}