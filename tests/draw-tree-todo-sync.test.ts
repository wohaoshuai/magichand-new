import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DRAW_BOARDS_STORAGE_KEY,
  readDrawBoardsStore,
  type DrawBoard,
  type DrawBoardsStore,
} from '../draw/boards'
import { DRAW_NODE_RUN_PROMPT_PREFIX, buildNodeRunPrompt, nodeRunKey } from '../draw/node-runs'
import {
  classifyTreeTodoPriority,
  isTreeTodoBoard,
  isTreeTodoTask,
  syncTreeTasksToBoard,
} from '../draw/tree-todo-sync'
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
    prompt: 'Do the thing',
    status: 'queued',
    result: '',
    error: null,
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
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

/** Synthetic bound P0–P2 board (never imports bundled project boards). */
function todoBoard(): DrawBoard {
  const stamp = '2026-12-25T10:00:00.000Z'
  return {
    id: 'board_todo',
    version: '1.1',
    title: 'Todos',
    subtitle: 'P0–P2',
    startGraph: 'overview',
    createdAt: stamp,
    updatedAt: stamp,
    revision: 2,
    boundTreeId: 'tree-1',
    boundTreeName: 'UI Lab',
    phases: [
      { id: 'p0', label: 'P0 · NOW', title: '立即处理' },
      { id: 'p1', label: 'P1 · NEXT', title: '下个迭代' },
      { id: 'p2', label: 'P2 · LATER', title: '后续增强' },
    ],
    graphs: {
      overview: {
        title: 'Overview',
        nodes: [
          { id: 'p0', order: 1, kicker: 'P0', phase: 'p0', title: 'P0', summary: 'now', col: 0, row: 0, graph: 'p0' },
          { id: 'p1', order: 2, kicker: 'P1', phase: 'p1', title: 'P1', summary: 'next', col: 1, row: 0, graph: 'p1' },
          { id: 'p2', order: 3, kicker: 'P2', phase: 'p2', title: 'P2', summary: 'later', col: 2, row: 0, graph: 'p2' },
        ],
        edges: [],
      },
      p0: { title: 'P0 · 立即处理', nodes: [], edges: [] },
      p1: {
        title: 'P1 · 下个迭代',
        nodes: [
          {
            id: 'p1-existing',
            order: 1,
            kicker: 'P1 · EXISTING',
            phase: 'p1',
            title: 'Existing',
            summary: 'Already here',
            col: 0,
            row: 0,
          },
        ],
        edges: [],
      },
      p2: { title: 'P2 · 后续增强', nodes: [], edges: [] },
    },
    runs: {
      'p1:p1-existing': {
        taskId: 'task-run',
        status: 'done',
        todosDone: 0,
        todosTotal: 0,
        startedAt: stamp,
        updatedAt: stamp,
        completedAt: stamp,
      },
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('tree todo classification', () => {
  it('honours explicit priority markers before keywords', () => {
    expect(classifyTreeTodoPriority('P0 · 修复白屏')).toBe('p0')
    expect(classifyTreeTodoPriority('[P2] 整理文档，崩溃问题以后再看')).toBe('p2')
    expect(classifyTreeTodoPriority('优化体验\n优先级：P1')).toBe('p1')
    expect(classifyTreeTodoPriority('优先级 P0：数据丢失')).toBe('p0')
  })

  it('falls back to keywords and then P1', () => {
    expect(classifyTreeTodoPriority('线上数据丢失，需要紧急修复')).toBe('p0')
    expect(classifyTreeTodoPriority('这个功能以后有空再做')).toBe('p2')
    expect(classifyTreeTodoPriority('新增导出按钮')).toBe('p1')
    // A range mention is not an explicit priority marker.
    expect(classifyTreeTodoPriority('提出一些p0-p2的todo建议，放draw里面')).toBe('p1')
  })

  it('only files task nodes from the bound tree', () => {
    expect(isTreeTodoTask(taskNode(), 'tree-1')).toBe(true)
    expect(isTreeTodoTask(taskNode({ sessionId: 'tree-2' }), 'tree-1')).toBe(false)
    expect(isTreeTodoTask(taskNode({ kind: 'thought' }), 'tree-1')).toBe(false)
    expect(isTreeTodoTask(taskNode({ kind: 'note' }), 'tree-1')).toBe(false)
    expect(
      isTreeTodoTask(
        taskNode({ prompt: 'P0', artifact: { kind: 'link', title: 'x', url: 'https://example.com' } }),
        'tree-1',
      ),
    ).toBe(false)
    expect(isTreeTodoTask(taskNode({ prompt: '  ' }), 'tree-1')).toBe(false)
    expect(
      isTreeTodoTask(
        taskNode({ prompt: `${DRAW_NODE_RUN_PROMPT_PREFIX}请直接执行该节点描述的工作` }),
        'tree-1',
      ),
    ).toBe(false)
  })

  it('recognises P0–P2 boards and the draw RUN prompt prefix', () => {
    expect(isTreeTodoBoard(todoBoard())).toBe(true)
    expect(isTreeTodoBoard({ ...todoBoard(), phases: [{ id: 'flow', label: 'FLOW', title: 'Flow' }], graphs: { flow: { title: 'Flow', nodes: [], edges: [] } }, startGraph: 'flow' })).toBe(false)

    const prompt = buildNodeRunPrompt(todoBoard(), 'p1', todoBoard().graphs.p1.nodes[0])
    expect(prompt.startsWith(DRAW_NODE_RUN_PROMPT_PREFIX)).toBe(true)
  })
})

describe('syncTreeTasksToBoard', () => {
  it('files new tree tasks into the matching P0/P1/P2 graph', () => {
    const board = todoBoard()
    const tasks = [
      taskNode({
        id: 'task-p0',
        title: 'P0 · 修复白屏',
        prompt: 'P0 · 修复白屏\n排查并修复',
        status: 'queued',
      }),
      taskNode({
        id: 'task-default',
        title: '增加导出',
        prompt: '增加导出功能',
        createdAt: '2026-12-25T10:02:00.000Z',
      }),
      taskNode({
        id: 'task-p2',
        title: '整理文档',
        prompt: '整理文档\n以后有空再做',
        status: 'done',
        outcome: '已整理',
        createdAt: '2026-12-25T10:03:00.000Z',
        completedAt: '2026-12-25T10:05:00.000Z',
      }),
      // Draw node RUN task: already represented by a card.
      taskNode({
        id: 'task-run',
        prompt: `${DRAW_NODE_RUN_PROMPT_PREFIX}请直接执行该节点描述的工作`,
      }),
      taskNode({ id: 'task-note', kind: 'thought', prompt: '想法' }),
      taskNode({ id: 'task-other', sessionId: 'tree-2', prompt: 'P0 别的树' }),
    ]

    const result = syncTreeTasksToBoard(board, tasks, { now: '2026-12-25T10:10:00.000Z' })
    expect(result.changed).toBe(true)
    expect(result.added.map((item) => [item.taskId, item.graphId, item.priority])).toEqual([
      ['task-p0', 'p0', 'p0'],
      ['task-default', 'p1', 'p1'],
      ['task-p2', 'p2', 'p2'],
    ])

    const next = result.board
    expect(next.revision).toBe(3)
    expect(next.updatedAt).toBe('2026-12-25T10:10:00.000Z')
    expect(next.boundTreeId).toBe('tree-1')
    expect(next.boundTreeName).toBe('UI Lab')
    // Existing run metadata survives.
    expect(next.runs?.['p1:p1-existing']?.taskId).toBe('task-run')

    const p0Node = next.graphs.p0.nodes.find((node) => node.id === 'todo-p0')
    expect(p0Node).toMatchObject({
      id: 'todo-p0',
      order: 1,
      kicker: 'P0 · TODO',
      phase: 'p0',
      title: 'P0 · 修复白屏',
      summary: 'P0 · 修复白屏 排查并修复',
      points: ['P0 · 修复白屏', '排查并修复'],
    })
    expect(Number.isInteger(p0Node?.col)).toBe(true)
    expect(Number.isInteger(p0Node?.row)).toBe(true)

    const p1Node = next.graphs.p1.nodes.find((node) => node.id === 'todo-default')
    expect(p1Node).toMatchObject({
      order: 2,
      kicker: 'P1 · TODO',
      phase: 'p1',
      title: '增加导出',
      summary: '增加导出功能',
    })
    expect(p1Node?.col).toBe(1)
    expect(p1Node?.row).toBe(0)
    expect(p1Node?.points).toBeUndefined()

    const p2Node = next.graphs.p2.nodes.find((node) => node.id === 'todo-p2')
    expect(p2Node).toMatchObject({ kicker: 'P2 · TODO', phase: 'p2', title: '整理文档' })
    // Outcome wins as the card summary once the task has finished.
    expect(p2Node?.summary).toBe('已整理')

    // Every auto-filed card gets a live run record keyed by graph:node.
    const run = next.runs?.[nodeRunKey('p2', 'todo-p2')]
    expect(run?.taskId).toBe('task-p2')
    expect(run?.status).toBe('done')

    expect(next.autoTodos).toEqual({
      'task-p0': { graphId: 'p0', nodeId: 'todo-p0' },
      'task-default': { graphId: 'p1', nodeId: 'todo-default' },
      'task-p2': { graphId: 'p2', nodeId: 'todo-p2' },
    })
  })

  it('is idempotent and never resurrects cards the user removed', () => {
    const tasks = [taskNode({ id: 'task-a', title: '增加搜索', prompt: '增加搜索' })]
    const first = syncTreeTasksToBoard(todoBoard(), tasks)
    expect(first.changed).toBe(true)

    const second = syncTreeTasksToBoard(first.board, tasks)
    expect(second.changed).toBe(false)
    expect(second.board).toBe(first.board)
    expect(second.added).toEqual([])

    // Simulate the user deleting the generated card: the ledger stays, so the
    // next sync does not re-create it.
    const withoutCard: DrawBoard = {
      ...first.board,
      graphs: {
        ...first.board.graphs,
        p1: {
          ...first.board.graphs.p1,
          nodes: first.board.graphs.p1.nodes.filter((node) => node.id !== 'todo-a'),
        },
      },
    }
    const third = syncTreeTasksToBoard(withoutCard, tasks)
    expect(third.changed).toBe(false)
    expect(third.board).toBe(withoutCard)
  })

  it('skips boards without P0/P1/P2, archived bindings and missing task text', () => {
    const board = todoBoard()
    const nonTodo = {
      ...board,
      phases: [{ id: 'flow', label: '01 · FLOW', title: 'Flow' }],
      graphs: { flow: { title: 'Flow', nodes: [], edges: [] } },
      startGraph: 'flow',
    }
    expect(syncTreeTasksToBoard(nonTodo, [taskNode()]).changed).toBe(false)
    expect(syncTreeTasksToBoard({ ...board, boundTreeId: undefined }, [taskNode()]).changed).toBe(false)
    expect(syncTreeTasksToBoard(board, []).changed).toBe(false)
  })

  it('keeps the autoTodos ledger across localStorage reloads', () => {
    const board = todoBoard()
    const synced = syncTreeTasksToBoard(board, [
      taskNode({ id: 'task-p0', title: 'P0 · 崩溃', prompt: 'P0 · 崩溃' }),
    ]).board
    const store: DrawBoardsStore = {
      version: 1,
      boards: [synced],
      activeBoardId: synced.id,
    }
    const { localStorage } = storageFor(JSON.stringify(store))
    vi.stubGlobal('window', { localStorage })

    const reloaded = readDrawBoardsStore().boards.find((item) => item.id === synced.id)
    expect(reloaded?.autoTodos).toEqual({
      'task-p0': { graphId: 'p0', nodeId: 'todo-p0' },
    })
    expect(reloaded?.graphs.p0.nodes.some((node) => node.id === 'todo-p0')).toBe(true)
    // Re-syncing after reload is still a no-op.
    const again = syncTreeTasksToBoard(reloaded!, [
      taskNode({ id: 'task-p0', title: 'P0 · 崩溃', prompt: 'P0 · 崩溃' }),
    ])
    expect(again.changed).toBe(false)
  })
})
