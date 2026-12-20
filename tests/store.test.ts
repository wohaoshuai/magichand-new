import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RuntimeInfo } from '../shared/types'
import { ForestStore, HttpError } from '../server/store'
import { seedDemoForest } from '../server/demo-seed'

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

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'magichand-store-'))
})

afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true })
})

function store(seed = false): ForestStore {
  return new ForestStore(
    path.join(directory, 'state.json'),
    runtime,
    seed ? () => seedDemoForest() : undefined,
  )
}

describe('ForestStore task growth', () => {
  it('starts a tree, then inherits from its latest node', () => {
    const forest = store()
    const first = forest.createTask({ prompt: 'First task', mode: 'new' })
    expect(forest.state.sessions).toHaveLength(1)
    expect(first.node.parentId).toBeNull()
    expect(first.session.dshSessionId).toMatch(/^session-/)

    forest.updateNode(first.node.id, { status: 'done', result: 'one' })
    const second = forest.createTask({
      prompt: 'Follow-up',
      mode: 'inherit',
      sessionId: first.session.id,
    })
    expect(forest.state.sessions).toHaveLength(1)
    expect(second.node.parentId).toBe(first.node.id)
    expect(second.node.sessionId).toBe(first.session.id)
    expect(forest.latestNode(first.session.id)?.prompt).toBe('Follow-up')
  })

  it('starts a separate tree for an independent task', () => {
    const forest = store()
    const first = forest.createTask({ prompt: 'Tree one', mode: 'new' })
    forest.updateNode(first.node.id, { status: 'done' })
    const second = forest.createTask({ prompt: 'Tree two', mode: 'new' })
    expect(forest.state.sessions).toHaveLength(2)
    expect(second.node.parentId).toBeNull()
    expect(second.session.id).not.toBe(first.session.id)
  })

  it('refuses to inherit while the tree is working', () => {
    const forest = store()
    const first = forest.createTask({ prompt: 'First task', mode: 'new' })
    expect(() =>
      forest.createTask({ prompt: 'Too soon', mode: 'inherit', sessionId: first.session.id }),
    ).toThrowError(HttpError)
    expect(() =>
      forest.createTask({ prompt: 'Too soon', mode: 'inherit', sessionId: first.session.id }),
    ).toThrow(/still running/)
  })

  it('rejects empty prompts and a missing inherit target', () => {
    const forest = store()
    expect(() => forest.createTask({ prompt: '   ', mode: 'new' })).toThrow(/empty/)
    expect(() =>
      forest.createTask({ prompt: 'Follow up', mode: 'inherit', sessionId: 'missing' }),
    ).toThrow(/no longer exists/)
  })

  it('queues human notes as map nodes and keeps queued notes across reload', () => {
    const forest = store()
    const first = forest.createTask({ prompt: 'First task', mode: 'new' })
    forest.updateNode(first.node.id, { status: 'done' })
    const note = forest.createNote({ sessionId: first.session.id, content: 'Add a test for this edge case.' })
    expect(note.node.kind).toBe('note')
    expect(note.node.status).toBe('queued')
    expect(note.node.parentId).toBe(first.node.id)
    expect(forest.hasActiveTask(first.session.id)).toBe(true)
    forest.persist()

    const reloaded = new ForestStore(path.join(directory, 'state.json'), runtime)
    expect(reloaded.nodeById(note.node.id)?.status).toBe('queued')
  })

  it('attaches result nodes without changing the prompt chain', () => {
    const forest = store()
    const first = forest.createTask({ prompt: 'Build a comparison table', mode: 'new' })
    forest.updateNode(first.node.id, { status: 'done', result: 'table is attached' })
    const artifacts = forest.addArtifacts(first.node.id, [
      {
        kind: 'table',
        title: 'Options',
        columns: ['Name', 'Value'],
        rows: [['a', '1']],
      },
    ])
    expect(artifacts).toHaveLength(1)
    expect(artifacts[0]).toMatchObject({
      kind: 'artifact',
      author: 'agent',
      parentId: first.node.id,
      status: 'done',
    })
    expect(forest.latestTaskNode(first.session.id)?.id).toBe(first.node.id)
    expect(forest.latestNode(first.session.id)?.id).toBe(artifacts[0].id)

    const followUp = forest.createTask({
      prompt: 'Continue with the next step',
      mode: 'inherit',
      sessionId: first.session.id,
    })
    expect(followUp.node.parentId).toBe(first.node.id)
  })

  it('marks unfinished work as interrupted on reload', () => {
    const forest = store()
    const { node } = forest.createTask({ prompt: 'Interrupted task', mode: 'new' })
    forest.updateNode(node.id, { status: 'running', startedAt: new Date().toISOString() })
    forest.persist()

    const reloaded = new ForestStore(path.join(directory, 'state.json'), runtime)
    const restored = reloaded.nodeById(node.id)
    expect(restored?.status).toBe('error')
    expect(restored?.finishReason).toBe('interrupted')
  })
})

describe('demo seed', () => {
  it('provides a readable three-tree demo forest', () => {
    const forest = store(true)
    expect(forest.state.sessions.map((session) => session.title)).toEqual([
      'Archive motion',
      'Brand field notes',
      'DSH bridge',
    ])
    expect(forest.state.nodes).toHaveLength(12)
    expect(forest.state.nodes.every((node) => node.status === 'done')).toBe(true)
    expect(forest.state.nodes.filter((node) => node.parentId === null)).toHaveLength(3)
  })
})
