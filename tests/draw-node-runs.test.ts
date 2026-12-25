import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DRAW_BOARDS_STORAGE_KEY,
  bindDrawBoardTree,
  createEmptyDrawBoard,
  persistDrawBoardsStore,
  readDrawBoardsStore,
  setBoardNodeRun,
  unbindDrawBoardTree,
  type DrawBoard,
} from '../draw/boards'
import {
  buildNodeRunPrompt,
  createDrawNodeRunTask,
  drawNodeRunFromTask,
  drawRunProgressPercent,
  fetchDrawTrees,
  nodeRunKey,
  splitNodeRunKey,
  type DrawNodeRun,
} from '../draw/node-runs'
import { UIKIT_SUMMARY_BOARD_ID, UILAB_TODO_BOARD_ID } from '../draw/data/ui-kit-summary'
import { DRAW_ARCHITECTURE_BOARD_ID } from '../draw/data/draw-architecture'
import type { TaskNode } from '../shared/types'

function storageFor(initial?: string) {
  const store = new Map<string, string>()
  if (initial !== undefined) store.set(DRAW_BOARDS_STORAGE_KEY, initial)
  return {
    store,
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
    },
  }
}

function taskNode(overrides: Partial<TaskNode> = {}): TaskNode {
  return {
    id: 'task-1',
    sessionId: 'tree-1',
    parentId: null,
    title: 'Task',
    prompt: 'Prompt',
    status: 'running',
    result: '',
    error: null,
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:02.000Z',
    startedAt: '2026-12-25T10:00:01.000Z',
    completedAt: null,
    dshMessageId: null,
    finishReason: null,
    durationMs: null,
    todos: [],
    activity: [],
    ...overrides,
  }
}

function activeBoard(): DrawBoard {
  const empty = createEmptyDrawBoard([])
  return {
    ...empty,
    id: 'graph_a',
    title: 'Chart A',
    graphs: {
      flow: {
        title: 'Flow',
        nodes: [
          {
            id: 'n1',
            order: 1,
            kicker: 'STEP',
            phase: 'flow',
            title: 'Research market',
            summary: 'Collect competitors and sources',
            col: 0,
            row: 0,
            points: ['List top 5 competitors', 'Cite sources'],
            outputs: ['market-brief.md'],
          },
          {
            id: 'n2',
            order: 2,
            kicker: 'STEP',
            phase: 'flow',
            title: 'Review',
            summary: 'Check draft',
            col: 1,
            row: 0,
            graph: 'detail',
          },
        ],
        edges: [{ from: 'n1', to: 'n2' }],
      },
      detail: {
        title: 'Review detail',
        nodes: [
          {
            id: 'r1',
            order: 1,
            kicker: 'STEP',
            phase: 'flow',
            title: 'Fact check',
            summary: '',
            col: 0,
            row: 0,
          },
        ],
        edges: [],
      },
    },
    startGraph: 'flow',
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('draw node run prompt', () => {
  it('includes the node context, lists and child graph summary', () => {
    const board = activeBoard()
    const node = board.graphs.flow.nodes[0]
    const prompt = buildNodeRunPrompt(board, 'flow', node)
    expect(prompt).toContain('Chart A')
    expect(prompt).toContain('Flow')
    expect(prompt).toContain('Research market')
    expect(prompt).toContain('Collect competitors and sources')
    expect(prompt).toContain('List top 5 competitors')
    expect(prompt).toContain('market-brief.md')
    expect(prompt).toContain('不要')
    expect(prompt).not.toContain('magic-graph {')

    const workflowPrompt = buildNodeRunPrompt(board, 'flow', board.graphs.flow.nodes[1])
    expect(workflowPrompt).toContain('Review detail')
    expect(workflowPrompt).toContain('Fact check')
  })

  it('keys runs per graph and node', () => {
    const key = nodeRunKey('flow', 'n1')
    expect(key).toBe('flow:n1')
    expect(splitNodeRunKey(key)).toEqual({ graphId: 'flow', nodeId: 'n1' })
    expect(splitNodeRunKey('bad')).toBeNull()
  })
})

describe('draw run task mapping', () => {
  it('maps running progress, todos and latest activity', () => {
    const source = taskNode({
      status: 'running',
      todos: [
        { content: 'One', status: 'completed' },
        { content: 'Two', status: 'in_progress' },
        { content: 'Three', status: 'pending' },
      ],
      activity: [
        { id: 'a1', kind: 'tool', name: 'read', detail: 'collecting data', at: '2026-12-25T10:00:02.000Z' },
      ],
    })
    const run = drawNodeRunFromTask(source)
    expect(run.status).toBe('running')
    expect(run.taskId).toBe('task-1')
    expect(run.todosDone).toBe(1)
    expect(run.todosTotal).toBe(3)
    expect(run.detail).toBe('collecting data')
    expect(drawRunProgressPercent(run)).toBe(33)
  })

  it('maps completion, errors and stoppings', () => {
    const done = drawNodeRunFromTask(
      taskNode({
        status: 'done',
        todos: [
          { content: 'One', status: 'completed' },
          { content: 'Two', status: 'completed' },
        ],
        outcome: 'Brief ready',
        completedAt: '2026-12-25T10:05:00.000Z',
      }),
    )
    expect(done.status).toBe('done')
    expect(done.outcome).toBe('Brief ready')
    expect(done.completedAt).toBe('2026-12-25T10:05:00.000Z')
    expect(drawRunProgressPercent(done)).toBe(100)

    const failed = drawNodeRunFromTask(
      taskNode({ status: 'error', error: 'Runtime offline' }),
    )
    expect(failed.status).toBe('error')
    expect(failed.error).toBe('Runtime offline')
    expect(failed.detail).toBe('Runtime offline')

    const stopped = drawNodeRunFromTask(taskNode({ status: 'cancelled' }))
    expect(stopped.status).toBe('cancelled')
    expect(drawRunProgressPercent(stopped)).toBeNull()
  })

  it('maps queued tasks without a checklist to indeterminate progress', () => {
    const queued = drawNodeRunFromTask(taskNode({ status: 'queued' }))
    expect(queued.status).toBe('queued')
    expect(drawRunProgressPercent(queued)).toBeNull()
  })
})

describe('draw tree binding and run persistence', () => {
  it('binds, updates runs and unbinds without touching graph content', () => {
    const board = activeBoard()
    const bound = bindDrawBoardTree(board, { id: 'tree-1', name: 'Launch Tree' })
    expect(bound.boundTreeId).toBe('tree-1')
    expect(bound.boundTreeName).toBe('Launch Tree')
    expect(bound.graphs).toBe(board.graphs)

    const run: DrawNodeRun = {
      taskId: 'task-9',
      status: 'running',
      detail: 'working',
      todosDone: 0,
      todosTotal: 2,
      startedAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:00:01.000Z',
    }
    const withRun = setBoardNodeRun(bound, nodeRunKey('flow', 'n1'), run)
    expect(withRun.runs?.['flow:n1']).toEqual(run)
    const unbound = unbindDrawBoardTree(withRun)
    expect(unbound.boundTreeId).toBeUndefined()
    expect(unbound.boundTreeName).toBeUndefined()
    expect(unbound.runs?.['flow:n1']).toEqual(run)
    expect(unbound.graphs).toBe(board.graphs)
  })

  it('round-trips binding and runs through localStorage', () => {
    const user = bindDrawBoardTree(activeBoard(), { id: 'tree-1', name: 'Launch Tree' })
    const withRun = setBoardNodeRun(user, nodeRunKey('flow', 'n1'), {
      taskId: 'task-9',
      status: 'done',
      detail: 'Brief ready',
      todosDone: 2,
      todosTotal: 2,
      startedAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:05:00.000Z',
      completedAt: '2026-12-25T10:05:00.000Z',
      outcome: 'Brief ready',
    })
    const builtIns = [
      { ...createEmptyDrawBoard([]), id: UIKIT_SUMMARY_BOARD_ID },
      { ...createEmptyDrawBoard([]), id: UILAB_TODO_BOARD_ID },
      { ...createEmptyDrawBoard([]), id: DRAW_ARCHITECTURE_BOARD_ID },
    ]
    const { localStorage } = storageFor()
    vi.stubGlobal('window', { localStorage })
    persistDrawBoardsStore({
      version: 1,
      boards: [withRun, ...builtIns],
      activeBoardId: 'graph_a',
    })
    const restored = readDrawBoardsStore()
    const board = restored.boards.find((item) => item.id === 'graph_a')
    expect(board?.boundTreeId).toBe('tree-1')
    expect(board?.boundTreeName).toBe('Launch Tree')
    expect(board?.runs?.['flow:n1']).toMatchObject({
      taskId: 'task-9',
      status: 'done',
      todosDone: 2,
      todosTotal: 2,
      outcome: 'Brief ready',
    })
    expect(board?.graphs.flow.nodes[0].title).toBe('Research market')
  })

  it('drops invalid persisted run entries', () => {
    const user = activeBoard()
    const builtIns = [
      { ...createEmptyDrawBoard([]), id: UIKIT_SUMMARY_BOARD_ID },
      { ...createEmptyDrawBoard([]), id: UILAB_TODO_BOARD_ID },
      { ...createEmptyDrawBoard([]), id: DRAW_ARCHITECTURE_BOARD_ID },
    ]
    const serialized = JSON.stringify({
      version: 1,
      boards: [
        {
          ...user,
          boundTreeId: 'tree-1',
          boundTreeName: 'Launch Tree',
          runs: {
            'flow:n1': { taskId: 'task-1', status: 'running', todosDone: 1, todosTotal: 2, startedAt: 'x', updatedAt: 'y' },
            bad: { taskId: 'task-2', status: 'running' },
            'flow:n2': { taskId: '', status: 'running' },
            'flow:n3': { taskId: 'task-3', status: 'unknown' },
          },
        },
        ...builtIns,
      ],
      activeBoardId: 'graph_a',
    })
    const { localStorage } = storageFor(serialized)
    vi.stubGlobal('window', { localStorage })
    const board = readDrawBoardsStore().boards.find((item) => item.id === 'graph_a')
    expect(Object.keys(board?.runs ?? {})).toEqual(['flow:n1'])
  })

  it('loads active trees with node counts and creates run tasks in the bound tree', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/api/state') {
        return new Response(
          JSON.stringify({
            sessions: [
              { id: 'tree-a', title: 'Tree A', createdAt: 't', updatedAt: '2026-12-25T10:00:00.000Z', dshSessionId: 'd1' },
              { id: 'tree-archived', title: 'Archived', createdAt: 't', updatedAt: '2026-12-25T11:00:00.000Z', dshSessionId: 'd2', archivedAt: '2026-12-25T12:00:00.000Z' },
              { id: 'tree-b', title: 'Tree B', createdAt: 't', updatedAt: '2026-12-25T09:00:00.000Z', dshSessionId: 'd3' },
            ],
            nodes: [
              taskNode({ id: 'x1', sessionId: 'tree-a', status: 'running' }),
              taskNode({ id: 'x2', sessionId: 'tree-a', status: 'done' }),
              taskNode({ id: 'x3', sessionId: 'tree-b', status: 'queued' }),
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/tasks')) {
        return new Response(
          JSON.stringify({ session: { id: 'tree-a' }, node: taskNode({ id: 'new-task', sessionId: 'tree-a' }), revision: 1 }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const trees = await fetchDrawTrees()
    expect(trees.map((tree) => tree.id)).toEqual(['tree-a', 'tree-b'])
    expect(trees[0]).toMatchObject({ id: 'tree-a', title: 'Tree A', nodeCount: 2, activeCount: 1 })
    expect(trees[1]).toMatchObject({ id: 'tree-b', nodeCount: 1, activeCount: 1 })

    const task = await createDrawNodeRunTask('tree-a', 'Do the node work')
    expect(task.id).toBe('new-task')
    const taskCall = fetchMock.mock.calls.find(([url]) => String(url).startsWith('/api/tasks'))
    expect(taskCall?.[0]).toBe('/api/tasks?light=1')
    expect(JSON.parse(String(taskCall?.[1]?.body))).toMatchObject({
      prompt: 'Do the node work',
      mode: 'inherit',
      sessionId: 'tree-a',
    })
  })
})
