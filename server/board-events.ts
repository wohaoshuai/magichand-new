import type { Request, Response } from 'express'
import type {
  BoardEventBoardChange,
  BoardEventDocumentChange,
  BoardEventEdgeChange,
  BoardEventGraphChange,
  BoardEventNodeChange,
  BoardStoreChanges,
  BoardStoreEvent,
  BoardStoreKind,
  BoardStoreResync,
} from '../shared/board-events'
import { diffDrawDocuments } from '../draw/live-crud'
import type { DrawDocument, DrawGraphDef, DrawNode } from '../draw/types'

const DEFAULT_MAX_HISTORY = 256
const HEARTBEAT_MS = 15_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

type BoardLike = Record<string, unknown> & { id: string; title: string }

function boardTitle(board: Record<string, unknown>, fallbackId: string): string {
  return typeof board.title === 'string' && board.title.trim() ? board.title : fallbackId
}

function storeBoards(store: unknown): BoardLike[] {
  if (!isRecord(store) || !Array.isArray(store.boards)) return []
  const boards: BoardLike[] = []
  for (const entry of store.boards) {
    if (!isRecord(entry)) continue
    const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id : ''
    if (!id) continue
    boards.push({ ...entry, id, title: boardTitle(entry, id) })
  }
  return boards
}

function safeDrawDocument(board: Record<string, unknown>): DrawDocument | null {
  if (!isRecord(board.graphs)) return null
  const graphs: Record<string, DrawGraphDef> = {}
  for (const [graphId, rawGraph] of Object.entries(board.graphs)) {
    if (!isRecord(rawGraph)) continue
    graphs[graphId] = {
      ...(typeof rawGraph.title === 'string' ? { title: rawGraph.title } : { title: graphId }),
      ...(typeof rawGraph.subtitle === 'string' ? { subtitle: rawGraph.subtitle } : {}),
      ...(typeof rawGraph.description === 'string' ? { description: rawGraph.description } : {}),
      nodes: Array.isArray(rawGraph.nodes)
        ? (rawGraph.nodes.filter(isRecord) as unknown as DrawNode[])
        : [],
      edges: Array.isArray(rawGraph.edges)
        ? (rawGraph.edges.filter(isRecord) as unknown as DrawGraphDef['edges'])
        : [],
    }
  }
  return {
    version: typeof board.version === 'string' ? board.version : '1.1',
    title: typeof board.title === 'string' ? board.title : '',
    subtitle: typeof board.subtitle === 'string' ? board.subtitle : '',
    ...(typeof board.description === 'string' ? { description: board.description } : {}),
    ...(typeof board.sourceDoc === 'string' ? { sourceDoc: board.sourceDoc } : {}),
    startGraph: typeof board.startGraph === 'string' ? board.startGraph : '',
    phases: Array.isArray(board.phases)
      ? (board.phases.filter(isRecord) as unknown as DrawDocument['phases'])
      : [],
    graphs,
  }
}

/**
 * Compute the increment carried by one successful store write: board-level
 * create/update/delete snapshots plus per-node/edge/graph CRUD changes for
 * Draw boards (reusing draw/live-crud.ts diff engine). Pure and unit-testable.
 */
export function buildBoardStoreEvent(
  kind: BoardStoreKind,
  previousStore: unknown,
  nextStore: unknown,
  meta: { revision: number; updatedAt: string; actorId?: string },
): BoardStoreEvent {
  const changes: BoardStoreChanges = {
    boards: [],
    nodes: [],
    edges: [],
    graphs: [],
    documentFields: [],
  }
  const changedBoards: unknown[] = []
  const removedBoardIds: string[] = []
  const previousById = new Map(storeBoards(previousStore).map((board) => [board.id, board]))
  const nextBoards = storeBoards(nextStore)
  const nextIds = new Set<string>()

  for (const next of nextBoards) {
    nextIds.add(next.id)
    const previous = previousById.get(next.id)
    if (!previous) {
      const change: BoardEventBoardChange = {
        boardId: next.id,
        kind: 'create',
        title: next.title,
      }
      changes.boards.push(change)
      changedBoards.push(next)
      continue
    }
    let previousJson: string
    let nextJson: string
    try {
      previousJson = JSON.stringify(previous)
      nextJson = JSON.stringify(next)
    } catch {
      previousJson = ''
      nextJson = ''
    }
    if (previousJson === nextJson) continue
    changes.boards.push({ boardId: next.id, kind: 'update', title: next.title })
    changedBoards.push(next)
    if (kind !== 'draw') continue
    const prevDoc = safeDrawDocument(previous)
    const nextDoc = safeDrawDocument(next)
    if (!prevDoc || !nextDoc) continue
    try {
      const diff = diffDrawDocuments(prevDoc, nextDoc, {
        boardId: next.id,
        source: 'external',
      })
      for (const change of diff.nodeChanges) {
        const entry: BoardEventNodeChange = {
          boardId: next.id,
          kind: change.kind,
          graphId: change.graphId,
          nodeId: change.nodeId,
          title: change.title,
          ...(change.changedFields?.length ? { changedFields: change.changedFields } : {}),
        }
        changes.nodes.push(entry)
      }
      for (const change of diff.edgeChanges) {
        const entry: BoardEventEdgeChange = {
          boardId: next.id,
          kind: change.kind,
          graphId: change.graphId,
          edgeKey: change.edgeKey,
          title: change.title,
          from: change.from,
          to: change.to,
        }
        changes.edges.push(entry)
      }
      for (const change of diff.graphChanges) {
        const entry: BoardEventGraphChange = {
          boardId: next.id,
          kind: change.kind,
          graphId: change.graphId,
          title: change.title,
          ...(change.changedFields?.length ? { changedFields: change.changedFields } : {}),
        }
        changes.graphs.push(entry)
      }
      if (diff.documentFields.length > 0) {
        const entry: BoardEventDocumentChange = {
          boardId: next.id,
          fields: diff.documentFields,
        }
        changes.documentFields.push(entry)
      }
    } catch {
      // Malformed board document: still emit the board-level update snapshot.
    }
  }

  for (const [boardId, previous] of previousById) {
    if (nextIds.has(boardId)) continue
    changes.boards.push({ boardId, kind: 'delete', title: previous.title })
    removedBoardIds.push(boardId)
  }

  return {
    kind,
    seq: meta.revision,
    revision: meta.revision,
    at: meta.updatedAt,
    actorId: meta.actorId?.trim().slice(0, 80) ?? '',
    changes,
    boards: changedBoards,
    removedBoardIds,
  }
}

export function parseEventSince(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) return null
  return Math.floor(parsed)
}

interface BoardEventClient {
  response: Response
  heartbeat: ReturnType<typeof setInterval> | null
  closed: boolean
}

function formatSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

export interface BoardEventHubOptions {
  revisionOf: (kind: BoardStoreKind) => number
  maxHistory?: number
}

/**
 * Tiny in-memory pub/sub + bounded replay log for board store writes.
 * Event seq == persisted store revision, so reconnects after a restart fall
 * back to a `resync` event (client pulls the full store snapshot and diffs).
 */
export class BoardEventHub {
  private readonly revisionOf: (kind: BoardStoreKind) => number
  private readonly maxHistory: number
  private readonly history = new Map<BoardStoreKind, BoardStoreEvent[]>()
  private readonly clients = new Map<BoardStoreKind, Set<BoardEventClient>>()

  constructor(options: BoardEventHubOptions) {
    this.revisionOf = options.revisionOf
    this.maxHistory = Math.max(1, options.maxHistory ?? DEFAULT_MAX_HISTORY)
  }

  subscriberCount(kind: BoardStoreKind): number {
    return this.clients.get(kind)?.size ?? 0
  }

  historyLength(kind: BoardStoreKind): number {
    return this.history.get(kind)?.length ?? 0
  }

  publish(event: BoardStoreEvent): void {
    if (!Number.isFinite(event.seq) || event.seq < 1) return
    const list = this.history.get(event.kind) ?? []
    if (!list.some((item) => item.seq === event.seq)) {
      list.push(event)
      while (list.length > this.maxHistory) list.shift()
      this.history.set(event.kind, list)
    }
    const clients = this.clients.get(event.kind)
    if (!clients) return
    for (const client of [...clients]) this.send(client, 'board', event)
  }

  publishFromStores(
    kind: BoardStoreKind,
    previousStore: unknown,
    nextStore: unknown,
    meta: { revision: number; updatedAt: string; actorId?: string },
  ): BoardStoreEvent {
    const event = buildBoardStoreEvent(kind, previousStore, nextStore, meta)
    this.publish(event)
    return event
  }

  private send(client: BoardEventClient, event: string, data: unknown): void {
    if (client.closed) return
    try {
      client.response.write(formatSse(event, data))
    } catch {
      this.dropClient(client)
    }
  }

  private dropClient(client: BoardEventClient): void {
    if (client.closed) return
    client.closed = true
    if (client.heartbeat) clearInterval(client.heartbeat)
    for (const set of this.clients.values()) set.delete(client)
    try {
      client.response.end()
    } catch {
      // Connection already gone.
    }
  }

  private backlog(
    kind: BoardStoreKind,
    since: number | null,
    current: number,
  ): BoardStoreEvent[] | null {
    if (since === null || since < 0) return null
    if (since === current) return []
    if (since > current) return null
    const bySeq = new Map((this.history.get(kind) ?? []).map((event) => [event.seq, event]))
    const events: BoardStoreEvent[] = []
    for (let seq = since + 1; seq <= current; seq += 1) {
      const event = bySeq.get(seq)
      if (!event) return null
      events.push(event)
    }
    return events
  }

  subscribe(kind: BoardStoreKind, sinceRaw: unknown, request: Request, response: Response): void {
    const current = Math.max(this.revisionOf(kind), this.history.get(kind)?.at(-1)?.seq ?? 0)
    const since = parseEventSince(sinceRaw)
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    response.write('retry: 2000\n\n')
    const backlog = this.backlog(kind, since, current)
    if (backlog !== null) {
      for (const event of backlog) {
        try {
          response.write(formatSse('board', event))
        } catch {
          return
        }
      }
    } else {
      const resync: BoardStoreResync = {
        kind,
        resync: true,
        seq: current,
        revision: current,
      }
      try {
        response.write(formatSse('resync', resync))
      } catch {
        return
      }
    }

    const clients = this.clients.get(kind) ?? new Set<BoardEventClient>()
    this.clients.set(kind, clients)
    const client: BoardEventClient = { response, heartbeat: null, closed: false }
    client.heartbeat = setInterval(() => {
      if (client.closed) return
      try {
        response.write(': ping\n\n')
      } catch {
        this.dropClient(client)
      }
    }, HEARTBEAT_MS)
    client.heartbeat.unref?.()
    clients.add(client)
    const cleanup = () => this.dropClient(client)
    request.on('close', cleanup)
    response.on('close', cleanup)
  }
}
