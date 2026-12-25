/** Wire types for the lightweight cross-device board message channel (SSE). */

export type BoardStoreKind = 'draw' | 'uilab'

export type BoardCrudKind = 'create' | 'update' | 'delete'

export interface BoardEventBoardChange {
  boardId: string
  kind: BoardCrudKind
  title: string
}

export interface BoardEventNodeChange {
  boardId: string
  kind: BoardCrudKind
  graphId: string
  nodeId: string
  title: string
  changedFields?: string[]
}

export interface BoardEventEdgeChange {
  boardId: string
  kind: BoardCrudKind
  graphId: string
  edgeKey: string
  title: string
  from?: string
  to?: string
}

export interface BoardEventGraphChange {
  boardId: string
  kind: BoardCrudKind
  graphId: string
  title: string
  changedFields?: string[]
}

export interface BoardEventDocumentChange {
  boardId: string
  fields: string[]
}

export interface BoardStoreChanges {
  boards: BoardEventBoardChange[]
  nodes: BoardEventNodeChange[]
  edges: BoardEventEdgeChange[]
  graphs: BoardEventGraphChange[]
  documentFields: BoardEventDocumentChange[]
}

/**
 * One commit on the board store file. `seq` equals the persisted store
 * `revision` so it stays monotonic across server restarts; `boards` carries
 * only the created/updated board snapshots for incremental client patching,
 * and `removedBoardIds` carries deletions.
 */
export interface BoardStoreEvent {
  kind: BoardStoreKind
  seq: number
  revision: number
  at: string
  actorId: string
  changes: BoardStoreChanges
  boards: unknown[]
  removedBoardIds: string[]
}

/** Sent when a reconnecting client cannot replay the missed sequence and must pull a full snapshot. */
export interface BoardStoreResync {
  kind: BoardStoreKind
  resync: true
  seq: number
  revision: number
}

export const BOARD_EVENT_CHANNELS: Record<BoardStoreKind, string> = {
  draw: 'draw-boards',
  uilab: 'uilab-boards',
}

export function isBoardStoreEvent(value: unknown): value is BoardStoreEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const event = value as Partial<BoardStoreEvent>
  return (
    (event.kind === 'draw' || event.kind === 'uilab') &&
    typeof event.seq === 'number' &&
    typeof event.revision === 'number' &&
    typeof event.at === 'string' &&
    typeof event.actorId === 'string' &&
    Array.isArray(event.boards) &&
    Array.isArray(event.removedBoardIds) &&
    Boolean(event.changes) &&
    typeof event.changes === 'object'
  )
}

export function isBoardStoreResync(value: unknown): value is BoardStoreResync {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const event = value as Partial<BoardStoreResync>
  return (
    event.resync === true &&
    (event.kind === 'draw' || event.kind === 'uilab') &&
    typeof event.seq === 'number' &&
    typeof event.revision === 'number'
  )
}
