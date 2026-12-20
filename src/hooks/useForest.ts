import { useCallback, useEffect, useState } from 'react'
import type {
  CreateNoteRequest,
  CreateNoteResponse,
  CreateTaskRequest,
  CreateTaskResponse,
  ForestState,
} from '../../shared/types'

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting'

function newer(previous: ForestState | null, next: ForestState): ForestState {
  return previous && previous.revision > next.revision ? previous : next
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

    const source = new EventSource('/api/events')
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
    source.addEventListener('state', onState as EventListener)
    return () => {
      active = false
      controller.abort()
      source.removeEventListener('state', onState as EventListener)
      source.close()
    }
  }, [])

  const createTask = useCallback(async (request: CreateTaskRequest): Promise<CreateTaskResponse> => {
    const response = await fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as CreateTaskResponse
    setState((previous) => newer(previous, body.state))
    return body
  }, [])

  const createNote = useCallback(async (request: CreateNoteRequest): Promise<CreateNoteResponse> => {
    const response = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })
    if (!response.ok) throw new Error(await readError(response))
    const body = (await response.json()) as CreateNoteResponse
    setState((previous) => newer(previous, body.state))
    return body
  }, [])

  const decideApproval = useCallback(
    async (id: string, decision: 'allowed-once' | 'rejected' | 'cancelled') => {
      const response = await fetch(`/api/approvals/${encodeURIComponent(id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      })
      if (!response.ok) throw new Error(await readError(response))
    },
    [],
  )

  return { state, connection, loadError, createTask, createNote, decideApproval }
}
