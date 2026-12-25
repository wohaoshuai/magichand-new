/** Per-board undo/redo history for UILab edits. */

import type { UiLabBoard } from './types'

export const UILAB_HISTORY_LIMIT = 50

export interface UiBoardHistory {
  past: UiLabBoard[]
  future: UiLabBoard[]
}

export const EMPTY_BOARD_HISTORY: UiBoardHistory = { past: [], future: [] }

export function readBoardHistory(
  histories: Record<string, UiBoardHistory>,
  boardId: string,
): UiBoardHistory {
  return histories[boardId] ?? EMPTY_BOARD_HISTORY
}

/** Record the board state before an edit and clear any redo branch. */
export function recordBoardHistory(
  history: UiBoardHistory,
  previous: UiLabBoard,
  limit = UILAB_HISTORY_LIMIT,
): UiBoardHistory {
  return {
    past: [...history.past, previous].slice(-limit),
    future: [],
  }
}

function applySnapshot(current: UiLabBoard, snapshot: UiLabBoard): UiLabBoard {
  const sessionId = current.sessionId ?? snapshot.sessionId
  const { sessionId: _snapshotSessionId, ...snapshotRest } = snapshot
  return {
    ...snapshotRest,
    id: current.id,
    createdAt: current.createdAt,
    revision: Math.max(1, current.revision) + 1,
    updatedAt: new Date().toISOString(),
    ...(sessionId ? { sessionId } : {}),
  }
}

export interface BoardHistoryStep {
  board: UiLabBoard
  history: UiBoardHistory
}

export function undoBoardHistory(
  history: UiBoardHistory,
  current: UiLabBoard,
  limit = UILAB_HISTORY_LIMIT,
): BoardHistoryStep | null {
  const previous = history.past[history.past.length - 1]
  if (!previous) return null
  return {
    board: applySnapshot(current, previous),
    history: {
      past: history.past.slice(0, -1),
      future: [current, ...history.future].slice(0, limit),
    },
  }
}

export function redoBoardHistory(
  history: UiBoardHistory,
  current: UiLabBoard,
  limit = UILAB_HISTORY_LIMIT,
): BoardHistoryStep | null {
  const next = history.future[0]
  if (!next) return null
  return {
    board: applySnapshot(current, next),
    history: {
      past: [...history.past, current].slice(-limit),
      future: history.future.slice(1),
    },
  }
}
