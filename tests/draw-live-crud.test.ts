import { describe, expect, it } from 'vitest'
import {
  diffDrawDocuments,
  drawEdgeKeys,
  isPositionOnlyReorg,
  liveFeedRowsFromDiff,
} from '../draw/live-crud'
import type { DrawDocument, DrawEdge, DrawNode } from '../draw/types'

function node(id: string, title: string, extra: Partial<DrawNode> = {}): DrawNode {
  return {
    id,
    order: 1,
    kicker: 'P0',
    phase: 'todo',
    title,
    summary: `${title} summary`,
    col: 0,
    row: 0,
    ...extra,
  }
}

function edge(from: string, to: string, extra: Partial<DrawEdge> = {}): DrawEdge {
  return { from, to, ...extra }
}

function doc(nodes: DrawNode[], edges: DrawEdge[] = []): DrawDocument {
  return {
    version: '1',
    title: 'Synthetic Live Board',
    subtitle: 'test',
    startGraph: 'flow',
    phases: [{ id: 'todo', label: 'TODO', title: 'Todo' }],
    graphs: {
      flow: { title: 'Flow', nodes, edges },
    },
  }
}

describe('draw live CRUD diff', () => {
  it('emits create events for new nodes and edges', () => {
    const before = doc([node('a', 'A')])
    const after = doc([node('a', 'A'), node('b', 'B', { col: 1 })], [edge('a', 'b')])
    const diff = diffDrawDocuments(before, after, { boardId: 'board-1', source: 'tree' })
    expect(diff.boardId).toBe('board-1')
    expect(diff.source).toBe('tree')
    expect(diff.nodeChanges).toHaveLength(1)
    expect(diff.nodeChanges[0]).toMatchObject({
      kind: 'create',
      graphId: 'flow',
      nodeId: 'b',
      title: 'B',
      key: 'node:flow:b',
    })
    expect(diff.nodeChanges[0].node.title).toBe('B')
    expect(diff.edgeChanges).toHaveLength(1)
    expect(diff.edgeChanges[0]).toMatchObject({
      kind: 'create',
      graphId: 'flow',
      edgeKey: 'a->b#0',
      title: 'A → B',
    })
    expect(diff.counts).toEqual({ create: 2, update: 0, delete: 0 })
    expect(diff.total).toBe(2)
    expect(liveFeedRowsFromDiff(diff).map((row) => [row.kind, row.entity, row.title])).toEqual([
      ['create', 'node', 'B'],
      ['create', 'edge', 'A → B'],
    ])
  })

  it('emits update events with changed fields for nodes, edges, graphs and document metadata', () => {
    const before = doc([node('a', 'A'), node('b', 'B', { col: 1 })], [edge('a', 'b')])
    const after = doc(
      [node('a', 'A2', { summary: 'new summary', points: ['p1'] }), node('b', 'B', { col: 1 })],
      [edge('a', 'b', { kind: 'optional' })],
    )
    after.subtitle = 'new subtitle'
    after.graphs.flow.title = 'Flow v2'
    const diff = diffDrawDocuments(before, after)
    expect(diff.nodeChanges).toHaveLength(1)
    expect(diff.nodeChanges[0].kind).toBe('update')
    expect(diff.nodeChanges[0].changedFields).toEqual(['title', 'summary', 'points'])
    expect(diff.nodeChanges[0].previous?.title).toBe('A')
    expect(diff.edgeChanges).toHaveLength(1)
    expect(diff.edgeChanges[0].kind).toBe('update')
    expect(diff.edgeChanges[0].previousEdge?.kind).toBeUndefined()
    expect(diff.graphChanges).toEqual([
      {
        kind: 'update',
        graphId: 'flow',
        key: 'graph:flow',
        title: 'Flow v2',
        changedFields: ['title'],
      },
    ])
    expect(diff.documentFields).toEqual(['subtitle'])
    expect(diff.counts).toEqual({ create: 0, update: 3, delete: 0 })
    const rows = liveFeedRowsFromDiff(diff)
    expect(rows.some((row) => row.entity === 'document' && row.title === '图表信息')).toBe(true)
  })

  it('emits delete events with previous snapshots for ghost transitions', () => {
    const before = doc([node('a', 'A'), node('b', 'B', { col: 1 })], [edge('a', 'b')])
    const after = doc([node('a', 'A')])
    const diff = diffDrawDocuments(before, after)
    expect(diff.nodeChanges).toHaveLength(1)
    expect(diff.nodeChanges[0]).toMatchObject({
      kind: 'delete',
      nodeId: 'b',
      title: 'B',
      previous: { id: 'b', title: 'B' },
    })
    expect(diff.nodeChanges[0].node.title).toBe('B')
    expect(diff.nodeChanges[0].previousGraph?.nodes.map((item) => item.id)).toEqual(['a', 'b'])
    expect(diff.edgeChanges).toHaveLength(1)
    expect(diff.edgeChanges[0]).toMatchObject({
      kind: 'delete',
      edgeKey: 'a->b#0',
      title: 'A → B',
      from: 'a',
      to: 'b',
    })
    expect(diff.edgeChanges[0].previousGraph?.nodes).toHaveLength(2)
    expect(diff.counts).toEqual({ create: 0, update: 0, delete: 2 })
  })

  it('emits graph-level create/delete in addition to contained node events', () => {
    const before = doc([node('a', 'A')])
    const after = doc([node('a', 'A')])
    after.graphs.child = {
      title: 'Child',
      nodes: [node('c', 'C')],
      edges: [],
    }
    const created = diffDrawDocuments(before, after)
    expect(created.graphChanges).toEqual([
      { kind: 'create', graphId: 'child', key: 'graph:child', title: 'Child' },
    ])
    expect(created.nodeChanges.map((change) => `${change.kind}:${change.nodeId}`)).toEqual([
      'create:c',
    ])

    const removed = diffDrawDocuments(after, before)
    expect(removed.graphChanges).toEqual([
      { kind: 'delete', graphId: 'child', key: 'graph:child', title: 'Child' },
    ])
    expect(removed.nodeChanges.map((change) => `${change.kind}:${change.nodeId}`)).toEqual([
      'delete:c',
    ])
  })

  it('returns no events for identical documents or metadata-only changes', () => {
    const before = doc([node('a', 'A')])
    const after = doc([node('a', 'A')])
    expect(diffDrawDocuments(before, after).total).toBe(0)
    expect(diffDrawDocuments(before, before).total).toBe(0)
    const boardWithRuns = { ...before, revision: 9, runs: { 'flow:a': { taskId: 't1' } } }
    expect(diffDrawDocuments(before, boardWithRuns as DrawDocument).total).toBe(0)
  })

  it('marks position-only updates as reorg moves with a compact feed row', () => {
    const before = doc([node('a', 'A', { col: 0, row: 0 }), node('b', 'B', { col: 4, row: 2 })])
    const after = doc([node('a', 'A', { col: 0, row: 0 }), node('b', 'B', { col: 1, row: 0 })])
    const diff = diffDrawDocuments(before, after)
    expect(diff.nodeChanges).toHaveLength(1)
    expect(diff.nodeChanges[0].positionOnly).toBe(true)
    expect(diff.nodeChanges[0].changedFields).toEqual(['col', 'row'])
    expect(diff.nodeChanges[0].previousGraph?.nodes).toHaveLength(2)
    expect(isPositionOnlyReorg(diff)).toBe(true)
    expect(liveFeedRowsFromDiff(diff)).toEqual([
      {
        key: 'layout:reorg',
        kind: 'update',
        entity: 'layout',
        title: '整理布局',
        detail: '1 张卡片',
      },
    ])

    // Mixed edits (title + position) keep individual rows and the full update flash.
    const mixed = diffDrawDocuments(before, doc([node('a', 'A2', { col: 0, row: 0 }), node('b', 'B', { col: 1, row: 0 })]))
    expect(isPositionOnlyReorg(mixed)).toBe(false)
    expect(mixed.nodeChanges.some((change) => change.positionOnly)).toBe(true)
    expect(mixed.nodeChanges.some((change) => !change.positionOnly)).toBe(true)
    expect(liveFeedRowsFromDiff(mixed).some((row) => row.entity === 'layout')).toBe(false)
  })

  it('keeps duplicate edges distinct with stable occurrence keys', () => {
    const edges = [edge('a', 'b'), edge('a', 'b', { label: 'again' }), edge('b', 'c')]
    expect(drawEdgeKeys(edges)).toEqual(['a->b#0', 'a->b#1', 'b->c#0'])
  })
})
