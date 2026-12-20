import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RuntimeInfo, TaskNode } from '../shared/types'
import { ForestStore } from '../server/store'
import { countUnreadByScope, countUnreadResults, hasUnreadResult } from '../src/lib/read-state'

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
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'magichand-read-'))
})

afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true })
})

function node(overrides: Partial<TaskNode> = {}): TaskNode {
  return {
    id: 'task_1',
    sessionId: 'session_1',
    parentId: null,
    title: 'Task',
    prompt: 'Do the thing',
    status: 'done',
    result: 'A finished result',
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    completedAt: '2026-01-01T00:00:00.000Z',
    dshMessageId: null,
    finishReason: 'completed',
    durationMs: null,
    todos: [],
    activity: [],
    ...overrides,
  }
}

describe('unread result state', () => {
  it('only marks freshly completed nodes with a result as unread', () => {
    expect(hasUnreadResult(node({ resultReadAt: null }))).toBe(true)
    expect(hasUnreadResult(node({ resultReadAt: '2026-01-01T00:01:00.000Z' }))).toBe(false)
    expect(hasUnreadResult(node({ status: 'running', resultReadAt: null }))).toBe(false)
    expect(hasUnreadResult(node({ result: '', outcome: undefined, resultReadAt: null }))).toBe(false)
    expect(hasUnreadResult(node({ kind: 'thought', resultReadAt: null }))).toBe(false)
    expect(
      hasUnreadResult(
        node({
          kind: 'artifact',
          artifact: { kind: 'table', title: 'T', columns: ['A'], rows: [['1']] },
          resultReadAt: null,
        }),
      ),
    ).toBe(true)
  })

  it('treats state created before read tracking as already read', () => {
    expect(hasUnreadResult(node())).toBe(false)
    expect(hasUnreadResult(node({ result: 'old result' }))).toBe(false)
  })

  it('counts unread results across a tree', () => {
    expect(
      countUnreadResults([
        node({ id: 'a', resultReadAt: null }),
        node({ id: 'b', resultReadAt: '2026-01-01T00:01:00.000Z' }),
        node({ id: 'c', resultReadAt: null }),
        node({ id: 'd' }),
      ]),
    ).toBe(2)
  })

  it('splits unread results by the selected tree to match the Flow filter', () => {
    const nodes = [
      node({ id: 'a', sessionId: 'tree_a', resultReadAt: null }),
      node({ id: 'b', sessionId: 'tree_a', resultReadAt: '2026-01-01T00:01:00.000Z' }),
      node({ id: 'c', sessionId: 'tree_a', resultReadAt: null }),
      node({ id: 'd', sessionId: 'tree_b', resultReadAt: null }),
      node({ id: 'e', sessionId: 'tree_b', resultReadAt: '2026-01-01T00:01:00.000Z' }),
    ]
    expect(countUnreadByScope(nodes, 'tree_a')).toEqual({ scope: 2, other: 1, total: 3 })
    expect(countUnreadByScope(nodes, 'tree_b')).toEqual({ scope: 1, other: 2, total: 3 })
    expect(countUnreadByScope(nodes, 'tree_missing')).toEqual({ scope: 0, other: 3, total: 3 })
    expect(countUnreadByScope(nodes, null)).toEqual({ scope: 3, other: 0, total: 3 })
  })
})

describe('ForestStore result read markers', () => {
  function makeStore(): ForestStore {
    return new ForestStore(path.join(directory, 'state.json'), runtime)
  }

  it('marks a fresh result unread and clears it once opened', () => {
    const forest = makeStore()
    const { node: task } = forest.createTask({ prompt: 'First task', mode: 'new' })
    forest.updateNode(task.id, {
      status: 'done',
      result: 'Finished',
      resultReadAt: null,
    })
    expect(hasUnreadResult(forest.nodeById(task.id)!)).toBe(true)

    const read = forest.markResultRead(task.id)
    expect(read.node.resultReadAt).toEqual(expect.any(String))
    expect(hasUnreadResult(forest.nodeById(task.id)!)).toBe(false)

    const again = forest.markResultRead(task.id)
    expect(again.node.resultReadAt).toBe(read.node.resultReadAt)
  })

  it('keeps the new highlight until the node is explicitly marked read', () => {
    const forest = makeStore()
    const { node: task } = forest.createTask({ prompt: 'First task', mode: 'new' })
    forest.updateNode(task.id, { status: 'done', result: 'Finished', resultReadAt: null })

    // Unrelated state updates and snapshots must not dismiss the highlight.
    forest.updateNode(task.id, { title: 'Renamed while still unread' })
    expect(hasUnreadResult(forest.nodeById(task.id)!)).toBe(true)
    expect(countUnreadResults(forest.state.nodes)).toBe(1)

    // Only the explicit acknowledgement (row click / opening the node) clears it.
    forest.markResultRead(task.id)
    expect(hasUnreadResult(forest.nodeById(task.id)!)).toBe(false)
    expect(countUnreadResults(forest.state.nodes)).toBe(0)
  })

  it('marks result table nodes unread when they are created', () => {
    const forest = makeStore()
    const { node: task, session } = forest.createTask({ prompt: 'Make a table', mode: 'new' })
    forest.updateNode(task.id, { status: 'done', result: 'Done', resultReadAt: null })
    const [artifact] = forest.addArtifacts(task.id, [
      { kind: 'table', title: 'Comparison', columns: ['A'], rows: [['1']] },
    ])
    expect(artifact.resultReadAt).toBeNull()
    expect(hasUnreadResult(forest.nodeById(artifact.id)!)).toBe(true)
    forest.markResultRead(artifact.id)
    expect(hasUnreadResult(forest.nodeById(artifact.id)!)).toBe(false)
    expect(session.id).toBe(task.sessionId)
  })

  it('clears stale read markers when a node is re-queued for evaluation', () => {
    const forest = makeStore()
    const { node: task } = forest.createTask({ prompt: 'First task', mode: 'new' })
    forest.updateNode(task.id, { status: 'done', result: 'Old result', resultReadAt: null })
    forest.markResultRead(task.id)
    const reevaluated = forest.updateNodeContent(task.id, {
      content: 'Revised task',
      reevaluate: true,
    })
    expect(reevaluated.node.status).toBe('queued')
    expect(reevaluated.node.resultReadAt).toBeUndefined()
    expect(hasUnreadResult(reevaluated.node)).toBe(false)
  })

  it('throws for a missing node', () => {
    const forest = makeStore()
    expect(() => forest.markResultRead('missing')).toThrow(/Node not found/)
  })
})
