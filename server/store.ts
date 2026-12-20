import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type {
  ApprovalRequest,
  ForestState,
  RuntimeInfo,
  SessionRecord,
  TableArtifact,
  TaskNode,
} from '../shared/types'
import { deriveSessionTitle, deriveTaskTitle, stripMarkdown } from '../shared/title'

const TERMINAL: TaskNode['status'][] = ['done', 'error', 'cancelled']

export class ForestStore {
  data: ForestState
  private readonly file: string
  private readonly listeners = new Set<() => void>()
  private saveTimer: NodeJS.Timeout | null = null

  constructor(file: string, runtime: RuntimeInfo, seed?: () => Pick<ForestState, 'sessions' | 'nodes'>) {
    this.file = file
    fs.mkdirSync(path.dirname(file), { recursive: true })
    let loaded: Pick<ForestState, 'sessions' | 'nodes'> | null = null
    try {
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Pick<
          ForestState,
          'sessions' | 'nodes'
        >
        if (Array.isArray(parsed.sessions) && Array.isArray(parsed.nodes)) loaded = parsed
      }
    } catch (error) {
      console.error('[magichand] could not read state; starting clean:', error)
    }
    const base = loaded ?? seed?.() ?? { sessions: [], nodes: [] }
    this.data = {
      sessions: base.sessions,
      nodes: base.nodes,
      runtime,
      revision: 1,
    }
    this.normalizeInterrupted()
    this.normalizeSessionTitles()
    this.persist()
  }

  get state(): ForestState {
    return this.data
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify(): void {
    this.data.revision += 1
    this.persistSoon()
    for (const listener of this.listeners) {
      try {
        listener()
      } catch (error) {
        console.error('[magichand] state listener failed:', error)
      }
    }
  }

  private normalizeSessionTitles(): void {
    let changed = false
    for (const session of this.data.sessions) {
      const cleanTitle = stripMarkdown(session.title)
      if (cleanTitle && cleanTitle !== session.title) {
        session.title = cleanTitle
        changed = true
      }
    }
    if (changed) this.data.sessions = [...this.data.sessions]
  }

  private persistSoon(): void {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.persist()
    }, 80)
  }

  persist(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    const payload = { sessions: this.data.sessions, nodes: this.data.nodes }
    const temp = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(temp, `${JSON.stringify(payload, null, 2)}\n`)
    fs.renameSync(temp, this.file)
  }

  setRuntime(patch: Partial<RuntimeInfo>): void {
    this.data.runtime = { ...this.data.runtime, ...patch }
    this.notify()
  }

  pendingApprovals(): ApprovalRequest[] {
    return this.data.runtime.pendingApprovals
  }

  addApproval(approval: ApprovalRequest): void {
    this.data.runtime = {
      ...this.data.runtime,
      pendingApprovals: [
        ...this.data.runtime.pendingApprovals.filter((item) => item.id !== approval.id),
        approval,
      ],
    }
    this.notify()
  }

  removeApproval(id: string): void {
    this.data.runtime = {
      ...this.data.runtime,
      pendingApprovals: this.data.runtime.pendingApprovals.filter((item) => item.id !== id),
    }
    this.notify()
  }

  sessionsFor(sessionId: string): TaskNode[] {
    return this.data.nodes.filter((node) => node.sessionId === sessionId)
  }

  latestNode(sessionId: string): TaskNode | undefined {
    const nodes = this.sessionsFor(sessionId)
    return nodes.at(-1)
  }

  /** The latest human/agent prompt-like node; result nodes are side branches. */
  latestTaskNode(sessionId: string): TaskNode | undefined {
    const nodes = this.sessionsFor(sessionId)
    for (let index = nodes.length - 1; index >= 0; index -= 1) {
      if ((nodes[index].kind ?? 'task') !== 'artifact') return nodes[index]
    }
    return undefined
  }

  hasActiveTask(sessionId: string): boolean {
    return this.sessionsFor(sessionId).some(
      (node) => node.status === 'queued' || node.status === 'running',
    )
  }

  createTask(input: {
    prompt: string
    mode: 'inherit' | 'new'
    sessionId?: string | null
  }): { session: SessionRecord; node: TaskNode } {
    const prompt = input.prompt.trim()
    if (!prompt) throw new HttpError(400, 'Prompt cannot be empty.')
    if (prompt.length > 24000) throw new HttpError(400, 'Prompt is too long (24k characters max).')

    const now = new Date().toISOString()
    let session: SessionRecord | undefined

    if (input.mode === 'inherit') {
      session = this.data.sessions.find((item) => item.id === input.sessionId)
      if (!session) throw new HttpError(404, 'The selected session no longer exists.')
      if (!this.sessionsFor(session.id).length)
        throw new HttpError(409, 'This session has no task to inherit yet.')
      if (this.hasActiveTask(session.id))
        throw new HttpError(409, 'This session is still running. Wait for its current task to finish.')
    } else {
      session = {
        id: `sess_${randomUUID().slice(0, 12)}`,
        dshSessionId: `session-${randomUUID()}`,
        title: deriveSessionTitle(prompt),
        createdAt: now,
        updatedAt: now,
      }
      this.data.sessions.push(session)
    }

    const previous = this.latestTaskNode(session.id)
    const node: TaskNode = {
      id: `task_${randomUUID().slice(0, 12)}`,
      sessionId: session.id,
      parentId: input.mode === 'inherit' ? previous?.id ?? null : null,
      title: deriveTaskTitle(prompt),
      prompt,
      kind: 'task',
      author: 'human',
      status: 'queued',
      result: '',
      error: null,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      completedAt: null,
      dshMessageId: null,
      finishReason: null,
      durationMs: null,
      todos: [],
      activity: [],
    }
    session.updatedAt = now
    this.data.sessions = [...this.data.sessions]
    this.data.nodes = [...this.data.nodes, node]
    this.normalizeSessionTitles()
    this.notify()
    return { session, node }
  }

  /**
   * A human can drop a node into the map at the current stage. Notes are queued
   * and read by the agent through the same dispatch path as a prompt.
   */
  createNote(input: { sessionId: string; content: string }): {
    session: SessionRecord
    node: TaskNode
  } {
    const content = input.content.trim()
    if (!content) throw new HttpError(400, 'Note cannot be empty.')
    if (content.length > 24000) throw new HttpError(400, 'Note is too long (24k characters max).')
    const session = this.data.sessions.find((item) => item.id === input.sessionId)
    if (!session) throw new HttpError(404, 'The selected session no longer exists.')
    const now = new Date().toISOString()
    const previous = this.latestNode(session.id)
    const node: TaskNode = {
      id: `note_${randomUUID().slice(0, 12)}`,
      sessionId: session.id,
      parentId: previous?.id ?? null,
      title: deriveTaskTitle(content),
      prompt: content,
      kind: 'note',
      author: 'human',
      status: 'queued',
      result: '',
      error: null,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      completedAt: null,
      dshMessageId: null,
      finishReason: null,
      durationMs: null,
      todos: [],
      activity: [],
    }
    session.updatedAt = now
    this.data.sessions = [...this.data.sessions]
    this.data.nodes = [...this.data.nodes, node]
    this.normalizeSessionTitles()
    this.notify()
    return { session, node }
  }

  /** Turn agent-marked tables into first-class result nodes linked from a task. */
  addArtifacts(parentId: string, artifacts: TableArtifact[]): TaskNode[] {
    if (artifacts.length === 0) return []
    const parent = this.nodeById(parentId)
    if (!parent) throw new HttpError(404, 'Task not found.')
    const now = new Date().toISOString()
    const nodes = artifacts.map((artifact) => ({
      id: `result_${randomUUID().slice(0, 12)}`,
      sessionId: parent.sessionId,
      parentId: parent.id,
      title: artifact.title,
      prompt: '',
      kind: 'artifact' as const,
      author: 'agent' as const,
      status: 'done' as const,
      result: '',
      error: null,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      completedAt: now,
      dshMessageId: null,
      finishReason: 'artifact',
      durationMs: null,
      todos: [],
      activity: [],
      artifact,
      summary: artifact.title,
      outcome: `${artifact.rows.length} rows × ${artifact.columns.length} columns`,
    }))
    this.data.nodes = [...this.data.nodes, ...nodes]
    const session = this.data.sessions.find((item) => item.id === parent.sessionId)
    if (session) session.updatedAt = now
    this.notify()
    return nodes
  }

  updateNode(id: string, patch: Partial<TaskNode>, notify = true): TaskNode {
    const index = this.data.nodes.findIndex((node) => node.id === id)
    if (index < 0) throw new HttpError(404, 'Task not found.')
    const node = this.data.nodes[index]
    const updated: TaskNode = {
      ...node,
      ...patch,
      updatedAt: patch.updatedAt ?? new Date().toISOString(),
    }
    if (
      (updated.status === 'done' || updated.status === 'error' || updated.status === 'cancelled') &&
      node.status !== updated.status
    ) {
      updated.completedAt = patch.completedAt ?? new Date().toISOString()
      if (updated.startedAt) {
        updated.durationMs =
          patch.durationMs ?? Math.max(0, Date.parse(updated.completedAt) - Date.parse(updated.startedAt))
      }
    }
    this.data.nodes = [...this.data.nodes.slice(0, index), updated, ...this.data.nodes.slice(index + 1)]
    const session = this.data.sessions.find((item) => item.id === updated.sessionId)
    if (session) session.updatedAt = updated.updatedAt
    if (notify) this.notify()
    return updated
  }

  nodeById(id: string): TaskNode | undefined {
    return this.data.nodes.find((node) => node.id === id)
  }

  setTaskError(id: string, message: string, finishReason?: string): void {
    this.updateNode(id, {
      status: 'error',
      error: message,
      finishReason: finishReason ?? 'error',
      completedAt: new Date().toISOString(),
    })
  }

  markInterrupted(): void {
    for (const node of this.data.nodes) {
      if (!TERMINAL.includes(node.status)) {
        this.updateNode(
          node.id,
          {
            status: 'error',
            error: 'Interrupted when the local server stopped before this task finished.',
            finishReason: 'interrupted',
          },
          false,
        )
      }
    }
    this.notify()
  }

  private normalizeInterrupted(): void {
    let changed = false
    for (const node of this.data.nodes) {
      if (!TERMINAL.includes(node.status)) {
        // A queued note was never sent to DSH; it is safe to keep it queued for
        // the map scheduler after restart. An interrupted run is not.
        if (node.kind === 'note' && node.status === 'queued') continue
        node.status = 'error'
        node.error = node.error ?? 'Interrupted when the local server stopped.'
        node.finishReason = node.finishReason ?? 'interrupted'
        node.completedAt = node.completedAt ?? new Date().toISOString()
        changed = true
      }
    }
    if (changed) this.data.nodes = [...this.data.nodes]
  }

  clear(): void {
    this.data.sessions = []
    this.data.nodes = []
    this.notify()
  }
}

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = 'HttpError'
  }
}
