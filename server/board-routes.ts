import type express from 'express'
import {
  BOARD_STORE_KINDS,
  BoardFileStore,
  BoardStoreValidationError,
  type BoardStoreKind,
  type BoardStoreSnapshot,
} from './board-files'
import { BoardEventHub } from './board-events'

function parseSince(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : undefined
}

function parseBaseRevision(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return value
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 && Math.floor(parsed) === parsed
    ? parsed
    : undefined
}

function snapshotBody(snapshot: BoardStoreSnapshot) {
  return {
    ok: true,
    exists: snapshot.exists,
    revision: snapshot.revision,
    updatedAt: snapshot.updatedAt,
    store: snapshot.store,
  }
}

/** File-backed Board persistence routes for /draw and /UILab. */
export function registerBoardStoreRoutes(
  app: express.Express,
  storeDir: string,
): BoardEventHub {
  const stores = new Map<BoardStoreKind, BoardFileStore>(
    BOARD_STORE_KINDS.map((kind) => [kind, new BoardFileStore(storeDir, kind)]),
  )
  const hub = new BoardEventHub({
    revisionOf: (kind) => stores.get(kind)?.snapshot().revision ?? 0,
  })
  for (const kind of BOARD_STORE_KINDS) {
    const store = stores.get(kind) as BoardFileStore
    const route = `/api/${kind}/boards`

    app.get(route, (request, response) => {
      const since = parseSince(request.query.since)
      const snapshot = store.snapshot(since)
      response.json(snapshotBody(snapshot))
    })

    app.put(route, (request, response) => {
      const body = request.body as
        | { store?: unknown; baseRevision?: unknown; actorId?: unknown }
        | undefined
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        response.status(400).json({ ok: false, error: 'body must be { store, baseRevision }' })
        return
      }
      const baseRevision = parseBaseRevision(body.baseRevision)
      if (baseRevision === undefined) {
        response.status(400).json({ ok: false, error: 'baseRevision must be a non-negative integer' })
        return
      }
      try {
        const previous = store.snapshot()
        const result = store.write(body.store, baseRevision)
        if (!result.ok) {
          const snapshot = result.snapshot
          response.status(409).json({
            ok: false,
            code: result.code,
            exists: snapshot.exists,
            revision: snapshot.revision,
            updatedAt: snapshot.updatedAt,
            store: snapshot.store,
            error: 'board store changed on the server; merge and retry',
          })
          return
        }
        const actorId = typeof body.actorId === 'string' ? body.actorId : ''
        hub.publishFromStores(kind, previous.store, body.store, {
          revision: result.revision,
          updatedAt: result.updatedAt,
          actorId,
        })
        response.json({
          ok: true,
          revision: result.revision,
          seq: result.revision,
          updatedAt: result.updatedAt,
        })
      } catch (error) {
        if (error instanceof BoardStoreValidationError) {
          response.status(400).json({ ok: false, error: error.message })
          return
        }
        throw error
      }
    })
  }
  return hub
}
