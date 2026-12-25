import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  CreateNodeRequest,
  CreateNodeResponse,
  CreateNoteRequest,
  CreateNoteResponse,
  CreateTaskRequest,
  CreateSessionResponse,
  CreateTaskResponse,
  DeleteNodeResponse,
  ForestState,
  ForestStateDelta,
  ImportSessionRequest,
  ImportSessionResponse,
  ReferenceFile,
  SessionRecord,
  SessionUpdateResponse,
  TaskNode,
  UpdateNodeResponse,
} from '../../shared/types'
import { applyForestDelta, reconcileForestState } from '../lib/state-sync'
import {
  applyOptimisticTask,
  confirmOptimisticTask,
  prepareOptimisticTask,
  rollbackOptimisticTask,
} from '../lib/optimistic-create'

export interface CreateTaskOptions {
  /** Called synchronously with the provisional state so the card can appear before the POST resolves. */
  onOptimistic?: (optimistic: {
    state: ForestState
    session: SessionRecord
    node: TaskNode
  }) => void
}

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting'

export function newer(previous: ForestState | null, next: ForestState): ForestState {
  if (previous && previous.revision > next.revision) return previous
  // Snapshots are parsed fresh on every SSE/POST update. Reconcile them so
  // unchanged nodes/sessions keep object and array identity for memoized views.
  return reconcileForestState(previous, next)
}


/** Apply a lightweight node mutation reply without waiting for the next SSE delta. */
function applyLightNode(
  previous: ForestState | null,
  body: { state?: ForestState; node?: TaskNode; revision?: number },
): ForestState | null {
  if (!previous) return previous
  if (body.state) return newer(previous, body.state)
  if (body.revision !== undefined && body.revision < previous.revision) return previous
  if (body.node) {
    return applyForestDelta(previous, {
      revision: body.revision ?? previous.revision,
      runtime: previous.runtime,
      nodes: [body.node],
    })
  }
  return body.revision && body.revision > previous.revision
    ? { ...previous, revision: body.revision }
    : previous
}

/** Apply a lightweight session mutation reply (create/rename/archive/restore). */
function applyLightSession(
  previous: ForestState | null,
  body: { state?: ForestState; session?: SessionRecord; revision?: number },
): ForestState | null {
  if (!previous) return previous
  if (body.state) return newer(previous, body.state)
  if (body.revision !== undefined && body.revision < previous.revision) return previous
  if (!body.session) return previous
  const session = body.session
  const exists = previous.sessions.some((item) => item.id === session.id)
  const sessions = exists
    ? previous.sessions.map((item) => (item.id === session.id ? session : item))
    : [...previous.sessions, session]
  return {
    ...previous,
    sessions,
    revision: body.revision ?? previous.revision,
  }
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string }
    return body.error ?? `Request failed with HTTP ${response.status}.`
  } catch {
    return `Request failed with HTTP ${response.status}.`
  }
}

/**
 * One SSE connection keeps the tree in sync while a DSH session runs.
 * The POST responses also carry a snapshot, so a new node appears even before
 * the next stream frame arrives.
 */
export function useForest() {
  const [state, setState] = useState<ForestState | null>(null)
  const [connection, setConnection] = useState<ConnectionStatus>('connecting')
  const [loadError, setLoadError] = useState<string | null>(null)
  const stateRef = useRef<ForestState | null>(state)
  stateRef.current = state

  useEffect(() => {
    let active = true
    const controller = new AbortController()

    fetch('/api/state', { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response))
        return (await response.json()) as ForestState
      })
      .then((next) => {
        if (!active) return
        setState((previous) => newer(previous, next))
        setLoadError(null)
        setConnection('connected')
      })
      .catch((error) => {
        if (!active || controller.signal.aborted) return
        setLoadError(error instanceof Error ? error.message : String(error))
      })

    const source = new EventSource('/api/events?delta=1')
    source.onopen = () => {
      if (active) setConnection('connected')
    }
    source.onerror = () => {
      if (active) setConnection('reconnecting')
    }
    const onState = (event: MessageEvent<string>) => {
      if (!active) return
      try {
        const next = JSON.parse(event.data) as ForestState
        setState((previous) => newer(previous, next))
        setLoadError(null)
        setConnection('connected')
      } catch (error) {
        console.error('[magichand] invalid state event', error)
      }
    }
    const onDelta = (event: MessageEvent<string>) => {
      if (!active) return
      try {
        const delta = JSON.parse(event.data) as ForestStateDelta
        setState((previous) => (previous ? applyForestDelta(previous, delta) : previous))
        setLoadError(null)
        setConnection('connected')
      } catch (error) {
        console.error('[magichand] invalid state delta', error)
      }
    }
    source.addEventListener('state', onState as EventListener)
    source.addEventListener('delta', onDelta as EventListener)
    return () => {
      active = false
      controller.abort()
      source.removeEventListener('state', onState as EventListener)
      source.removeEventListener('delta', onDelta as EventListener)
      source.close()
    }
  }, [])

  const importSession = useCallback(
    async (request: ImportSessionRequest): Promise<ImportSessionResponse> => {
      const response = await fetch('/api/sessions/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      })
      if (!response.ok) throw new Error(await readError(response))
      const body = (await response.json()) as ImportSessionResponse
      setState((previous) => newer(previous, body.state))
      return body
    },
    [],
  )

  const createSession = useCallback(async (title?: string): Promise<CreateSessionResponse> => {
    const response = await fetch('/api/sessions?light=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(title ? { title } : {}),
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as CreateSessionResponse
    setState((previous) => applyLightSession(previous, body))
    return body
  }, [])

  const uploadReference = useCallback(async (file: File): Promise<ReferenceFile> => {
    const params = new URLSearchParams({
      name: file.name || 'reference',
      type: file.type || 'application/octet-stream',
    })
    const response = await fetch(`/api/references?${params.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    })
    if (!response.ok) throw new Error(await readError(response))
    return (await response.json()) as ReferenceFile
  }, [])

  const createTask = useCallback(
    async (request: CreateTaskRequest, options: CreateTaskOptions = {}): Promise<CreateTaskResponse> => {
      const base = stateRef.current
      const prepared = base ? prepareOptimisticTask(base, request) : null
      if (base && prepared) {
        const optimisticState = applyOptimisticTask(base, prepared)
        setState((previous) => (previous ? applyOptimisticTask(previous, prepared) : previous))
        options.onOptimistic?.({
          state: optimisticState,
          session:
            optimisticState.sessions.find((item) => item.id === prepared.session.id) ??
            prepared.session,
          node: optimisticState.nodes.find((item) => item.id === prepared.node.id) ??
            prepared.node,
        })
      }
      try {
        const response = await fetch(prepared ? '/api/tasks?light=1' : '/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(prepared?.request ?? request),
        })
        if (!response.ok) throw new Error(await readError(response))
        const body = (await response.json()) as CreateTaskResponse
        if (prepared) {
          if (body.state) {
            setState((previous) => newer(previous, body.state as ForestState))
          } else {
            setState((previous) =>
              previous
                ? confirmOptimisticTask(previous, body.session, body.node, body.revision)
                : previous,
            )
          }
        } else if (body.state) {
          setState((previous) => newer(previous, body.state as ForestState))
        }
        return body
      } catch (error) {
        if (prepared) {
          setState((previous) =>
            previous
              ? rollbackOptimisticTask(
                  previous,
                  prepared.node.id,
                  prepared.newSession ? prepared.session.id : null,
                )
              : previous,
          )
        }
        throw error
      }
    },
    [],
  )

  const createNote = useCallback(async (request: CreateNoteRequest): Promise<CreateNoteResponse> => {
    const response = await fetch('/api/notes?light=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as CreateNoteResponse
    setState((previous) => applyLightNode(previous, body))
    return body
  }, [])

  const createNode = useCallback(async (request: CreateNodeRequest): Promise<CreateNodeResponse> => {
    const response = await fetch('/api/nodes?light=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as CreateNodeResponse
    setState((previous) => applyLightNode(previous, body))
    return body
  }, [])

  const updateNodeContent = useCallback(
    async (id: string, content: string, reevaluate = false): Promise<UpdateNodeResponse> => {
      const response = await fetch(`/api/nodes/${encodeURIComponent(id)}?light=1`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, reevaluate }),
      })
      if (!response.ok) throw new Error(await readError(response))
      const body = (await response.json()) as UpdateNodeResponse
      setState((previous) => applyLightNode(previous, body))
      return body
    },
    [],
  )

  const hydrateNode = useCallback(async (id: string): Promise<void> => {
    try {
      const response = await fetch(`/api/nodes/${encodeURIComponent(id)}/context`, {
        cache: 'no-store',
      })
      if (!response.ok) return
      const body = (await response.json()) as { node?: TaskNode }
      const full = body.node
      if (!full) return
      setState((previous) => {
        if (!previous) return previous
        const index = previous.nodes.findIndex((node) => node.id === id)
        if (index < 0) return previous
        const existing = previous.nodes[index]
        if (
          existing.activity.length >= full.activity.length &&
          existing.updatedAt >= full.updatedAt
        ) {
          return previous
        }
        const nodes = previous.nodes.slice()
        nodes[index] =
          existing.updatedAt > full.updatedAt
            ? { ...existing, activity: full.activity, activityTruncated: undefined }
            : full
        return { ...previous, nodes }
      })
    } catch {
      // Hydration is best-effort; the clipped recent activity remains visible.
    }
  }, [])

  const deleteNode = useCallback(async (id: string): Promise<DeleteNodeResponse> => {
    const response = await fetch(`/api/nodes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as DeleteNodeResponse
    setState((previous) => (body.state ? newer(previous, body.state) : previous))
    return body
  }, [])

  const markNodeRead = useCallback(async (id: string): Promise<UpdateNodeResponse> => {
    const response = await fetch(`/api/nodes/${encodeURIComponent(id)}/read?light=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as UpdateNodeResponse
    setState((previous) => applyLightNode(previous, body))
    return body
  }, [])

  const retryNode = useCallback(async (id: string): Promise<UpdateNodeResponse> => {
    const response = await fetch(`/api/nodes/${encodeURIComponent(id)}/retry?light=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as UpdateNodeResponse
    setState((previous) => applyLightNode(previous, body))
    return body
  }, [])

  const stopNode = useCallback(async (id: string): Promise<UpdateNodeResponse> => {
    const response = await fetch(`/api/nodes/${encodeURIComponent(id)}/stop?light=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as UpdateNodeResponse
    setState((previous) => applyLightNode(previous, body))
    return body
  }, [])

  const resumeNode = useCallback(async (id: string): Promise<UpdateNodeResponse> => {
    const response = await fetch(`/api/nodes/${encodeURIComponent(id)}/resume?light=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as UpdateNodeResponse
    setState((previous) => applyLightNode(previous, body))
    return body
  }, [])

  const askNode = useCallback(async (id: string): Promise<CreateNodeResponse> => {
    const response = await fetch(`/api/nodes/${encodeURIComponent(id)}/ask?light=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as CreateNodeResponse
    setState((previous) => applyLightNode(previous, body))
    return body
  }, [])

  const renameSession = useCallback(async (id: string, title: string): Promise<SessionUpdateResponse> => {
    const response = await fetch(`/api/sessions/${encodeURIComponent(id)}?light=1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as SessionUpdateResponse
    setState((previous) => applyLightSession(previous, body))
    return body
  }, [])

  const archiveSession = useCallback(async (id: string): Promise<SessionUpdateResponse> => {
    const response = await fetch(`/api/sessions/${encodeURIComponent(id)}/archive?light=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as SessionUpdateResponse
    setState((previous) => applyLightSession(previous, body))
    return body
  }, [])

  const restoreSession = useCallback(async (id: string): Promise<SessionUpdateResponse> => {
    const response = await fetch(`/api/sessions/${encodeURIComponent(id)}/restore?light=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as SessionUpdateResponse
    setState((previous) => applyLightSession(previous, body))
    return body
  }, [])

  const decideApproval = useCallback(
    async (id: string, decision: 'allowed-once' | 'always' | 'rejected' | 'cancelled') => {
      const response = await fetch(`/api/approvals/${encodeURIComponent(id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      })
      if (!response.ok) throw new Error(await readError(response))
    },
    [],
  )

  return {
    state,
    connection,
    loadError,
    importSession,
    createSession,
    uploadReference,
    createTask,
    createNote,
    createNode,
    updateNodeContent,
    hydrateNode,
    markNodeRead,
    deleteNode,
    retryNode,
    stopNode,
    resumeNode,
    askNode,
    renameSession,
    archiveSession,
    restoreSession,
    decideApproval,
  }
}
