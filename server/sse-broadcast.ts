import type { Response } from 'express'
import type { ForestState, ForestStateDelta, TaskNode } from '../shared/types'
import { slimStateForClient } from './client-state'

interface SseClientState {
  response: Response
  paused: boolean
  dirty: boolean
}

/**
 * Coalesces full-state SSE snapshots and keeps at most one pending snapshot
 * per slow client. A write returning false pauses that client until its socket
 * drains; updates arriving in the meantime only set a dirty bit, so the final
 * state can never queue behind megabytes of stale snapshots.
 */
export class SseBroadcaster {
  private readonly clients = new Map<Response, SseClientState>()
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly getPayload: () => string,
    private readonly intervalMs = 100,
  ) {}

  get size(): number {
    return this.clients.size
  }

  add(response: Response): void {
    const state: SseClientState = { response, paused: false, dirty: false }
    this.clients.set(response, state)
    this.write(state, this.getPayload())
  }

  remove(response: Response): void {
    this.clients.delete(response)
  }

  /** Schedule one coalesced broadcast for the latest state. */
  schedule(): void {
    if (this.clients.size === 0 || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.flush()
    }, this.intervalMs)
  }

  flush(): void {
    if (this.clients.size === 0) return
    let needsPayload = false
    for (const state of this.clients.values()) {
      if (state.paused) state.dirty = true
      else needsPayload = true
    }
    if (!needsPayload) return
    const payload = this.getPayload()
    for (const state of this.clients.values()) {
      if (state.paused) continue
      this.write(state, payload)
    }
  }

  ping(response: Response): void {
    const state = this.clients.get(response)
    if (!state || state.paused) return
    try {
      state.response.write(': keep-alive\n\n')
    } catch {
      this.clients.delete(response)
    }
  }

  closeAll(): void {
    for (const state of this.clients.values()) {
      try {
        state.response.end()
      } catch {
        // ignore
      }
    }
    this.clients.clear()
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  private write(state: SseClientState, payload: string): void {
    try {
      const writable = state.response.write(payload)
      if (!writable) {
        state.paused = true
        state.dirty = false
        state.response.once('drain', () => {
          const current = this.clients.get(state.response)
          if (!current) return
          current.paused = false
          if (current.dirty) {
            current.dirty = false
            this.schedule()
          }
        })
      }
    } catch {
      this.clients.delete(state.response)
    }
  }
}

/**
 * Incremental SSE broadcaster for large forests. New clients receive one full
 * `state` event; later changes are sent as tiny `delta` events containing only
 * changed nodes, session changes, runtime and (when needed) node order. This
 * avoids re-parsing and reconciling multi-megabyte snapshots after every
 * status or activity update.
 */
export class SseDeltaBroadcaster {
  private readonly clients = new Map<Response, SseClientState>()
  private timer: NodeJS.Timeout | null = null
  private snapshot: {
    nodes: Map<string, TaskNode>
    orderKey: string
    sessionsKey: string
    revision: number
  } | null = null

  constructor(
    private readonly getState: () => ForestState,
    private readonly intervalMs = 100,
  ) {}

  get size(): number {
    return this.clients.size
  }

  add(response: Response): void {
    const state = this.getState()
    // With no existing delta clients there is nobody to miss changes; reset the
    // baseline to the snapshot this new client receives right now.
    if (this.clients.size === 0) this.snapshot = this.capture(state)
    const stateEntry: SseClientState = { response, paused: false, dirty: false }
    this.clients.set(response, stateEntry)
    this.write(stateEntry, `event: state\ndata: ${JSON.stringify(slimStateForClient(state))}\n\n`)
  }

  remove(response: Response): void {
    this.clients.delete(response)
  }

  schedule(): void {
    if (this.clients.size === 0 || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.flush()
    }, this.intervalMs)
  }

  flush(): void {
    if (this.clients.size === 0) return
    let needsPayload = false
    for (const state of this.clients.values()) {
      if (state.paused) state.dirty = true
      else needsPayload = true
    }
    if (!needsPayload) return
    const payload = this.buildPayload()
    if (!payload) return
    for (const state of this.clients.values()) {
      if (state.paused) continue
      this.write(state, payload)
    }
  }

  ping(response: Response): void {
    const state = this.clients.get(response)
    if (!state || state.paused) return
    try {
      state.response.write(': keep-alive\n\n')
    } catch {
      this.clients.delete(response)
    }
  }

  closeAll(): void {
    for (const state of this.clients.values()) {
      try {
        state.response.end()
      } catch {
        // ignore
      }
    }
    this.clients.clear()
    this.snapshot = null
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  private capture(state: ForestState) {
    return {
      nodes: new Map(state.nodes.map((node) => [node.id, node])),
      orderKey: state.nodes.map((node) => node.id).join('\u0001'),
      sessionsKey: JSON.stringify(state.sessions),
      revision: state.revision,
    }
  }

  private buildPayload(): string | null {
    const state = this.getState()
    const previous = this.snapshot
    if (!previous) {
      this.snapshot = this.capture(state)
      return null
    }
    if (previous.revision === state.revision) return null
    const orderKey = state.nodes.map((node) => node.id).join('\u0001')
    const sessionsKey = JSON.stringify(state.sessions)
    const currentById = new Map(state.nodes.map((node) => [node.id, node]))
    const changed: TaskNode[] = []
    for (const node of state.nodes) {
      if (previous.nodes.get(node.id) !== node) changed.push(node)
    }
    const removed: string[] = []
    for (const id of previous.nodes.keys()) {
      if (!currentById.has(id)) removed.push(id)
    }
    const delta: ForestStateDelta = {
      revision: state.revision,
      runtime: state.runtime,
      ...(changed.length > 0 ? { nodes: changed } : {}),
      ...(sessionsKey !== previous.sessionsKey ? { sessions: state.sessions } : {}),
      ...(orderKey !== previous.orderKey
        ? { nodeOrder: state.nodes.map((node) => node.id) }
        : {}),
      ...(removed.length > 0 ? { removedNodeIds: removed } : {}),
    }
    this.snapshot = {
      nodes: currentById,
      orderKey,
      sessionsKey,
      revision: state.revision,
    }
    return `event: delta\ndata: ${JSON.stringify(delta)}\n\n`
  }

  private write(state: SseClientState, payload: string): void {
    try {
      const writable = state.response.write(payload)
      if (!writable) {
        state.paused = true
        state.dirty = false
        state.response.once('drain', () => {
          const current = this.clients.get(state.response)
          if (!current) return
          current.paused = false
          if (current.dirty) {
            current.dirty = false
            this.schedule()
          }
        })
      }
    } catch {
      this.clients.delete(state.response)
    }
  }
}
