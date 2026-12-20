import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RuntimeInfo, TaskNode } from '../shared/types'
import { ForestStore } from '../server/store'
import { canRetryFailedNode } from '../src/lib/node-edit'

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
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'magichand-retry-'))
})

afterEach(() => {
  for (const forest of stores.splice(0)) {
    try {
      forest.persist()
    } catch {
      // The test may already have removed the directory.
    }
  }
  fs.rmSync(directory, { recursive: true, force: true })
})

function store(): ForestStore {
  const forest = new ForestStore(path.join(directory, 'state.json'), runtime)
  stores.push(forest)
  return forest
}

function node(overrides: Partial<TaskNode> = {}): TaskNode {
  return {
    id: 'task_1',
    sessionId: 'session_1',
    parentId: null,
    title: 'Task',
    prompt: 'Do the thing',
    status: 'error',
    result: '',
    error: 'boom',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    completedAt: null,
    dshMessageId: null,
    finishReason: null,
    durationMs: null,
    todos: [],
    activity: [],
    ...overrides,
  }
}

describe('failed node retry helper', () => {
  it('only offers retry for failed task and note nodes', () => {
    expect(canRetryFailedNode(node())).toBe(true)
    expect(canRetryFailedNode(node({ kind: 'note' }))).toBe(true)
    expect(canRetryFailedNode(node({ status: 'done', error: null }))).toBe(false)
    expect(canRetryFailedNode(node({ status: 'running', error: null }))).toBe(false)
    expect(canRetryFailedNode(node({ status: 'queued', error: null }))).toBe(false)
    expect(canRetryFailedNode(node({ status: 'cancelled' }))).toBe(false)
    expect(
      canRetryFailedNode(node({ status: 'cancelled', finishReason: 'interrupted' })),
    ).toBe(true)
    expect(canRetryFailedNode(node({ kind: 'thought' }))).toBe(false)
    expect(canRetryFailedNode(node({ kind: 'artifact' }))).toBe(false)
  })
})

describe('retrying failed nodes in the store', () => {
  it('re-queues the same node with a clean execution state', () => {
    const forest = store()
    const root = forest.createTask({ prompt: 'Original ask', mode: 'new' })
    forest.updateNode(root.node.id, {
      status: 'error',
      error: 'DSH crashed',
      finishReason: 'error',
      result: 'partial',
      summary: 'old summary',
      outcome: 'old outcome',
      startedAt: '2026-01-01T00:00:00.000Z',
      completedAt: '2026-01-01T00:01:00.000Z',
      durationMs: 60_000,
      dshMessageId: 'msg-1',
      todos: [{ content: 'old todo', status: 'completed' }],
      activity: [{ id: 'a1', kind: 'tool', name: 'read', detail: 'x', at: '2026-01-01T00:00:10.000Z' }],
      forked: true,
      execDshSessionId: 'dsh-fork',
      needsReevaluation: true,
      resultReadAt: null,
      inputRevision: 2,
    })

    const retried = forest.retryFailedNode(root.node.id)
    expect(retried.session.id).toBe(root.session.id)
    expect(retried.node).toMatchObject({
      id: root.node.id,
      sessionId: root.session.id,
      parentId: null,
      prompt: 'Original ask',
      status: 'queued',
      result: '',
      error: null,
      finishReason: null,
      dshMessageId: null,
      startedAt: null,
      completedAt: null,
      durationMs: null,
      todos: [],
      activity: [],
      needsReevaluation: false,
      inputRevision: 2,
    })
    expect(retried.node.summary).toBeUndefined()
    expect(retried.node.outcome).toBeUndefined()
    expect(retried.node.resultReadAt).toBeUndefined()
    expect(retried.node.forked).toBeUndefined()
    expect(retried.node.execDshSessionId).toBeUndefined()
    expect(forest.state.nodes).toHaveLength(1)
  })

  it('rejects nodes that have not failed', () => {
    const forest = store()
    const { node: task } = forest.createTask({ prompt: 'Working', mode: 'new' })
    expect(() => forest.retryFailedNode(task.id)).toThrow(/Only failed or interrupted nodes/)
    forest.updateNode(task.id, { status: 'done', result: 'ok' })
    expect(() => forest.retryFailedNode(task.id)).toThrow(/Only failed or interrupted nodes/)
    forest.updateNode(task.id, { status: 'running' })
    expect(() => forest.retryFailedNode(task.id)).toThrow(/Only failed or interrupted nodes/)
  })

  it('continues a run interrupted by a server stop while preserving progress and session', () => {
    const forest = store()
    const { node: task } = forest.createTask({ prompt: 'Interrupted', mode: 'new' })
    forest.updateNode(task.id, {
      status: 'cancelled',
      finishReason: 'interrupted',
      error: 'Interrupted when the local server stopped before this task finished.',
      result: 'Partial work',
      execDshSessionId: 'session-fork-1',
      forked: true,
      activity: [{ id: 'a1', kind: 'tool', name: 'bash', detail: 'npm test', at: '2026-01-01T00:00:10.000Z' }],
    })
    const retried = forest.retryFailedNode(task.id)
    expect(retried.node).toMatchObject({
      status: 'queued',
      resumeRequested: true,
      finishReason: null,
      error: null,
      result: 'Partial work',
      execDshSessionId: 'session-fork-1',
      forked: true,
    })
    expect(retried.node.activity).toHaveLength(1)
  })

  it('rejects result tables and missing nodes', () => {
    const forest = store()
    const root = forest.createTask({ prompt: 'Make a table', mode: 'new' })
    forest.updateNode(root.node.id, { status: 'done', result: 'ok' })
    const [table] = forest.addArtifacts(root.node.id, [
      { kind: 'table', title: 'Facts', columns: ['A'], rows: [['1']] },
    ])
    expect(() => forest.retryFailedNode(table.id)).toThrow(/cannot be retried/)
    expect(() => forest.retryFailedNode('missing')).toThrow(/Node not found/)
  })
})
