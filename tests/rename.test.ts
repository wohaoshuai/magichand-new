import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RuntimeInfo } from '../shared/types'
import { ForestStore, HttpError } from '../server/store'

const runtime: RuntimeInfo = {
  mode: 'demo',
  status: 'ready',
  label: 'Test runtime',
  error: null,
  provider: 'test-provider',
  model: 'test-model',
  cwd: '/tmp',
  pendingApprovals: [],
}

let directory: string
const stores: ForestStore[] = []

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'magichand-rename-'))
})

afterEach(() => {
  for (const forest of stores.splice(0)) {
    try {
      forest.persist()
    } catch {
      // The temp directory may already be gone.
    }
  }
  fs.rmSync(directory, { recursive: true, force: true })
})

function store(): ForestStore {
  const forest = new ForestStore(path.join(directory, 'state.json'), runtime)
  stores.push(forest)
  return forest
}

describe('rename tree', () => {
  it('renames a tree, persists the label, and keeps its nodes untouched', () => {
    const forest = store()
    const created = forest.createTask({ prompt: 'Original tree', mode: 'new' })
    const before = forest.nodeById(created.node.id)
    const updatedAt = created.session.updatedAt

    const renamed = forest.renameSession(created.session.id, '  **Release**   checklist  ')
    expect(renamed.title).toBe('Release checklist')
    expect(renamed.updatedAt).toBe(updatedAt)
    expect(forest.nodeById(created.node.id)).toEqual(before)
    expect(forest.sessionsFor(created.session.id)).toHaveLength(1)
    forest.persist()

    const reloaded = new ForestStore(path.join(directory, 'state.json'), runtime)
    stores.push(reloaded)
    expect(reloaded.state.sessions.find((s) => s.id === created.session.id)?.title).toBe(
      'Release checklist',
    )
  })

  it('can rename archived trees without restoring them', () => {
    const forest = store()
    const created = forest.createTask({ prompt: 'Archived tree', mode: 'new' })
    forest.archiveSession(created.session.id)
    const renamed = forest.renameSession(created.session.id, 'Archived, renamed')
    expect(renamed.title).toBe('Archived, renamed')
    expect(renamed.archivedAt).toEqual(expect.any(String))
  })

  it('is idempotent for the same title', () => {
    const forest = store()
    const created = forest.createTask({ prompt: 'Same title', mode: 'new' })
    const updatedAt = created.session.updatedAt
    const again = forest.renameSession(created.session.id, created.session.title)
    expect(again.title).toBe(created.session.title)
    expect(again.updatedAt).toBe(updatedAt)
  })

  it('rejects empty, too-long, and unknown trees', () => {
    const forest = store()
    const created = forest.createTask({ prompt: 'Tree', mode: 'new' })
    const expectHttp = (fn: () => unknown, status: number, pattern: RegExp) => {
      try {
        fn()
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError)
        expect((error as HttpError).status).toBe(status)
        expect((error as HttpError).message).toMatch(pattern)
        return
      }
      throw new Error(`Expected HttpError ${status}`)
    }
    expectHttp(() => forest.renameSession(created.session.id, '   '), 400, /empty/i)
    expectHttp(() => forest.renameSession(created.session.id, 'x'.repeat(121)), 400, /too long/i)
    expectHttp(() => forest.renameSession('missing', 'Name'), 404, /not found/i)
    expect(forest.state.sessions.find((s) => s.id === created.session.id)?.title).toBe(
      created.session.title,
    )
  })
})
