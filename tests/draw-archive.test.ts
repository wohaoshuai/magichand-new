import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DRAW_BOARDS_STORAGE_KEY,
  activeDrawBoards,
  archiveDrawBoard,
  archivedDrawBoards,
  createEmptyDrawBoard,
  persistDrawBoardsStore,
  readDrawBoardsStore,
  restoreDrawBoard,
} from '../draw/boards'
import { UILAB_TODO_BOARD_ID, UIKIT_SUMMARY_BOARD_ID } from '../draw/data/ui-kit-summary'
import { DRAW_ARCHITECTURE_BOARD_ID } from '../draw/data/draw-architecture'
import type { DrawBoard } from '../draw/boards'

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

function namedBoard(title: string, id: string): DrawBoard {
  return {
    ...createEmptyDrawBoard([]),
    id,
    title,
    graphs: {
      ...createEmptyDrawBoard([]).graphs,
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('draw board archive model', () => {
  it('partitions active and archived boards, newest archived first', () => {
    const a = namedBoard('A', 'a')
    const b = archiveDrawBoard(namedBoard('B', 'b'), '2026-01-01T00:00:00.000Z')
    const c = archiveDrawBoard(namedBoard('C', 'c'), '2026-01-03T00:00:00.000Z')
    const d = namedBoard('D', 'd')

    expect(activeDrawBoards([a, b, c, d]).map((board) => board.id)).toEqual(['a', 'd'])
    expect(archivedDrawBoards([a, b, c, d]).map((board) => board.id)).toEqual(['c', 'b'])
  })

  it('archives without dropping graph content and restore clears only archivedAt', () => {
    const board = namedBoard('Flow', 'flow')
    board.graphs[board.startGraph].nodes = [
      { id: 'n1', order: 1, kicker: 'STEP', phase: 'flow', title: 'Node', summary: 'S', col: 0, row: 0 },
    ]
    const archived = archiveDrawBoard(board, '2026-02-03T04:05:06.000Z')
    expect(archived.archivedAt).toBe('2026-02-03T04:05:06.000Z')
    expect(archived.graphs[board.startGraph].nodes).toHaveLength(1)
    expect(archived.title).toBe('Flow')
    expect(archived.id).toBe('flow')

    const restored = restoreDrawBoard(archived)
    expect(restored.archivedAt).toBeUndefined()
    expect(restored.graphs[board.startGraph].nodes).toHaveLength(1)
    expect(restoreDrawBoard(restored)).toBe(restored)
  })

  it('persists archivedAt and keeps an active board selected', () => {
    const { localStorage } = storageFor()
    vi.stubGlobal('window', { localStorage })
    const active = namedBoard('Active', 'active')
    const archived = archiveDrawBoard(namedBoard('Archived', 'archived'), '2026-03-04T00:00:00.000Z')
    persistDrawBoardsStore({ version: 1, boards: [archived, active], activeBoardId: 'active' })

    const restored = readDrawBoardsStore()
    expect(restored.boards).toHaveLength(5)
    expect(restored.activeBoardId).toBe(DRAW_ARCHITECTURE_BOARD_ID)
    expect(activeDrawBoards(restored.boards).map((board) => board.id)).toEqual([
      'active',
      UIKIT_SUMMARY_BOARD_ID,
      UILAB_TODO_BOARD_ID,
      DRAW_ARCHITECTURE_BOARD_ID,
    ])
    expect(archivedDrawBoards(restored.boards).map((board) => board.id)).toEqual(['archived'])
    expect(archivedDrawBoards(restored.boards)[0].archivedAt).toBe('2026-03-04T00:00:00.000Z')
  })

  it('falls back to an active board when the stored active board is archived', () => {
    const archived = archiveDrawBoard(namedBoard('Archived', 'archived'), '2026-03-04T00:00:00.000Z')
    const active = namedBoard('Active', 'active')
    const builtIn = namedBoard('UIkit', UIKIT_SUMMARY_BOARD_ID)
    const todoBuiltIn = namedBoard('UILab Todo', UILAB_TODO_BOARD_ID)
    const drawBuiltIn = namedBoard('Draw Architecture', DRAW_ARCHITECTURE_BOARD_ID)
    const { localStorage } = storageFor(
      JSON.stringify({
        version: 1,
        boards: [archived, active, builtIn, todoBuiltIn, drawBuiltIn],
        activeBoardId: 'archived',
      }),
    )
    vi.stubGlobal('window', { localStorage })
    const restored = readDrawBoardsStore()
    expect(restored.activeBoardId).toBe('active')
  })

  it('restores one board when every stored board was archived', () => {
    const a = archiveDrawBoard(namedBoard('A', 'a'), '2026-01-01T00:00:00.000Z')
    const b = archiveDrawBoard(namedBoard('B', 'b'), '2026-01-02T00:00:00.000Z')
    const builtIn = archiveDrawBoard(
      namedBoard('UIkit', UIKIT_SUMMARY_BOARD_ID),
      '2026-01-03T00:00:00.000Z',
    )
    const todoBuiltIn = archiveDrawBoard(
      namedBoard('UILab Todo', UILAB_TODO_BOARD_ID),
      '2026-01-03T00:00:00.000Z',
    )
    const drawBuiltIn = archiveDrawBoard(
      namedBoard('Draw Architecture', DRAW_ARCHITECTURE_BOARD_ID),
      '2026-01-03T00:00:00.000Z',
    )
    const { localStorage } = storageFor(
      JSON.stringify({
        version: 1,
        boards: [a, b, builtIn, todoBuiltIn, drawBuiltIn],
        activeBoardId: 'b',
      }),
    )
    vi.stubGlobal('window', { localStorage })
    const restored = readDrawBoardsStore()
    expect(restored.activeBoardId).toBe('a')
    expect(restored.boards[0].archivedAt).toBeUndefined()
    expect(restored.boards[1].archivedAt).toBe('2026-01-02T00:00:00.000Z')
    expect(restored.boards[2].archivedAt).toBe('2026-01-03T00:00:00.000Z')
    expect(restored.boards[3].archivedAt).toBe('2026-01-03T00:00:00.000Z')
    expect(restored.boards[4].archivedAt).toBe('2026-01-03T00:00:00.000Z')
    expect(activeDrawBoards(restored.boards).map((board) => board.id)).toEqual(['a'])
  })
})
