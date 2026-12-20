import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ForestState, RuntimeInfo, TaskNode } from '../shared/types'
import { ForestStore, HttpError } from '../server/store'
import { partitionForest, sessionHasActiveNodes } from '../src/lib/archive'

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
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'magichand-archive-'))
})

afterEach(() => {
  for (const forest of stores.splice(0)) {
    try {
      forest.persist()
    } catch {
      // The directory may already be gone.
    }
  }
  fs.rmSync(directory, { recursive: true, force: true })
})

function store(): ForestStore {
  const forest = new ForestStore(path.join(directory, 'state.json'), runtime)
  stores.push(forest)
  return forest
}

function expectStatus(fn: () => unknown, status: number, pattern: RegExp): void {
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

function baseState(): ForestState {
  const node = (id: string, sessionId: string, status: TaskNode['status']): TaskNode => ({
    id,
    sessionId,
    parentId: null,
    title: id,
    prompt: id,
    status,
    result: '',
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    completedAt: null,
    dshMessageId: null,
    finishReason: null,
    durationMs: null,
    todos: [],
    activity: [],
  })
  return {
    sessions: [
      { id: 's1', dshSessionId: 'd1', title: 'One', createdAt: '', updatedAt: '' },
      {
        id: 's2',
        dshSessionId: 'd2',
        title: 'Two',
        createdAt: '',
        updatedAt: '',
        archivedAt: '2026-01-02T00:00:00.000Z',
      },
      {
        id: 's3',
        dshSessionId: 'd3',
        title: 'Three',
        createdAt: '',
        updatedAt: '',
        archivedAt: '2026-01-03T00:00:00.000Z',
      },
    ],
    nodes: [node('n1', 's1', 'done'), node('n2', 's2', 'done'), node('n3', 's3', 'running')],
    runtime,
    revision: 1,
  }
}

describe('forest archive', () => {
  it('archives any tree without deleting its nodes and persists the marker', () => {
    const forest = store()
    const first = forest.createTask({ prompt: 'First tree', mode: 'new' })
    const second = forest.createTask({ prompt: 'Second tree', mode: 'new' })
    forest.updateNode(first.node.id, { status: 'done', result: 'kept' })
    forest.updateNode(second.node.id, { status: 'done' })

    const archived = forest.archiveSession(first.session.id)
    expect(archived.archivedAt).toEqual(expect.any(String))
    expect(forest.sessionsFor(first.session.id)).toHaveLength(1)
    expect(forest.nodeById(first.node.id)?.result).toBe('kept')

    forest.persist()
    const reloaded = new ForestStore(path.join(directory, 'state.json'), runtime)
    stores.push(reloaded)
    expect(reloaded.state.sessions.find((s) => s.id === first.session.id)?.archivedAt).toEqual(
      expect.any(String),
    )
    expect(reloaded.state.nodes).toHaveLength(2)

    const restored = reloaded.restoreSession(first.session.id)
    expect(restored.archivedAt).toBeUndefined()
    expect(reloaded.sessionsFor(first.session.id)).toHaveLength(1)
  })

  it('keeps the tree visible to active scheduling intent only after restore', () => {
    const forest = store()
    const root = forest.createTask({ prompt: 'Root', mode: 'new' })
    forest.updateNode(root.node.id, { status: 'done' })
    const thought = forest.createThought({
      sessionId: root.session.id,
      parentId: root.node.id,
      content: 'Idea',
    })
    const note = forest.createNote({
      sessionId: root.session.id,
      parentId: root.node.id,
      content: 'Queued note',
    })
    expect(note.node.status).toBe('queued')

    forest.archiveSession(root.session.id)
    // Archiving is idempotent and keeps the original archived timestamp.
    expect(forest.archiveSession(root.session.id).archivedAt).toEqual(expect.any(String))

    expect(forest.hasActiveTask(root.session.id)).toBe(true)
    expectStatus(
      () =>
        forest.createTask({
          prompt: 'Follow-up',
          mode: 'inherit',
          sessionId: root.session.id,
        }),
      409,
      /archived/i,
    )
    expectStatus(
      () => forest.createNote({ sessionId: root.session.id, content: 'Later note' }),
      409,
      /archived/i,
    )
    expectStatus(
      () => forest.createThought({ sessionId: root.session.id, content: 'Later idea' }),
      409,
      /archived/i,
    )
    expectStatus(
      () => forest.updateNodeContent(thought.node.id, { content: 'Edited idea' }),
      409,
      /archived/i,
    )
    expectStatus(() => forest.queueNodeForAgent(thought.node.id), 409, /archived/i)

    const restored = forest.restoreSession(root.session.id)
    expect(restored.archivedAt).toBeUndefined()
    const follow = forest.createTask({
      prompt: 'Follow-up',
      mode: 'inherit',
      sessionId: root.session.id,
    })
    expect(follow.node.parentId).toBe(note.node.id)
  })

  it('blocks retrying a failed node while its tree is archived', () => {
    const forest = store()
    const root = forest.createTask({ prompt: 'Will fail', mode: 'new' })
    forest.setTaskError(root.node.id, 'boom')
    forest.archiveSession(root.session.id)
    expectStatus(() => forest.retryFailedNode(root.node.id), 409, /archived/i)
    forest.restoreSession(root.session.id)
    expect(forest.retryFailedNode(root.node.id).node.status).toBe('queued')
  })

  it('archives a tree with a running task and keeps the result that arrives afterward', () => {
    const forest = store()
    const root = forest.createTask({ prompt: 'Long task', mode: 'new' })
    forest.updateNode(root.node.id, {
      status: 'running',
      startedAt: new Date().toISOString(),
    })
    forest.archiveSession(root.session.id)
    expect(forest.data.sessions.find((s) => s.id === root.session.id)?.archivedAt).toEqual(
      expect.any(String),
    )

    // The already-dispatched turn finishes while the tree is archived.
    forest.updateNode(root.node.id, { status: 'done', result: 'finished anyway' })
    expect(forest.nodeById(root.node.id)?.result).toBe('finished anyway')

    forest.restoreSession(root.session.id)
    expect(forest.nodeById(root.node.id)).toMatchObject({
      status: 'done',
      result: 'finished anyway',
    })
  })

  it('keeps queued work paused across a server restart in an archived tree', () => {
    const forest = store()
    const root = forest.createTask({ prompt: 'Queued in archived tree', mode: 'new' })
    forest.archiveSession(root.session.id)
    forest.persist()

    const reloaded = new ForestStore(path.join(directory, 'state.json'), runtime)
    stores.push(reloaded)
    expect(reloaded.nodeById(root.node.id)?.status).toBe('queued')
    expect(reloaded.state.sessions.find((s) => s.id === root.session.id)?.archivedAt).toEqual(
      expect.any(String),
    )
    reloaded.restoreSession(root.session.id)
    expect(reloaded.nodeById(root.node.id)?.status).toBe('queued')
  })

  it('rejects unknown tree ids for archive and restore', () => {
    const forest = store()
    expectStatus(() => forest.archiveSession('missing'), 404, /not found/i)
    expectStatus(() => forest.restoreSession('missing'), 404, /not found/i)
  })
})

describe('partitionForest', () => {
  it('separates active and archived trees, most recently archived first', () => {
    const state = baseState()
    const partition = partitionForest(state)

    expect(partition.activeState.sessions.map((s) => s.id)).toEqual(['s1'])
    expect(partition.activeState.nodes.map((n) => n.id)).toEqual(['n1'])
    expect(partition.archivedSessions.map((s) => s.id)).toEqual(['s3', 's2'])
    expect(partition.archivedNodes.map((n) => n.id)).toEqual(['n2', 'n3'])
    expect(state.sessions).toHaveLength(3)
    expect(partition.activeState.revision).toBe(state.revision)
  })

  it('detects running or queued nodes', () => {
    expect(sessionHasActiveNodes([])).toBe(false)
    expect(sessionHasActiveNodes(baseState().nodes.filter((n) => n.id === 'n1'))).toBe(false)
    expect(sessionHasActiveNodes(baseState().nodes.filter((n) => n.id === 'n3'))).toBe(true)
  })
})
