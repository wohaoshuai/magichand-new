import { describe, expect, it } from 'vitest'
import { createUiBoard } from '../uilab/boards'
import {
  EMPTY_BOARD_HISTORY,
  readBoardHistory,
  recordBoardHistory,
  redoBoardHistory,
  undoBoardHistory,
} from '../uilab/history'
import type { UiBoardItem, UiLabBoard } from '../uilab/types'

function item(id: string, title = id): UiBoardItem {
  return {
    id,
    kind: 'demo',
    title,
    category: 'HTML Demo',
    tagline: '',
    description: '',
    tags: [],
    tokens: [],
    source: 'test',
    notes: [],
    preview: { html: `<div>${title}</div>`, css: '' },
    addedAt: '2026-01-01T00:00:00.000Z',
    x: 0,
    y: 0,
  }
}

function boardWith(items: UiBoardItem[], patch: Partial<UiLabBoard> = {}): UiLabBoard {
  return { ...createUiBoard([], 'Board'), items, ...patch }
}

describe('UILab board history', () => {
  it('records snapshots and clears any redo branch after a new edit', () => {
    const first = boardWith([])
    const second = boardWith([item('a')])
    let history = recordBoardHistory(EMPTY_BOARD_HISTORY, first)
    const undo = undoBoardHistory(history, second)
    expect(undo).not.toBeNull()
    expect(undo?.board.items).toHaveLength(0)
    expect(undo?.history.past).toHaveLength(0)
    expect(undo?.history.future).toHaveLength(1)

    const afterNewEdit = recordBoardHistory(undo!.history, undo!.board)
    expect(afterNewEdit.past).toHaveLength(1)
    expect(afterNewEdit.future).toHaveLength(0)
    history = afterNewEdit
    expect(history.past[0].items).toHaveLength(0)
  })

  it('undoes and redoes content while keeping board identity, session and monotonic revision', () => {
    const base = boardWith([item('a')], { id: 'board-1', sessionId: 'sess-1', revision: 4 })
    const added = boardWith([item('a'), item('b')], {
      id: 'board-1',
      sessionId: 'sess-1',
      revision: 5,
      title: 'Renamed',
    })
    const history = recordBoardHistory(EMPTY_BOARD_HISTORY, base)
    const undone = undoBoardHistory(history, added)
    expect(undone?.board.id).toBe('board-1')
    expect(undone?.board.sessionId).toBe('sess-1')
    expect(undone?.board.revision).toBe(6)
    expect(undone?.board.title).toBe('Board')
    expect(undone?.board.items.map((entry) => entry.id)).toEqual(['a'])

    const redone = redoBoardHistory(undone!.history, undone!.board)
    expect(redone?.board.id).toBe('board-1')
    expect(redone?.board.sessionId).toBe('sess-1')
    expect(redone?.board.title).toBe('Renamed')
    expect(redone?.board.items.map((entry) => entry.id)).toEqual(['a', 'b'])
    expect(redone?.board.revision).toBe(7)
    expect(redoBoardHistory(redone!.history, redone!.board)).toBeNull()
  })

  it('caps the history stack and reads missing entries as empty', () => {
    const a = boardWith([])
    const b = boardWith([item('a')])
    const c = boardWith([item('a'), item('b')])
    let history = recordBoardHistory(EMPTY_BOARD_HISTORY, a, 2)
    history = recordBoardHistory(history, b, 2)
    history = recordBoardHistory(history, c, 2)
    expect(history.past).toHaveLength(2)
    expect(history.past[0]).toBe(b)
    expect(history.past[1]).toBe(c)
    expect(readBoardHistory({}, 'missing')).toBe(EMPTY_BOARD_HISTORY)
  })
})
