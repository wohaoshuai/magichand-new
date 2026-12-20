import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import type { ForestState, NodeCreateMode, TaskNode } from '../../shared/types'
import { useModalDismiss } from '../hooks/useModalDismiss'
import { statusDotClass } from '../lib/format'
import { hasUnreadResult } from '../lib/read-state'
import { buildPerspective, formatPerspectiveOutline, type PerspectiveId } from '../lib/perspective'
import {
  buildMindmapTree,
  descendantCount,
  formatMindmapMarkdown,
  isEditableNode,
  mindmapKindLabel,
  mindmapNodeTitle,
  nodeKind,
  parentNodeIds,
  type MindmapTreeNode,
} from '../lib/mindmap'
import { CloseIcon, CopyIcon, EditIcon, PlusIcon } from './Icons'
import { PerspectiveTabs } from './PerspectiveTabs'
import { NodeComposer } from './NodeComposer'

interface MindmapPanelProps {
  state: ForestState
  selectedSessionId: string | null
  foldedBySession: Record<string, string[]>
  onToggleFold: (sessionId: string, nodeId: string) => void
  onSetFolded: (sessionId: string, nodeIds: string[]) => void
  onClose: () => void
  onOpenTask: (node: TaskNode, rect: DOMRect) => void
  onCreateChild: (parent: TaskNode, content: string, mode: NodeCreateMode) => Promise<boolean>
  onEditNode: (node: TaskNode, content: string) => Promise<boolean>
  perspective: PerspectiveId
  onPerspectiveChange: (next: PerspectiveId) => void
}

const NO_FOLDS = new Set<string>()

function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  return new Promise((resolve, reject) => {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    try {
      document.execCommand('copy')
      resolve()
    } catch (error) {
      reject(error)
    } finally {
      area.remove()
    }
  })
}

interface NodeEditorProps {
  node: TaskNode
  indent: number
  onSave: (content: string) => Promise<boolean>
  onCancel: () => void
}

function NodeEditor({ node, indent, onSave, onCancel }: NodeEditorProps) {
  const [draft, setDraft] = useState(node.prompt)
  const [saving, setSaving] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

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
    input.style.height = `${Math.min(input.scrollHeight, 220)}px`
  }, [draft])

  const save = async () => {
    if (!draft.trim() || saving) return
    setSaving(true)
    try {
      const ok = await onSave(draft)
      if (ok) onCancel()
    } finally {
      setSaving(false)
    }
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void save()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
      return
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void save()
    }
  }

  return (
    <form
      className="mindmap-editor"
      style={{ marginLeft: `calc(${16 * indent + 26}px * min(var(--ui-scale, 1), 1.5))` }}
      onSubmit={onSubmit}
      aria-label="Edit node wording"
    >
      <textarea
        ref={textareaRef}
        className="mindmap-editor__input"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        rows={3}
        maxLength={24000}
        spellCheck={false}
        aria-label="Node wording"
      />
      <div className="mindmap-editor__foot">
        <span className="mindmap-editor__hint">⌘/Ctrl + Enter to save</span>
        <div className="mindmap-editor__actions">
          <button
            type="button"
            className="mindmap-editor__btn"
            onClick={onCancel}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="mindmap-editor__btn mindmap-editor__btn--primary"
            disabled={!draft.trim() || saving}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </form>
  )
}

export function MindmapPanel({
  state,
  selectedSessionId,
  foldedBySession,
  onToggleFold,
  onSetFolded,
  onClose,
  onOpenTask,
  onCreateChild,
  onEditNode,
  perspective,
  onPerspectiveChange,
}: MindmapPanelProps) {
  const [addingId, setAddingId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<number | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const { closing, requestClose } = useModalDismiss(onClose)

  const sessions = useMemo(
    () =>
      selectedSessionId
        ? state.sessions.filter((session) => session.id === selectedSessionId)
        : state.sessions,
    [selectedSessionId, state.sessions],
  )
  const sessionIds = useMemo(() => new Set(sessions.map((session) => session.id)), [sessions])
  const nodesBySession = useMemo(() => {
    const groups = new Map<string, TaskNode[]>()
    for (const node of state.nodes) {
      if (!sessionIds.has(node.sessionId)) continue
      const list = groups.get(node.sessionId) ?? []
      list.push(node)
      groups.set(node.sessionId, list)
    }
    return groups
  }, [sessionIds, state.nodes])

  const shownNodes = useMemo(
    () => sessions.flatMap((session) => nodesBySession.get(session.id) ?? []),
    [nodesBySession, sessions],
  )
  const hasFoldable = useMemo(
    () => sessions.some((session) => parentNodeIds(nodesBySession.get(session.id) ?? []).length > 0),
    [nodesBySession, sessions],
  )
  const hasFolded = useMemo(
    () => sessions.some((session) => (foldedBySession[session.id]?.length ?? 0) > 0),
    [foldedBySession, sessions],
  )
  const builtBySession = useMemo(() => {
    const built = new Map<string, ReturnType<typeof buildPerspective>>()
    for (const session of sessions) {
      built.set(session.id, buildPerspective(perspective, nodesBySession.get(session.id) ?? []))
    }
    return built
  }, [nodesBySession, perspective, sessions])

  useEffect(() => {
    closeButtonRef.current?.focus()
  }, [])

  useEffect(() => {
    return () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current)
    }
  }, [])

  useEffect(() => {
    if (addingId && !shownNodes.some((node) => node.id === addingId)) setAddingId(null)
    if (editingId && !shownNodes.some((node) => node.id === editingId)) setEditingId(null)
  }, [addingId, editingId, shownNodes])

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const target = event.target as HTMLElement | null
      if (target?.closest('.mindmap-editor') || target?.closest('.node-composer')) return
      if (addingId) {
        setAddingId(null)
        return
      }
      if (editingId) {
        setEditingId(null)
        return
      }
      requestClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [addingId, editingId, requestClose])

  const handleCopy = useCallback(async () => {
    const sections = sessions.map((session) => {
      const nodes = nodesBySession.get(session.id) ?? []
      if (perspective !== 'flow') {
        const built = builtBySession.get(session.id)
        if (built) {
          const title = session.title || 'Untitled session'
          return `# ${title}\n\n${formatPerspectiveOutline(built, nodes)}`
        }
      }
      return formatMindmapMarkdown(nodes, session.title || 'Untitled session')
    })
    const markdown = ['# Magic Hand mindmap', ...sections].join('\n\n')
    try {
      await copyText(markdown)
      setCopied(true)
      if (copyTimer.current) window.clearTimeout(copyTimer.current)
      copyTimer.current = window.setTimeout(() => setCopied(false), 1_800)
    } catch {
      setCopied(false)
    }
  }, [builtBySession, nodesBySession, perspective, sessions])

  const foldAll = useCallback(() => {
    for (const session of sessions) {
      const nodes = nodesBySession.get(session.id) ?? []
      onSetFolded(session.id, parentNodeIds(nodes))
    }
  }, [nodesBySession, onSetFolded, sessions])

  const expandAll = useCallback(() => {
    for (const session of sessions) onSetFolded(session.id, [])
  }, [onSetFolded, sessions])

  const renderItem = (
    item: MindmapTreeNode,
    depth: number,
    sessionId: string,
    foldedSet: Set<string>,
    allNodes: TaskNode[],
    flat = false,
  ) => {
    const { node, children } = item
    const kind = nodeKind(node)
    const folded = foldedSet.has(node.id)
    const hasChildren = children.length > 0
    const hiddenCount = folded ? descendantCount(allNodes, node.id) : 0
    const title = mindmapNodeTitle(node)
    const editable = isEditableNode(node)
    const isAdding = addingId === node.id
    const isEditing = editingId === node.id
    const unread = hasUnreadResult(node)

    return (
      <div key={node.id} className="mindmap-branch">
        <div
          className={`mindmap-row ${isEditing ? 'is-editing' : ''} ${
            folded ? 'is-folded' : ''
          }`}
          style={{ paddingLeft: `calc(${4 + depth * 16}px * min(var(--ui-scale, 1), 1.5))` }}
        >
          {hasChildren ? (
            <button
              type="button"
              className="mindmap-toggle"
              aria-expanded={!folded}
              aria-label={`${folded ? 'Unfold' : 'Fold'} ${title}`}
              title={folded ? 'Unfold branch' : 'Fold branch'}
              onClick={() => onToggleFold(sessionId, node.id)}
            >
              <span aria-hidden="true">{folded ? '▸' : '▾'}</span>
            </button>
          ) : (
            <span className="mindmap-toggle mindmap-toggle--empty" aria-hidden="true" />
          )}
          <button
            type="button"
            className="mindmap-row__open"
            title={title}
            onClick={(event) => onOpenTask(node, event.currentTarget.getBoundingClientRect())}
          >
            {kind === 'task' && (
              <span className={`status-dot ${statusDotClass(node.status)}`} aria-hidden="true" />
            )}
            <span className={`mindmap-kind is-${kind}`}>{mindmapKindLabel(node)}</span>
            <span className="mindmap-row__title">{title}</span>
            {unread && (
              <span className="unread-chip" aria-label="Unread result" title="Result not read yet">
                New
              </span>
            )}
            {hiddenCount > 0 && (
              <span className="mindmap-row__folded" aria-label={`${hiddenCount} hidden`}>
                +{hiddenCount}
              </span>
            )}
          </button>
          <div className="mindmap-row__actions">
            {editable && (
              <button
                type="button"
                className="mindmap-action"
                aria-label={`Edit ${mindmapKindLabel(node).toLowerCase()}: ${title}`}
                title="Edit wording"
                onClick={() => {
                  setAddingId(null)
                  setEditingId((current) => (current === node.id ? null : node.id))
                }}
              >
                <EditIcon size={13} />
              </button>
            )}
            <button
              type="button"
              className="mindmap-action"
              aria-label={`Add child thought under ${title}`}
              title="Add child thought"
              aria-expanded={isAdding}
              onClick={() => {
                setEditingId(null)
                setAddingId((current) => (current === node.id ? null : node.id))
              }}
            >
              <PlusIcon size={13} />
            </button>
          </div>
        </div>

        {isEditing && (
          <NodeEditor
            node={node}
            indent={depth}
            onSave={(content) => onEditNode(node, content)}
            onCancel={() => setEditingId(null)}
          />
        )}
        {isAdding && (
          <div className="mindmap-row__composer" style={{ marginLeft: `calc(${16 * depth + 26}px * min(var(--ui-scale, 1), 1.5))` }}>
            <NodeComposer
              parentNode={node}
              className="node-composer--mindmap"
              onCreate={(content, mode) => onCreateChild(node, content, mode)}
              onClose={() => setAddingId(null)}
            />
          </div>
        )}

        {!folded &&
          !flat &&
          children.map((child) =>
            renderItem(child, depth + 1, sessionId, foldedSet, allNodes),
          )}
      </div>
    )
  }

  return (
    <div className={`mindmap-layer${closing ? ' is-closing' : ''}`}>
      <button
        type="button"
        className="mindmap-catcher"
        aria-label="Close mindmap"
        onClick={requestClose}
      />
      <aside className="mindmap-panel" role="dialog" aria-modal="false" aria-label="Mindmap outline">
        <header className="mindmap-panel__head">
          <div className="mindmap-panel__heading">
            <div className="eyebrow">MINDMAP</div>
            <h2 className="mindmap-panel__title">
              {selectedSessionId
                ? state.sessions.find((session) => session.id === selectedSessionId)?.title ??
                  'Tree outline'
                : 'All trees'}
            </h2>
            <div className="mindmap-panel__meta">
              {sessions.length} {sessions.length === 1 ? 'tree' : 'trees'} · {shownNodes.length}{' '}
              {shownNodes.length === 1 ? 'node' : 'nodes'}
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-button"
            onClick={requestClose}
            aria-label="Close mindmap"
          >
            <CloseIcon size={16} />
          </button>
        </header>

        <div className="mindmap-toolbar">
          {shownNodes.length > 0 && (
            <div className="mindmap-perspective">
              <PerspectiveTabs value={perspective} onChange={onPerspectiveChange} />
            </div>
          )}
          <button
            type="button"
            className="mindmap-toolbar__btn"
            onClick={handleCopy}
            disabled={shownNodes.length === 0}
            title="Copy the full outline as Markdown"
          >
            <CopyIcon size={12} />
            <span>{copied ? 'Copied' : 'Copy outline'}</span>
          </button>
          <button
            type="button"
            className="mindmap-toolbar__btn"
            onClick={foldAll}
            disabled={!hasFoldable || perspective !== 'flow'}
            title="Fold every branch with children"
          >
            Fold all
          </button>
          <button
            type="button"
            className="mindmap-toolbar__btn"
            onClick={expandAll}
            disabled={!hasFolded || perspective !== 'flow'}
            title="Unfold every branch"
          >
            Expand all
          </button>
        </div>

        <div className="mindmap-panel__body">
          {sessions.length === 0 ? (
            <p className="mindmap-empty">
              No trees yet. Add a task below and its thoughts will appear here.
            </p>
          ) : (
            sessions.map((session) => {
              const nodes = nodesBySession.get(session.id) ?? []
              const tree = buildMindmapTree(nodes)
              const foldedSet = new Set(foldedBySession[session.id] ?? [])
              const built = builtBySession.get(session.id)
              const byId = new Map(nodes.map((node) => [node.id, node]))
              return (
                <section key={session.id} className="mindmap-section">
                  {selectedSessionId === null && (
                    <div className="mindmap-section__head">
                      <span className="mindmap-section__title">{session.title}</span>
                      <span className="mindmap-section__count">{nodes.length}</span>
                    </div>
                  )}
                  {nodes.length === 0 ? (
                    <p className="mindmap-empty">No nodes yet in this tree.</p>
                  ) : perspective !== 'flow' && built ? (
                    built.groups.map((group) => (
                      <div
                        key={group.id}
                        className={`mindmap-pgroup tone-${group.tone}`}
                        aria-label={`${group.label}, ${group.nodeIds.length} ${
                          group.nodeIds.length === 1 ? 'node' : 'nodes'
                        }`}
                      >
                        <div className="mindmap-pgroup__head">
                          <span className="mindmap-pgroup__dot" aria-hidden="true" />
                          <span className="mindmap-pgroup__label">{group.label}</span>
                          <span className="mindmap-pgroup__count">{group.nodeIds.length}</span>
                          {group.hint && group.hint !== group.label && (
                            <span className="mindmap-pgroup__hint">{group.hint}</span>
                          )}
                        </div>
                        {group.nodeIds.map((id) => {
                          const node = byId.get(id)
                          return node
                            ? renderItem(
                                { node, children: [] },
                                0,
                                session.id,
                                NO_FOLDS,
                                nodes,
                                true,
                              )
                            : null
                        })}
                      </div>
                    ))
                  ) : tree.length === 0 ? (
                    <p className="mindmap-empty">No nodes yet in this tree.</p>
                  ) : (
                    tree.map((item) => renderItem(item, 0, session.id, foldedSet, nodes))
                  )}
                </section>
              )
            })
          )}
        </div>
      </aside>
    </div>
  )
}
