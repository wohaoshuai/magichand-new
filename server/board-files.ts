import fs from 'node:fs'
import path from 'node:path'

/** Product board stores persisted on the server filesystem (not just localStorage). */
export type BoardStoreKind = 'draw' | 'uilab'

export const BOARD_STORE_FILES: Record<BoardStoreKind, string> = {
  draw: 'draw-boards.json',
  uilab: 'uilab-boards.json',
}

export const BOARD_STORE_KINDS: BoardStoreKind[] = ['draw', 'uilab']

const MAX_BOARDS = 100
const MAX_STORE_BYTES = 8 * 1024 * 1024

export interface BoardStoreEnvelope {
  version: 1
  kind: BoardStoreKind
  revision: number
  updatedAt: string
  store: unknown
}

export interface BoardStoreSnapshot {
  exists: boolean
  revision: number
  updatedAt: string | null
  store: unknown | null
}

export interface BoardStoreConflict {
  ok: false
  code: 'conflict'
  snapshot: BoardStoreSnapshot
}

export interface BoardStoreWriteOk {
  ok: true
  revision: number
  updatedAt: string
}

export type BoardStoreWriteResult = BoardStoreWriteOk | BoardStoreConflict

export class BoardStoreValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BoardStoreValidationError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function validateBoard(kind: BoardStoreKind, board: unknown): string | null {
  if (!isRecord(board)) return 'each board must be an object'
  if (typeof board.id !== 'string' || !board.id.trim()) return 'each board needs a string id'
  if (typeof board.title !== 'string') return 'each board needs a string title'
  if (kind === 'draw') {
    if (!isRecord(board.graphs)) return 'draw boards need a graphs object'
    if (typeof board.startGraph !== 'string' || !(board.startGraph in board.graphs)) {
      return 'draw boards need a startGraph that exists in graphs'
    }
  } else {
    if (!Array.isArray(board.items)) return 'uilab boards need an items array'
  }
  return null
}

/** Structural guard for stores accepted from browsers; deep sanitizing stays in the clients. */
export function validateBoardStore(kind: BoardStoreKind, raw: unknown): string | null {
  if (!isRecord(raw)) return 'store must be a JSON object'
  if (raw.version !== 1) return 'store.version must be 1'
  if (!Array.isArray(raw.boards)) return 'store.boards must be an array'
  if (raw.boards.length === 0) return 'store.boards must contain at least one board'
  if (raw.boards.length > MAX_BOARDS) return `store.boards cannot exceed ${MAX_BOARDS} boards`
  if (typeof raw.activeBoardId !== 'string' || !raw.activeBoardId.trim()) {
    return 'store.activeBoardId must be a non-empty string'
  }
  const ids = new Set<string>()
  for (const board of raw.boards) {
    const problem = validateBoard(kind, board)
    if (problem) return problem
    const id = (board as { id: string }).id.trim()
    if (ids.has(id)) return `duplicate board id: ${id}`
    ids.add(id)
  }
  if (!ids.has(raw.activeBoardId.trim())) return 'store.activeBoardId must reference a board'
  let json: string
  try {
    json = JSON.stringify(raw)
  } catch {
    return 'store must be JSON serializable'
  }
  if (Buffer.byteLength(json, 'utf8') > MAX_STORE_BYTES) return 'store is too large'
  return null
}

/**
 * One JSON file per product store under the Magic Hand store directory:
 * `{ version, kind, revision, updatedAt, store }`. Writes are atomic
 * (same-directory temp file + rename) and optimistic-concurrency guarded by
 * the file revision, so multiple devices cannot silently clobber each other.
 */
export class BoardFileStore {
  readonly kind: BoardStoreKind
  readonly file: string

  constructor(storeDir: string, kind: BoardStoreKind) {
    this.kind = kind
    this.file = path.join(storeDir, BOARD_STORE_FILES[kind])
  }

  private quarantineCorrupt(): void {
    try {
      if (!fs.existsSync(this.file)) return
      const suffix = `.corrupt-${Date.now()}`
      fs.renameSync(this.file, `${this.file}${suffix}`)
    } catch {
      // Best effort: a leftover corrupt file must not crash requests.
    }
  }

  private readEnvelope(): BoardStoreEnvelope | null {
    if (!fs.existsSync(this.file)) return null
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      if (!isRecord(parsed)) throw new Error('envelope must be an object')
      const revision = Number(parsed.revision)
      if (!Number.isFinite(revision) || revision < 1) throw new Error('bad revision')
      if (parsed.version !== 1 || parsed.kind !== this.kind) throw new Error('bad envelope header')
      if (typeof parsed.updatedAt !== 'string') throw new Error('bad updatedAt')
      const problem = validateBoardStore(this.kind, parsed.store)
      if (problem) throw new Error(problem)
      return {
        version: 1,
        kind: this.kind,
        revision: Math.floor(revision),
        updatedAt: parsed.updatedAt,
        store: parsed.store,
      }
    } catch {
      this.quarantineCorrupt()
      return null
    }
  }

  /** Missing/null `sinceRevision` returns the full store; a matching revision omits it. */
  snapshot(sinceRevision?: number | null): BoardStoreSnapshot {
    const envelope = this.readEnvelope()
    if (!envelope) {
      return { exists: false, revision: 0, updatedAt: null, store: null }
    }
    const includeStore =
      sinceRevision === undefined ||
      sinceRevision === null ||
      !Number.isFinite(sinceRevision) ||
      Math.floor(sinceRevision) !== envelope.revision
    return {
      exists: true,
      revision: envelope.revision,
      updatedAt: envelope.updatedAt,
      store: includeStore ? envelope.store : null,
    }
  }

  write(store: unknown, baseRevision?: number | null): BoardStoreWriteResult {
    const problem = validateBoardStore(this.kind, store)
    if (problem) throw new BoardStoreValidationError(problem)
    const current = this.readEnvelope()
    const currentRevision = current?.revision ?? 0
    const expected =
      baseRevision === undefined || baseRevision === null ? 0 : Number(baseRevision)
    if (!Number.isFinite(expected) || Math.floor(expected) !== expected || expected < 0) {
      throw new BoardStoreValidationError('baseRevision must be a non-negative integer')
    }
    if (expected !== currentRevision) {
      return {
        ok: false,
        code: 'conflict',
        snapshot: {
          exists: Boolean(current),
          revision: currentRevision,
          updatedAt: current?.updatedAt ?? null,
          store: current?.store ?? null,
        },
      }
    }
    const revision = currentRevision + 1
    const updatedAt = new Date().toISOString()
    const envelope: BoardStoreEnvelope = {
      version: 1,
      kind: this.kind,
      revision,
      updatedAt,
      store,
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const temp = `${this.file}.${process.pid}.${Date.now()}.tmp`
    try {
      fs.writeFileSync(temp, `${JSON.stringify(envelope, null, 2)}\n`, { mode: 0o600 })
      fs.renameSync(temp, this.file)
    } finally {
      try {
        if (fs.existsSync(temp)) fs.unlinkSync(temp)
      } catch {
        // Ignore temp cleanup failures.
      }
    }
    return { ok: true, revision, updatedAt }
  }
}
