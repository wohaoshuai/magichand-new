import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DRAW_BOARDS_STORAGE_KEY,
  applyGraphAgentDocument,
  buildGraphAgentPrompt,
  createEmptyDrawBoard,
  graphSessionTitle,
  isSketchBoard,
  nextGraphTitle,
  normalizeGraphDocument,
  parseGraphAgentReply,
  persistDrawBoardsStore,
  readDrawBoardsStore,
} from '../draw/boards'
import { defaultDrawDocument } from '../draw/data/default-document'
import {
  UILAB_TODO_BOARD_ID,
  UIKIT_SUMMARY_BOARD_ID,
  uiKitSummaryDocument,
  uiLabTodoDocument,
} from '../draw/data/ui-kit-summary'
import {
  DRAW_ARCHITECTURE_BOARD_ID,
  drawArchitectureDocument,
} from '../draw/data/draw-architecture'
import type { DrawBoard } from '../draw/boards'

const minimalDoc = {
  version: '1.1',
  title: 'Test Graph',
  subtitle: 'Sub',
  startGraph: 'main',
  phases: [{ id: 'flow', label: '01 · FLOW', title: 'Flow' }],
  graphs: {
    main: {
      title: 'Main',
      nodes: [
        { id: 'a', order: 1, kicker: 'STEP', phase: 'flow', title: 'A', summary: '', col: 0, row: 0 },
      ],
      edges: [],
    },
  },
}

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

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('draw board model', () => {
  it('creates empty boards without any bundled user graph content', () => {
    expect(Object.values(defaultDrawDocument.graphs).every((g) => g.nodes.length === 0)).toBe(true)
    expect(Object.values(uiKitSummaryDocument.graphs).some((g) => g.nodes.length > 0)).toBe(true)
    expect(normalizeGraphDocument(uiKitSummaryDocument, defaultDrawDocument)).not.toBeNull()
    expect(Object.values(uiLabTodoDocument.graphs).some((g) => g.nodes.length > 0)).toBe(true)
    expect(normalizeGraphDocument(uiLabTodoDocument, defaultDrawDocument)).not.toBeNull()
    expect(Object.values(drawArchitectureDocument.graphs).some((g) => g.nodes.length > 0)).toBe(true)
    expect(normalizeGraphDocument(drawArchitectureDocument, defaultDrawDocument)).not.toBeNull()
    const empty = createEmptyDrawBoard([])
    expect(empty.title).toBe('新图表')
    expect(empty.graphs[empty.startGraph].nodes).toEqual([])
    expect(empty.revision).toBe(1)
    expect(nextGraphTitle([empty])).toBe('新图表 2')
    expect(isSketchBoard(empty)).toBe(true)
  })

  it('normalizes a valid graph document from an agent reply', () => {
    const doc = normalizeGraphDocument(
      {
        ...minimalDoc,
        graphs: {
          main: {
            title: 'Main graph',
            nodes: [
              ...minimalDoc.graphs.main.nodes,
              { id: 'b', title: 'B', phase: 'flow', order: 2, col: 1, row: 0 },
              { id: 'c', title: 'C', phase: 'new-phase' },
              { id: 'c', title: 'Duplicate C', phase: 'flow' },
            ],
            edges: [
              { from: 'a', to: 'b' },
              { from: 'b', to: 'a', kind: 'feedback' },
              { from: 'b', to: 'missing' },
              { from: 'a', to: 'a' },
            ],
          },
          empty: { title: 'Empty', nodes: [], edges: [] },
        },
      },
      defaultDrawDocument,
    )
    expect(doc).not.toBeNull()
    expect(doc?.title).toBe('Test Graph')
    expect(doc?.startGraph).toBe('main')
    const main = doc?.graphs.main
    expect(main?.nodes.map((node) => node.id)).toEqual(['a', 'b', 'c', 'c-2'])
    expect(main?.nodes.find((node) => node.id === 'c')?.phase).toBe('new-phase')
    expect(doc?.phases.some((phase) => phase.id === 'new-phase')).toBe(true)
    const auto = main?.nodes.find((node) => node.id === 'c')
    expect(Number.isInteger(auto?.col)).toBe(true)
    expect(Number.isInteger(auto?.row)).toBe(true)
    expect(main?.edges).toEqual([
      { from: 'a', to: 'b' },
      { from: 'b', to: 'a', kind: 'feedback' },
    ])
  })

  it('strips dangling graph references and accepts wrapped documents', () => {
    const doc = normalizeGraphDocument(
      {
        document: {
          ...minimalDoc,
          graphs: {
            main: {
              ...minimalDoc.graphs.main,
              nodes: [{ ...minimalDoc.graphs.main.nodes[0], graph: 'missing' }],
            },
          },
        },
      },
      defaultDrawDocument,
    )
    expect(doc?.graphs.main.nodes[0].graph).toBeUndefined()
    expect(normalizeGraphDocument({ graphs: {} }, defaultDrawDocument)).toBeNull()
    expect(normalizeGraphDocument('nope', defaultDrawDocument)).toBeNull()
  })

  it('parses magic-graph fences, JSON fences and raw JSON', () => {
    const reply = `完成。

\`\`\`magic-graph
${JSON.stringify(minimalDoc)}
\`\`\`

\`\`\`magic-meta
intent: 加一张卡片
outcome: 新增 B 卡片
\`\`\``
    const parsed = parseGraphAgentReply(reply)
    expect(parsed?.summary).toBe('新增 B 卡片')
    expect((parsed?.document as { graphs?: unknown })?.graphs).toBeTruthy()

    const jsonFence = `\`\`\`json\n${JSON.stringify(minimalDoc)}\n\`\`\``
    expect(parseGraphAgentReply(jsonFence)?.document).toBeTruthy()
    expect(parseGraphAgentReply(JSON.stringify(minimalDoc))?.document).toBeTruthy()
    expect(parseGraphAgentReply('not a graph')).toBeNull()
  })

  it('applies an agent document with a bumped revision and lastAgent note', () => {
    const board = createEmptyDrawBoard([])
    const next = applyGraphAgentDocument(board, minimalDoc, {
      prompt: '重做整个图表',
      summary: '已重做为单卡图',
      at: '2026-01-01T00:00:00.000Z',
    })
    expect(next.title).toBe('Test Graph')
    expect(next.revision).toBe(board.revision + 1)
    expect(next.lastAgent).toEqual({
      prompt: '重做整个图表',
      summary: '已重做为单卡图',
      at: '2026-01-01T00:00:00.000Z',
    })
    expect(next.id).toBe(board.id)
  })

  it('builds a compact sketch prompt for empty boards and a full edit prompt for existing boards', () => {
    const empty = createEmptyDrawBoard([])
    const sketchPrompt = buildGraphAgentPrompt(empty, '创建一个三步流程图')
    expect(sketchPrompt).toContain('从空白创建')
    expect(sketchPrompt).not.toContain('"nodes":[]')
    expect(sketchPrompt.split('创建一个三步流程图').length - 1).toBe(1)
    expect(sketchPrompt).toContain('magic-graph')
    expect(sketchPrompt.length).toBeLessThan(2500)
    expect(() => buildGraphAgentPrompt(empty, '   ')).toThrow()

    const populated: DrawBoard = {
      ...empty,
      title: 'My Chart',
      graphs: { ...defaultDrawDocument.graphs },
      startGraph: 'flow',
      revision: 2,
    }
    populated.graphs.flow = {
      ...populated.graphs.flow,
      nodes: [
        { id: 'n1', order: 1, kicker: 'STEP', phase: 'flow', title: '现有卡片', summary: '', col: 0, row: 0 },
      ],
    }
    const editPrompt = buildGraphAgentPrompt(populated, '把现有卡片改名')
    expect(editPrompt).toContain('当前图表（JSON）')
    expect(editPrompt).toContain('现有卡片')
    expect(editPrompt.split('把现有卡片改名').length - 1).toBe(1)
    expect(editPrompt.length).toBeLessThanOrEqual(23000)
  })

  it('builds per-graph Magic Hand tree titles', () => {
    expect(graphSessionTitle({ ...createEmptyDrawBoard([]), title: 'Sample Flow' })).toBe(
      '图表 · Sample Flow',
    )
  })

  it('rejects oversized prompts', () => {
    const huge: DrawBoard = {
      ...createEmptyDrawBoard([]),
      graphs: {
        main: {
          title: 'Huge',
          nodes: Array.from({ length: 50 }, (_, index) => ({
            id: `n${index}`,
            order: index + 1,
            kicker: 'STEP',
            phase: 'flow',
            title: '长标题'.repeat(60),
            summary: '长摘要'.repeat(120),
            col: index % 8,
            row: Math.floor(index / 8),
          })),
          edges: [],
        },
      },
      startGraph: 'main',
    }
    expect(() => buildGraphAgentPrompt(huge, '修改')).toThrow(/过长/)
  })
})

describe('draw board persistence', () => {
  it('seeds the curated boards plus an empty board for first-time browsers', () => {
    const { localStorage } = storageFor()
    vi.stubGlobal('window', { localStorage })
    const fresh = readDrawBoardsStore()
    expect(fresh.boards).toHaveLength(4)
    const empty = fresh.boards[0]
    expect(empty.graphs[empty.startGraph].nodes).toEqual([])
    const builtIn = fresh.boards.find((board) => board.id === UIKIT_SUMMARY_BOARD_ID)
    expect(builtIn).toBeDefined()
    expect(builtIn?.title).toContain('UIkit')
    expect(builtIn?.graphs.overview.nodes.length).toBeGreaterThan(3)
    expect(builtIn?.graphs.overview.nodes.some((item) => item.graph === 'component-library')).toBe(true)
    const todoBoard = fresh.boards.find((board) => board.id === UILAB_TODO_BOARD_ID)
    expect(todoBoard).toBeDefined()
    expect(todoBoard?.title).toContain('P0–P2')
    expect(todoBoard?.graphs.overview.nodes.map((item) => item.graph)).toEqual(['p0', 'p1', 'p2'])
    expect(todoBoard?.graphs.p0.nodes.length).toBeGreaterThanOrEqual(3)
    const drawBoard = fresh.boards.find((board) => board.id === DRAW_ARCHITECTURE_BOARD_ID)
    expect(drawBoard).toBeDefined()
    expect(drawBoard?.title).toContain('Draw')
    expect(drawBoard?.graphs.overview.nodes.length).toBeGreaterThanOrEqual(6)
    expect(drawBoard?.graphs.overview.nodes.some((item) => item.graph === 'model-layout')).toBe(true)
    expect(fresh.activeBoardId).toBe(DRAW_ARCHITECTURE_BOARD_ID)
  })

  it('preserves existing user boards and injects the UIkit board once without duplicates', () => {
    const userBoard: DrawBoard = {
      ...createEmptyDrawBoard([]),
      id: 'user-board',
      title: 'My private chart',
      revision: 3,
      graphs: {
        flow: {
          title: 'Flow',
          nodes: [
            { id: 'x', order: 1, kicker: 'STEP', phase: 'flow', title: 'X', summary: '', col: 0, row: 0 },
          ],
          edges: [],
        },
      },
    }
    const serialized = JSON.stringify({
      version: 1,
      boards: [{ ...userBoard, builtin: true }],
      activeBoardId: 'user-board',
    })
    const { localStorage } = storageFor(serialized)
    vi.stubGlobal('window', { localStorage })
    const restored = readDrawBoardsStore()
    expect(restored.boards.map((board) => board.id)).toEqual([
      'user-board',
      UIKIT_SUMMARY_BOARD_ID,
      UILAB_TODO_BOARD_ID,
      DRAW_ARCHITECTURE_BOARD_ID,
    ])
    expect(restored.boards[0].title).toBe('My private chart')
    expect(restored.boards[0].graphs.flow.nodes).toHaveLength(1)
    // The newest injected curated board opens once on first post-migration load.
    expect(restored.activeBoardId).toBe(DRAW_ARCHITECTURE_BOARD_ID)

    // After the user switches back, reloading does not duplicate the curated
    // boards and preserves their chosen active board.
    const switched = { ...restored, activeBoardId: 'user-board' }
    localStorage.setItem(DRAW_BOARDS_STORAGE_KEY, JSON.stringify(switched))
    const reloaded = readDrawBoardsStore()
    expect(reloaded.boards.filter((board) => board.id === UIKIT_SUMMARY_BOARD_ID)).toHaveLength(1)
    expect(reloaded.boards.filter((board) => board.id === UILAB_TODO_BOARD_ID)).toHaveLength(1)
    expect(reloaded.boards.filter((board) => board.id === DRAW_ARCHITECTURE_BOARD_ID)).toHaveLength(1)
    expect(reloaded.boards).toHaveLength(4)
    expect(reloaded.activeBoardId).toBe('user-board')
  })

  it('falls back to an empty board when storage is corrupt', () => {
    const { localStorage } = storageFor('{not json')
    vi.stubGlobal('window', { localStorage })
    const restored = readDrawBoardsStore()
    expect(restored.boards).toHaveLength(4)
    expect(restored.boards.some((board) => board.id === UIKIT_SUMMARY_BOARD_ID)).toBe(true)
    expect(restored.boards.some((board) => board.id === UILAB_TODO_BOARD_ID)).toBe(true)
    expect(restored.boards.some((board) => board.id === DRAW_ARCHITECTURE_BOARD_ID)).toBe(true)
    const empty = restored.boards.find(
      (board) =>
        board.id !== UIKIT_SUMMARY_BOARD_ID &&
        board.id !== UILAB_TODO_BOARD_ID &&
        board.id !== DRAW_ARCHITECTURE_BOARD_ID,
    )
    expect(empty?.graphs[empty.startGraph].nodes).toEqual([])
    expect(restored.activeBoardId).toBe(DRAW_ARCHITECTURE_BOARD_ID)
  })

  it('persists boards and round-trips them', () => {
    const { localStorage, store } = storageFor()
    vi.stubGlobal('window', { localStorage })
    const board = createEmptyDrawBoard([])
    board.graphs[board.startGraph].nodes = [
      { id: 'n1', order: 1, kicker: 'STEP', phase: 'flow', title: 'N1', summary: 'S', col: 0, row: 0 },
    ]
    persistDrawBoardsStore({ version: 1, boards: [board], activeBoardId: board.id })
    expect(store.has(DRAW_BOARDS_STORAGE_KEY)).toBe(true)
    const restored = readDrawBoardsStore()
    expect(restored.boards[0].graphs[restored.boards[0].startGraph].nodes[0].title).toBe('N1')
    expect(restored.boards.some((board) => board.id === UIKIT_SUMMARY_BOARD_ID)).toBe(true)
    expect(restored.boards.some((board) => board.id === UILAB_TODO_BOARD_ID)).toBe(true)
    expect(restored.boards.some((board) => board.id === DRAW_ARCHITECTURE_BOARD_ID)).toBe(true)
  })
})

// Keep a reference to the removed built-in document shape out of the repo data:
// tests construct their own minimal graphs instead of importing user boards.
void ({} as never)
