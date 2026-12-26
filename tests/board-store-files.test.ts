import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import express from 'express'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BOARD_STORE_FILES,
  BoardFileStore,
  BoardStoreValidationError,
  validateBoardStore,
  type BoardStoreSnapshot,
} from '../server/board-files'
import { registerBoardStoreRoutes } from '../server/board-routes'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'magichand-board-files-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function drawStore(title = 'Board') {
  return {
    version: 1,
    activeBoardId: 'b1',
    boards: [
      {
        id: 'b1',
        title,
        startGraph: 'flow',
        graphs: { flow: { title: 'Flow', nodes: [], edges: [] } },
      },
    ],
  }
}

function uilabStore(title = 'UI Board') {
  return {
    version: 1,
    activeBoardId: 'u1',
    boards: [{ id: 'u1', title, items: [] }],
  }
}

describe('BoardFileStore', () => {
  it('persists stores as revisioned JSON files and supports sinceRevision pulls', () => {
    const dir = makeTempDir()
    const store = new BoardFileStore(dir, 'draw')
    expect(store.snapshot()).toEqual({ exists: false, revision: 0, updatedAt: null, store: null })

    const first = store.write(drawStore('First'), 0)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.revision).toBe(1)
    const file = path.join(dir, BOARD_STORE_FILES.draw)
    expect(fs.existsSync(file)).toBe(true)
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'))
    expect(onDisk.kind).toBe('draw')
    expect(onDisk.revision).toBe(1)
    expect(onDisk.store.boards[0].title).toBe('First')

    const full = store.snapshot()
    expect(full.exists).toBe(true)
    expect(full.revision).toBe(1)
    expect((full.store as { boards: Array<{ title: string }> }).boards[0].title).toBe('First')

    const unchanged = store.snapshot(1)
    expect(unchanged.exists).toBe(true)
    expect(unchanged.revision).toBe(1)
    expect(unchanged.store).toBeNull()

    const second = store.write(drawStore('Second'), 1)
    expect(second.ok && second.revision).toBe(2)
    const changed = store.snapshot(1)
    expect(changed.revision).toBe(2)
    expect((changed.store as { boards: Array<{ title: string }> }).boards[0].title).toBe('Second')
  })

  it('rejects stale baseRevision writes with a conflict snapshot', () => {
    const dir = makeTempDir()
    const store = new BoardFileStore(dir, 'uilab')
    expect(store.write(uilabStore('One'), 0).ok).toBe(true)
    expect(store.write(uilabStore('Two'), 1).ok).toBe(true)
    const stale = store.write(uilabStore('Stale'), 1)
    expect(stale.ok).toBe(false)
    if (stale.ok) return
    expect(stale.code).toBe('conflict')
    const snapshot = stale.snapshot
    expect(snapshot.revision).toBe(2)
    expect((snapshot.store as { boards: Array<{ title: string }> }).boards[0].title).toBe('Two')
    const current = store.snapshot()
    expect((current.store as { boards: Array<{ title: string }> }).boards[0].title).toBe('Two')
  })

  it('validates store shapes before writing', () => {
    const dir = makeTempDir()
    const store = new BoardFileStore(dir, 'draw')
    expect(validateBoardStore('draw', null)).toMatch(/object/)
    expect(validateBoardStore('draw', { version: 1, activeBoardId: 'x', boards: [] })).toMatch(
      /at least one/,
    )
    expect(
      validateBoardStore('draw', {
        version: 1,
        activeBoardId: 'b1',
        boards: [{ id: 'b1', title: 'Bad', startGraph: 'missing', graphs: {} }],
      }),
    ).toMatch(/startGraph/)
    expect(validateBoardStore('uilab', uilabStore())).toBeNull()
    expect(() => store.write({ version: 1, boards: [] }, 0)).toThrow(BoardStoreValidationError)
    expect(fs.existsSync(store.file)).toBe(false)
  })

  it('quarantines a corrupt store file instead of crashing', () => {
    const dir = makeTempDir()
    const store = new BoardFileStore(dir, 'draw')
    fs.writeFileSync(store.file, '{broken json')
    const snapshot = store.snapshot()
    expect(snapshot).toEqual({ exists: false, revision: 0, updatedAt: null, store: null })
    expect(fs.readdirSync(dir).some((name) => name.includes('.corrupt-'))).toBe(true)
    expect(store.write(drawStore('Recovered'), 0).ok).toBe(true)
  })
})

describe('board store routes', () => {
  async function withServer(
    run: (base: string, dir: string) => Promise<void>,
  ): Promise<void> {
    const dir = makeTempDir()
    const app = express()
    app.use(express.json({ limit: '2mb' }))
    registerBoardStoreRoutes(app, dir)
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening))
    })
    try {
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('no port')
      await run(`http://127.0.0.1:${address.port}`, dir)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }

  it('serves GET/PUT with revision conflicts for draw and isolates uilab', async () => {
    await withServer(async (base, dir) => {
      const empty = (await (await fetch(`${base}/api/draw/boards`)).json()) as BoardStoreSnapshot
      expect(empty.exists).toBe(false)
      expect(empty.revision).toBe(0)

      const created = await fetch(`${base}/api/draw/boards`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: drawStore('Created'), baseRevision: 0 }),
      })
      expect(created.status).toBe(200)
      expect(((await created.json()) as { revision: number }).revision).toBe(1)

      const since = (await (await fetch(`${base}/api/draw/boards?since=1`)).json()) as BoardStoreSnapshot
      expect(since.exists).toBe(true)
      expect(since.revision).toBe(1)
      expect(since.store).toBeNull()

      const stale = await fetch(`${base}/api/draw/boards`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: drawStore('Stale'), baseRevision: 0 }),
      })
      expect(stale.status).toBe(409)
      const conflict = (await stale.json()) as {
        code: string
        revision: number
        store: { boards: Array<{ title: string }> }
      }
      expect(conflict.code).toBe('conflict')
      expect(conflict.revision).toBe(1)
      expect(conflict.store.boards[0].title).toBe('Created')

      const bad = await fetch(`${base}/api/draw/boards`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: { version: 1, boards: [] }, baseRevision: 1 }),
      })
      expect(bad.status).toBe(400)

      const uilab = (await (await fetch(`${base}/api/uilab/boards`)).json()) as BoardStoreSnapshot
      expect(uilab.exists).toBe(false)
      expect(fs.existsSync(path.join(dir, BOARD_STORE_FILES.draw))).toBe(true)
      expect(fs.existsSync(path.join(dir, BOARD_STORE_FILES.uilab))).toBe(false)
    })
  })
})
