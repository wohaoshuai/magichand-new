import { describe, expect, it } from 'vitest'
import type { DrawBoard } from '../draw/boards'
import type { DrawNodeRun } from '../draw/node-runs'
import { aggregateChildRuns } from '../draw/run-aggregate'
import type { DrawNode } from '../draw/types'

function node(id: string, extra: Partial<DrawNode> = {}): DrawNode {
  return {
    id,
    order: 1,
    kicker: 'STEP',
    phase: 'p0',
    title: id,
    summary: '',
    col: 0,
    row: 0,
    ...extra,
  }
}

function board(graphs: Record<string, { nodes: DrawNode[] }>): Pick<DrawBoard, 'graphs'> {
  return {
    graphs: Object.fromEntries(
      Object.entries(graphs).map(([id, graph]) => [
        id,
        { title: id, nodes: graph.nodes, edges: [] },
      ]),
    ),
  }
}

function run(
  taskId: string,
  status: DrawNodeRun['status'],
  extra: Partial<DrawNodeRun> = {},
): DrawNodeRun {
  return {
    taskId,
    status,
    todosDone: 0,
    todosTotal: 0,
    startedAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
    completedAt: null,
    ...extra,
  }
}

/** overview → p0 → p0-detail, plus overview → p1. */
function nestedBoard() {
  return board({
    overview: {
      nodes: [
        node('p0', { graph: 'p0' }),
        node('p1', { graph: 'p1' }),
        node('leaf'),
      ],
    },
    p0: {
      nodes: [
        node('p0-leaf'),
        node('p0-mid', { graph: 'p0-detail' }),
      ],
    },
    'p0-detail': {
      nodes: [node('deep-leaf'), node('deep-leaf-2')],
    },
    p1: {
      nodes: [node('p1-leaf')],
    },
  })
}

describe('aggregateChildRuns', () => {
  it('folds nested child and grandchild runs into every ancestor card', () => {
    const runsByGraph: Record<string, Record<string, DrawNodeRun>> = {
      p0: {
        'p0-leaf': run('t-leaf', 'queued', {
          updatedAt: '2026-12-25T10:01:00.000Z',
        }),
        'p0-mid': run('t-mid', 'running', {
          updatedAt: '2026-12-25T10:02:00.000Z',
        }),
      },
      'p0-detail': {
        'deep-leaf': run('t-deep', 'running', {
          todosDone: 1,
          todosTotal: 2,
          updatedAt: '2026-12-25T10:05:00.000Z',
        }),
        'deep-leaf-2': run('t-deep-2', 'done', {
          completedAt: '2026-12-25T10:04:00.000Z',
          updatedAt: '2026-12-25T10:04:00.000Z',
        }),
      },
      p1: {
        'p1-leaf': run('t-p1', 'error', { updatedAt: '2026-12-25T10:03:00.000Z' }),
      },
    }

    const aggregates = aggregateChildRuns(nestedBoard(), runsByGraph)

    expect(aggregates.overview.p0).toEqual({
      total: 4,
      queued: 1,
      running: 2,
      done: 1,
      error: 0,
      cancelled: 0,
      active: 3,
      status: 'running',
      label: 'RUN 3/4',
      summary: '子任务：运行中 2 · 排队中 1 · 已完成 1',
      todosDone: 1,
      todosTotal: 2,
      updatedAt: '2026-12-25T10:05:00.000Z',
    })
    // Nearest visible parent level: p0-mid only folds its own child graph.
    expect(aggregates.p0['p0-mid']).toMatchObject({
      total: 2,
      running: 1,
      done: 1,
      active: 1,
      status: 'running',
      label: 'RUN 1/2',
      summary: '子任务：运行中 1 · 已完成 1',
    })
    expect(aggregates.overview.p1).toMatchObject({
      total: 1,
      error: 1,
      status: 'error',
      label: 'ERR 1',
      summary: '子任务：运行失败 1',
    })
    // Leaf cards and cards without runs get no aggregate entry.
    expect(aggregates.overview.leaf).toBeUndefined()
    expect(aggregates.p0['p0-leaf']).toBeUndefined()
    expect(aggregates['p0-detail']).toBeUndefined()
  })

  it('derives status precedence and compact labels', () => {
    const graph = board({
      overview: { nodes: [node('parent', { graph: 'child' })] },
      child: { nodes: [node('a'), node('b'), node('c')] },
    })

    const queued = aggregateChildRuns(graph, {
      child: { a: run('a', 'queued'), b: run('b', 'queued') },
    })
    expect(queued.overview.parent).toMatchObject({
      status: 'queued',
      label: 'WAIT 2',
      summary: '子任务：排队中 2',
    })

    const running = aggregateChildRuns(graph, {
      child: { a: run('a', 'running'), b: run('b', 'queued') },
    })
    expect(running.overview.parent).toMatchObject({
      status: 'running',
      label: 'RUN 2',
      summary: '子任务：运行中 1 · 排队中 1',
    })

    const error = aggregateChildRuns(graph, {
      child: { a: run('a', 'error'), b: run('b', 'done'), c: run('c', 'cancelled') },
    })
    expect(error.overview.parent).toMatchObject({
      status: 'error',
      label: 'ERR 1/3',
      summary: '子任务：已完成 1 · 运行失败 1 · 已停止 1',
    })

    const done = aggregateChildRuns(graph, {
      child: { a: run('a', 'done'), b: run('b', 'cancelled') },
    })
    expect(done.overview.parent).toMatchObject({
      status: 'done',
      label: 'DONE 1/2',
      summary: '子任务：已完成 1 · 已停止 1',
    })

    const cancelled = aggregateChildRuns(graph, {
      child: { a: run('a', 'cancelled') },
    })
    expect(cancelled.overview.parent).toMatchObject({
      status: 'cancelled',
      label: 'STOP 1',
    })
  })

  it('ignores deleted-card runs and survives graph reference cycles', () => {
    const cyclic = board({
      overview: { nodes: [node('root', { graph: 'cycle-a' })] },
      'cycle-a': { nodes: [node('a', { graph: 'cycle-b' })] },
      'cycle-b': { nodes: [node('b', { graph: 'cycle-a' }), node('c', { graph: 'cycle-a' })] },
    })
    const runsByGraph = {
      overview: { root: run('t-root', 'running') },
      'cycle-a': {
        a: run('t-a', 'done'),
        ghost: run('t-ghost', 'running'), // node no longer exists
      },
      'cycle-b': { b: run('t-b', 'running') },
    }
    const aggregates = aggregateChildRuns(cyclic, runsByGraph)
    // root folds cycle-a's own run and cycle-b's run; deleted `ghost` is ignored.
    expect(aggregates.overview.root).toMatchObject({
      total: 2,
      running: 1,
      done: 1,
      status: 'running',
      label: 'RUN 1/2',
    })
    // Cycle members still resolve without infinite recursion.
    expect(aggregates['cycle-a'].a).toBeDefined()
    expect(aggregates['cycle-b'].b).toBeDefined()
    expect(aggregates['cycle-b'].c).toBeDefined()
  })

  it('returns an empty map when no descendant runs exist', () => {
    expect(aggregateChildRuns(nestedBoard(), {})).toEqual({})
    const missingChild = board({
      overview: { nodes: [node('parent', { graph: 'missing' })] },
    })
    expect(aggregateChildRuns(missingChild, { missing: { x: run('x', 'running') } })).toEqual({})
  })
})
