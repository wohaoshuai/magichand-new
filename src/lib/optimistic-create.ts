import type {
  CreateTaskRequest,
  ForestState,
  SessionRecord,
  TaskNode,
} from '../../shared/types'
import { deriveSessionTitle, deriveTaskTitle } from '../../shared/title'

export interface PreparedOptimisticTask {
  request: CreateTaskRequest
  session: SessionRecord
  node: TaskNode
  newSession: boolean
}

function randomSuffix(length = 12): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return raw.replace(/[^a-zA-Z0-9]/g, '').slice(0, length)
}

function nextId(prefix: 'task' | 'sess'): string {
  return `${prefix}_${randomSuffix()}`
}

function latestTaskNodeId(nodes: readonly TaskNode[], sessionId: string): string | null {
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index]
    if (node.sessionId !== sessionId) continue
    if ((node.kind ?? 'task') === 'artifact') continue
    return node.id
  }
  return null
}

/**
 * Build the same queued task the server would create, before the POST returns.
 * The server accepts the client ids (nodeId / clientSessionId) so the card,
 * camera locate and later SSE confirmation all refer to one stable identity.
 */
export function prepareOptimisticTask(
  state: ForestState,
  request: CreateTaskRequest,
): PreparedOptimisticTask | null {
  const prompt = request.prompt.trim()
  if (!prompt) return null
  const now = new Date().toISOString()
  let session: SessionRecord
  let newSession = false
  if (request.mode === 'new') {
    const sessionId =
      request.clientSessionId && !state.sessions.some((item) => item.id === request.clientSessionId)
        ? request.clientSessionId
        : nextId('sess')
    session = {
      id: sessionId,
      dshSessionId: `session-pending-${randomSuffix(16)}`,
      title: deriveSessionTitle(prompt),
      createdAt: now,
      updatedAt: now,
    }
    newSession = true
  } else {
    const existing = state.sessions.find((item) => item.id === request.sessionId)
    if (!existing || existing.archivedAt) return null
    session = { ...existing, updatedAt: now }
  }
  const nodeId =
    request.nodeId && !state.nodes.some((node) => node.id === request.nodeId)
      ? request.nodeId
      : nextId('task')
  const blocker = request.mode === 'queue'
    ? [...state.nodes].reverse().find(item => item.sessionId === session.id &&
        item.kind !== 'artifact' && item.kind !== 'thought' &&
        (item.status === 'queued' || item.status === 'running'))
    : undefined
  const parentId = request.mode === 'new' ? null : blocker?.id ?? latestTaskNodeId(state.nodes, session.id)
  const node: TaskNode = {
    ...(blocker ? { queueAfterId: blocker.id } : {}),
    id: nodeId,
    sessionId: session.id,
    parentId,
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
    ...(request.references && request.references.length > 0
      ? { references: request.references }
      : {}),
    optimistic: true,
  }
  const preparedRequest: CreateTaskRequest = {
    ...request,
    prompt,
    nodeId,
    ...(newSession ? { clientSessionId: session.id } : {}),
  }
  return { request: preparedRequest, session, node, newSession }
}

export function applyOptimisticTask(
  previous: ForestState,
  prepared: PreparedOptimisticTask,
): ForestState {
  const sessions = previous.sessions.some((item) => item.id === prepared.session.id)
    ? previous.sessions.map((item) =>
        item.id === prepared.session.id ? prepared.session : item,
      )
    : [...previous.sessions, prepared.session]
  return {
    ...previous,
    sessions,
    nodes: [...previous.nodes, prepared.node],
  }
}

export function confirmOptimisticTask(
  previous: ForestState,
  session: SessionRecord,
  node: TaskNode,
  revision?: number,
): ForestState {
  const hadNode = previous.nodes.some((item) => item.id === node.id)
  const nodes = hadNode
    ? previous.nodes.map((item) => (item.id === node.id ? node : item))
    : [...previous.nodes, node]
  const hadSession = previous.sessions.some((item) => item.id === session.id)
  const sessions = hadSession
    ? previous.sessions.map((item) => (item.id === session.id ? session : item))
    : [...previous.sessions, session]
  const nextRevision =
    typeof revision === 'number' ? Math.max(previous.revision, revision) : previous.revision
  return {
    ...previous,
    sessions,
    nodes,
    revision: nextRevision,
  }
}

export function rollbackOptimisticTask(
  previous: ForestState,
  nodeId: string,
  newSessionId: string | null,
): ForestState {
  const node = previous.nodes.find((item) => item.id === nodeId)
  if (!node || !node.optimistic) return previous
  const nodes = previous.nodes.filter((item) => item.id !== nodeId)
  const sessions =
    newSessionId && !nodes.some((item) => item.sessionId === newSessionId)
      ? previous.sessions.filter((item) => item.id !== newSessionId)
      : previous.sessions
  if (nodes === previous.nodes && sessions === previous.sessions) return previous
  return {
    ...previous,
    sessions,
    nodes,
  }
}
