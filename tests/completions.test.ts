import { describe, expect, it } from 'vitest'
import type { ForestState, RuntimeInfo, SessionRecord, TaskNode } from '../shared/types'
import {
  addSeenCompletionKeys,
  buildCompletionAlerts,
  completionAlertCandidates,
  completionCounts,
  completionKey,
  completionTitle,
  countUnseenCompletions,
  isCompletionNode,
  listCompletions,
  parseSeenCompletionKeys,
  serializeSeenCompletionKeys,
  unseenCompletionItems,
} from '../src/lib/completions'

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

const sessions: SessionRecord[] = [
  {
    id: 'tree_a',
    dshSessionId: 'dsh_a',
    title: 'Alpha tree',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'tree_b',
    dshSessionId: 'dsh_b',
    title: 'Beta tree',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'tree_archived',
    dshSessionId: 'dsh_c',
    title: 'Archived tree',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: '2026-01-02T00:00:00.000Z',
  },
]

function task(id: string, overrides: Partial<TaskNode> = {}): TaskNode {
  return {
    id,
    sessionId: 'tree_a',
    parentId: null,
    title: id,
    prompt: `${id} prompt`,
    status: 'done',
    result: `${id} result`,
    outcome: `${id} outcome`,
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:01:00.000Z',
    startedAt: null,
    completedAt: '2026-01-01T00:01:00.000Z',
    dshMessageId: null,
    finishReason: null,
    durationMs: null,
    todos: [],
    activity: [],
    ...overrides,
  }
}

function state(nodes: TaskNode[]): ForestState {
  return { sessions, nodes, runtime, revision: 1 }
}

describe('completion eligibility and listing', () => {
  it('lists terminal nodes from active trees, newest first', () => {
    const items = listCompletions(
      state([
        task('older', { completedAt: '2026-01-01T00:01:00.000Z' }),
        task('newer', {
          sessionId: 'tree_b',
          status: 'error',
          error: 'boom',
          outcome: undefined,
          completedAt: '2026-01-01T00:05:00.000Z',
        }),
        task('interrupted', {
          status: 'cancelled',
          finishReason: 'interrupted',
          result: '',
          outcome: undefined,
          error: 'Interrupted before completion.',
          completedAt: '2026-01-01T00:03:00.000Z',
        }),
      ]),
    )

    expect(items.map((item) => item.node.id)).toEqual(['newer', 'interrupted', 'older'])
    expect(items[0]).toMatchObject({
      sessionId: 'tree_b',
      sessionTitle: 'Beta tree',
      status: 'error',
      statusLabel: 'Failed',
      detail: 'boom',
    })
    expect(items[1]).toMatchObject({
      status: 'cancelled',
      statusLabel: 'Interrupted',
    })
    expect(items[2]).toMatchObject({
      statusLabel: 'Done',
      detail: 'older outcome',
    })
  })

  it('skips active work, free thoughts, archived trees, and missing sessions', () => {
    const nodes = [
      task('running', { status: 'running' }),
      task('queued', { status: 'queued' }),
      task('thought', { kind: 'thought' }),
      task('archived', { sessionId: 'tree_archived' }),
      task('orphan', { sessionId: 'tree_missing' }),
      task('done'),
    ]
    expect(isCompletionNode(nodes[0])).toBe(false)
    expect(isCompletionNode(nodes[2])).toBe(false)
    expect(listCompletions(state(nodes)).map((item) => item.node.id)).toEqual(['done'])
  })

  it('includes notes and result tables, using their display titles', () => {
    const artifact = task('table', {
      kind: 'artifact',
      title: 'raw title',
      artifact: {
        kind: 'table',
        title: '**Priority table**',
        columns: ['A'],
        rows: [['1']],
      },
    })
    expect(completionTitle(artifact)).toBe('Priority table')
    expect(completionTitle(task('untitled', { title: '', prompt: '' }))).toBe('Untitled node')
    const items = listCompletions(
      state([artifact, task('note', { kind: 'note', outcome: 'Noted' })]),
    )
    expect(items).toHaveLength(2)
    expect(items.map((item) => item.statusLabel)).toEqual(['Done', 'Done'])
  })

  it('derives a new key when a retried node finishes again', () => {
    const first = task('same')
    const retried = task('same', { completedAt: '2026-01-01T00:10:00.000Z' })
    expect(completionKey(first)).not.toBe(completionKey(retried))
    expect(completionKey(task('no-done', { completedAt: null }))).toContain('no-done::')
  })
})

describe('seen completion tracking helpers', () => {
  const items = listCompletions(
    state([
      task('a', { completedAt: '2026-01-01T00:01:00.000Z' }),
      task('b', { completedAt: '2026-01-01T00:02:00.000Z' }),
      task('c', { completedAt: '2026-01-01T00:03:00.000Z' }),
    ]),
  )

  it('separates unseen items from acknowledged keys', () => {
    const seen = new Set([items[0].key, 'task:other'])
    expect(unseenCompletionItems(items, seen).map((item) => item.node.id)).toEqual(['b', 'a'])
    expect(countUnseenCompletions(items, seen)).toBe(2)
    expect(unseenCompletionItems(items, items.map((item) => item.key))).toEqual([])
  })

  it('skips items already alerted when deciding what deserves a banner', () => {
    // Items are newest first: c, b, a.
    const byId = new Map(items.map((item) => [item.node.id, item]))
    const keyOf = (id: string) => byId.get(id)!.key
    expect(
      completionAlertCandidates(items, new Set(), new Set([keyOf('c')])).map(
        (item) => item.node.id,
      ),
    ).toEqual(['b', 'a'])
    expect(
      completionAlertCandidates(items, new Set([keyOf('b')]), new Set([keyOf('c')])).map(
        (item) => item.node.id,
      ),
    ).toEqual(['a'])
    expect(
      completionAlertCandidates(
        items,
        new Set([keyOf('a')]),
        new Set([keyOf('b'), keyOf('c')]),
      ),
    ).toEqual([])
  })

  it('parses stored keys defensively and returns null for corrupt data', () => {
    expect(parseSeenCompletionKeys(null)).toBeNull()
    expect(parseSeenCompletionKeys('not json')).toBeNull()
    expect(parseSeenCompletionKeys('{"a":1}')).toBeNull()
    expect(parseSeenCompletionKeys('["a","a",2,"", "b"]')).toEqual(['a', 'b'])
    expect(parseSeenCompletionKeys('[]')).toEqual([])
  })

  it('dedupes, preserves order, and caps stored keys', () => {
    expect(addSeenCompletionKeys(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c'])
    expect(addSeenCompletionKeys(['a', 'b', 'c'], ['d'], 2)).toEqual(['c', 'd'])
    expect(JSON.parse(serializeSeenCompletionKeys(['a', 'b', 'a']))).toEqual(['a', 'b'])
    expect(JSON.parse(serializeSeenCompletionKeys(['a', 'b', 'c'], 2))).toEqual(['b', 'c'])
  })
})

describe('completion alerts and counts', () => {
  it('groups alerts by tree and keeps the most recent trees', () => {
    const items = listCompletions(
      state([
        task('a1', { completedAt: '2026-01-01T00:01:00.000Z' }),
        task('a2', { completedAt: '2026-01-01T00:02:00.000Z' }),
        task('b1', {
          sessionId: 'tree_b',
          completedAt: '2026-01-01T00:05:00.000Z',
        }),
      ]),
    )
    const alerts = buildCompletionAlerts(items, 'batch-1')
    expect(alerts).toHaveLength(2)
    expect(alerts[0]).toMatchObject({
      id: 'batch-1:tree_b',
      sessionTitle: 'Beta tree',
      sessionId: 'tree_b',
    })
    expect(alerts[0].items.map((item) => item.node.id)).toEqual(['b1'])
    expect(alerts[1].sessionId).toBe('tree_a')
    expect(alerts[1].items.map((item) => item.node.id)).toEqual(['a2', 'a1'])

    const capped = buildCompletionAlerts(
      [
        ...items,
        ...listCompletions(
          state([
            task('c1', {
              sessionId: 'tree_archived',
              completedAt: '2026-01-01T00:09:00.000Z',
            }),
          ]),
        ),
      ],
      'batch-2',
      1,
    )
    expect(capped).toHaveLength(1)
    expect(capped[0].sessionTitle).toBe('Beta tree')
  })

  it('counts finished results by status', () => {
    const counts = completionCounts([
      ...listCompletions(
        state([
          task('done', { completedAt: '2026-01-01T00:01:00.000Z' }),
          task('failed', {
            status: 'error',
            completedAt: '2026-01-01T00:02:00.000Z',
          }),
          task('stopped', {
            status: 'cancelled',
            completedAt: '2026-01-01T00:03:00.000Z',
          }),
        ]),
      ),
    ])
    expect(counts).toEqual({ done: 1, error: 1, cancelled: 1 })
  })
})
