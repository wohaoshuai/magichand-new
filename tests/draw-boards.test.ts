import { afterEach, describe, expect, it, vi } from 'vitest'
import { articleProductionDocument } from '../draw/data/article-production'
import {
  BUILTIN_BOARD_ID,
  OPTIMIZATIONS_BOARD_ID,
  applyGraphAgentDocument,
  buildGraphAgentPrompt,
  builtinDrawBoard,
  createEmptyDrawBoard,
  graphSessionTitle,
  normalizeGraphDocument,
  optimizationPointsBoard,
  parseGraphAgentReply,
  readDrawBoardsStore,
  resetBuiltinBoard,
  nextGraphTitle,
} from '../draw/boards'
import { optimizationPointsDocument } from '../draw/data/optimizations'

const minimalBoard = {
  version: '1.1',
  title: 'Test Graph',
  subtitle: 'Sub',
  startGraph: 'main',
  phases: [{ id: 'flow', label: '01 · FLOW', title: 'Flow' }],
  graphs: {
    main: {
      title: 'Main',
      nodes: [{ id: 'a', order: 1, kicker: 'STEP', phase: 'flow', title: 'A', summary: '', col: 0, row: 0 }],
      edges: [],
    },
  },
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('draw board model', () => {
  it('creates a builtin clone and an empty new graph board', () => {
    const builtin = builtinDrawBoard()
    expect(builtin.id).toBe(BUILTIN_BOARD_ID)
    expect(builtin.builtin).toBe(true)
    expect(builtin.graphs).toEqual(articleProductionDocument.graphs)
    expect(builtin).not.toBe(articleProductionDocument)

    const empty = createEmptyDrawBoard([builtin])
    expect(empty.builtin).toBeUndefined()
    expect(empty.title).not.toBe(builtin.title)
    expect(empty.graphs[empty.startGraph].nodes).toEqual([])
    expect(empty.revision).toBe(1)
    expect(nextGraphTitle([builtin, empty])).toBe('新图表 2')
  })

  it('normalizes a valid graph document from an agent reply', () => {
    const doc = normalizeGraphDocument(
      {
        ...minimalBoard,
        graphs: {
          main: {
            title: 'Main graph',
            nodes: [
              ...minimalBoard.graphs.main.nodes,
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
      articleProductionDocument,
    )
    expect(doc).not.toBeNull()
    expect(doc?.title).toBe('Test Graph')
    expect(doc?.startGraph).toBe('main')
    const main = doc?.graphs.main
    expect(main?.nodes.map((node) => node.id)).toEqual(['a', 'b', 'c', 'c-2'])
    expect(main?.nodes.find((node) => node.id === 'c')?.phase).toBe('new-phase')
    expect(doc?.phases.some((phase) => phase.id === 'new-phase')).toBe(true)
    // Missing col/row gets a free grid cell, never breaking integers.
    const auto = main?.nodes.find((node) => node.id === 'c')
    expect(Number.isInteger(auto?.col)).toBe(true)
    expect(Number.isInteger(auto?.row)).toBe(true)
    // Invalid and self edges are dropped; valid duplicate endpoints are kept once.
    expect(main?.edges).toEqual([
      { from: 'a', to: 'b' },
      { from: 'b', to: 'a', kind: 'feedback' },
    ])
  })

  it('strips dangling graph references and accepts wrapped documents', () => {
    const doc = normalizeGraphDocument(
      { document: { ...minimalBoard, graphs: { main: { ...minimalBoard.graphs.main, nodes: [{ ...minimalBoard.graphs.main.nodes[0], graph: 'missing' }] } } } },
      articleProductionDocument,
    )
    expect(doc?.graphs.main.nodes[0].graph).toBeUndefined()
    expect(normalizeGraphDocument({ graphs: {} }, articleProductionDocument)).toBeNull()
    expect(normalizeGraphDocument('nope', articleProductionDocument)).toBeNull()
  })

  it('parses magic-graph fences, JSON fences and raw JSON', () => {
    const reply = `完成。

\`\`\`magic-graph
${JSON.stringify(minimalBoard)}
\`\`\`

\`\`\`magic-meta
intent: 加一张卡片
outcome: 新增 B 卡片
\`\`\``
    const parsed = parseGraphAgentReply(reply)
    expect(parsed?.summary).toBe('新增 B 卡片')
    expect((parsed?.document as { graphs?: unknown })?.graphs).toBeTruthy()

    const jsonFence = `\`\`\`json\n${JSON.stringify(minimalBoard)}\n\`\`\``
    expect(parseGraphAgentReply(jsonFence)?.document).toBeTruthy()
    expect(parseGraphAgentReply(JSON.stringify(minimalBoard))?.document).toBeTruthy()
    expect(parseGraphAgentReply('not a graph')).toBeNull()
  })

  it('applies an agent document with a bumped revision and lastAgent note', () => {
    const board = builtinDrawBoard()
    const next = applyGraphAgentDocument(board, minimalBoard, {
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
    expect(next.builtin).toBe(true)
  })

  it('resets the builtin graph content while keeping its session history', () => {
    const board = { ...builtinDrawBoard(), sessionId: 'sess_x', revision: 4, title: 'Changed' }
    const reset = resetBuiltinBoard(board)
    expect(reset.title).toBe('Article Production Graph')
    expect(reset.revision).toBe(1)
    expect(reset.sessionId).toBe('sess_x')
    expect(reset.graphs).toEqual(articleProductionDocument.graphs)
  })

  it('builds a bounded prompt for both the builtin and an empty graph', () => {
    const builtinPrompt = buildGraphAgentPrompt(builtinDrawBoard(), '把 Brief 卡片改名为 Brief & Setup')
    expect(builtinPrompt.split('\n')[0]).toBe(
      '编辑 Draw 图表「Article Production Graph」：把 Brief 卡片改名为 Brief & Setup',
    )
    expect(builtinPrompt).toContain('magic-graph')
    expect(builtinPrompt).toContain('"startGraph":"overview"')
    expect(builtinPrompt.length).toBeLessThanOrEqual(23000)
    expect(() => buildGraphAgentPrompt(builtinDrawBoard(), '   ')).toThrow()

    const empty = createEmptyDrawBoard()
    const emptyPrompt = buildGraphAgentPrompt(empty, '创建一个三步流程图')
    expect(emptyPrompt).toContain('"nodes":[]')
  })

  it('builds per-graph Magic Hand tree titles', () => {
    expect(graphSessionTitle({ ...builtinDrawBoard(), title: 'SEO Flow' })).toBe('图表 · SEO Flow')
  })

  it('rejects oversized prompts', () => {
    const huge = {
      ...builtinDrawBoard(),
      graphs: {
        main: {
          title: 'Huge',
          nodes: Array.from({ length: 50 }, (_, index) => ({
            id: `n${index}`,
            order: index + 1,
            kicker: 'STEP',
            phase: 'brief',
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

describe('seeded optimization board', () => {
  it('contains valid multi-level graphs for the optimization list', () => {
    const board = optimizationPointsBoard()
    expect(board.id).toBe(OPTIMIZATIONS_BOARD_ID)
    expect(board.title).toBe('性能优化清单')
    expect(board.builtin).toBeUndefined()
    expect(board.startGraph).toBe('overview')
    const overview = board.graphs.overview
    expect(overview.nodes).toHaveLength(6)
    expect(overview.nodes.every((node) => Boolean(node.graph))).toBe(true)
    expect(Object.keys(board.graphs).sort()).toEqual(
      ['input', 'motion', 'overview', 'process', 'result', 'state', 'submit'].sort(),
    )
    const phaseIds = new Set(board.phases.map((phase) => phase.id))
    let totalNodes = 0
    for (const graph of Object.values(board.graphs)) {
      totalNodes += graph.nodes.length
      expect(new Set(graph.nodes.map((node) => node.id)).size).toBe(graph.nodes.length)
      const nodeIds = new Set(graph.nodes.map((node) => node.id))
      for (const node of graph.nodes) {
        expect(phaseIds.has(node.phase)).toBe(true)
        expect(Number.isInteger(node.col)).toBe(true)
        expect(Number.isInteger(node.row)).toBe(true)
        expect(node.col).toBeGreaterThanOrEqual(0)
        expect(node.row).toBeGreaterThanOrEqual(0)
        if (node.graph) expect(board.graphs[node.graph]).toBeTruthy()
      }
      for (const edge of graph.edges) {
        expect(nodeIds.has(edge.from)).toBe(true)
        expect(nodeIds.has(edge.to)).toBe(true)
        expect(edge.from).not.toBe(edge.to)
      }
    }
    expect(totalNodes).toBe(27)
    expect(optimizationPointsDocument.graphs.submit.nodes).toHaveLength(3)
    expect(optimizationPointsDocument.graphs.motion.nodes).toHaveLength(4)
    expect(optimizationPointsDocument.graphs.input.nodes).toHaveLength(3)
    expect(optimizationPointsDocument.graphs.state.nodes).toHaveLength(5)
    expect(optimizationPointsDocument.graphs.result.nodes).toHaveLength(2)
    expect(optimizationPointsDocument.graphs.process.nodes).toHaveLength(4)
    expect(
      optimizationPointsDocument.graphs.motion.nodes.some((node) => node.id === 'motion-hover'),
    ).toBe(true)
    expect(
      optimizationPointsDocument.graphs.input.nodes.some((node) => node.id === 'input-card-drag'),
    ).toBe(true)
    expect(
      optimizationPointsDocument.graphs.state.nodes.some((node) => node.id === 'state-draw'),
    ).toBe(true)
    expect(
      optimizationPointsDocument.graphs.state.nodes.some((node) => node.id === 'state-initial'),
    ).toBe(true)
    expect(optimizationPointsDocument.graphs.process.nodes.map((node) => node.id)).toEqual([
      'process-main',
      'process-offloaded',
      'process-offloadable',
      'process-boundaries',
    ])
    for (const graph of Object.values(optimizationPointsDocument.graphs)) {
      for (const node of graph.nodes) {
        if (node.graph) continue
        expect(node.points?.length, `${node.id} points`).toBeGreaterThan(0)
        expect(node.inputs).toBeUndefined()
        expect(node.outputs).toBeUndefined()
        expect(node.rules).toBeUndefined()
        expect(node.gates).toBeUndefined()
        expect(node.failures).toBeUndefined()
      }
    }
  })

  it('seeds the new board for first-time and existing browsers and activates it once', () => {
    const freshStorage = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => freshStorage.get(key) ?? null,
        setItem: (key: string, value: string) => freshStorage.set(key, value),
      },
    })
    const fresh = readDrawBoardsStore()
    expect(fresh.boards.map((board) => board.id)).toEqual([
      BUILTIN_BOARD_ID,
      OPTIMIZATIONS_BOARD_ID,
    ])
    expect(fresh.activeBoardId).toBe(OPTIMIZATIONS_BOARD_ID)

    const existingStore = JSON.stringify({
      version: 1,
      boards: [builtinDrawBoard()],
      activeBoardId: BUILTIN_BOARD_ID,
    })
    const existingStorage = new Map([[ 'magichand.draw-boards.v1', existingStore ]])
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => existingStorage.get(key) ?? null,
        setItem: (key: string, value: string) => existingStorage.set(key, value),
      },
    })
    const seeded = readDrawBoardsStore()
    expect(seeded.boards.some((board) => board.id === OPTIMIZATIONS_BOARD_ID)).toBe(true)
    expect(seeded.activeBoardId).toBe(OPTIMIZATIONS_BOARD_ID)

    const persisted = JSON.stringify({
      version: 1,
      boards: [builtinDrawBoard(), optimizationPointsBoard()],
      activeBoardId: BUILTIN_BOARD_ID,
    })
    const persistedStorage = new Map([[ 'magichand.draw-boards.v1', persisted ]])
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => persistedStorage.get(key) ?? null,
        setItem: (key: string, value: string) => persistedStorage.set(key, value),
      },
    })
    const restored = readDrawBoardsStore()
    expect(restored.boards.some((board) => board.id === OPTIMIZATIONS_BOARD_ID)).toBe(true)
    expect(restored.activeBoardId).toBe(BUILTIN_BOARD_ID)

    // An unedited one-level seed is upgraded to the multi-level graph, while an
    // edited board (revision > 1) is preserved.
    const legacyBoard = {
      ...optimizationPointsBoard(),
      graphs: { flow: optimizationPointsDocument.graphs.submit },
      startGraph: 'flow',
      revision: 1,
    }
    const legacyStore = JSON.stringify({
      version: 1,
      boards: [builtinDrawBoard(), legacyBoard],
      activeBoardId: OPTIMIZATIONS_BOARD_ID,
    })
    const legacyStorage = new Map([['magichand.draw-boards.v1', legacyStore]])
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => legacyStorage.get(key) ?? null,
        setItem: (key: string, value: string) => legacyStorage.set(key, value),
      },
    })
    const upgraded = readDrawBoardsStore()
    const upgradedBoard = upgraded.boards.find((board) => board.id === OPTIMIZATIONS_BOARD_ID)
    expect(upgradedBoard?.graphs.overview?.nodes).toHaveLength(6)
    expect(upgradedBoard?.graphs.process?.nodes).toHaveLength(4)
    expect(upgradedBoard?.graphs.submit?.nodes).toHaveLength(3)

    const editedBoard = { ...legacyBoard, revision: 2 }
    const editedStore = JSON.stringify({
      version: 1,
      boards: [builtinDrawBoard(), editedBoard],
      activeBoardId: BUILTIN_BOARD_ID,
    })
    const editedStorage = new Map([['magichand.draw-boards.v1', editedStore]])
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => editedStorage.get(key) ?? null,
        setItem: (key: string, value: string) => editedStorage.set(key, value),
      },
    })
    const preserved = readDrawBoardsStore()
    const preservedBoard = preserved.boards.find((board) => board.id === OPTIMIZATIONS_BOARD_ID)
    expect(preservedBoard?.graphs.overview).toBeUndefined()
    expect(preservedBoard?.revision).toBe(2)
    expect(preserved.activeBoardId).toBe(BUILTIN_BOARD_ID)
  })
})
