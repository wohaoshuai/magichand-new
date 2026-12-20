import type { TaskNode } from '../../shared/types'
import { stripMarkdown } from '../../shared/title'
import { taskPreview, type TaskPreviewTone } from './format'

export interface CardResult {
  label: string
  tone: TaskPreviewTone
  /** Requirement summary: model intent when available, otherwise the node title. */
  intent: string
  /** One readable result summary: model-written outcome, else the response excerpt. */
  summary: string
}

export interface ResultLineLimits {
  intent: number
  result: number
}

/**
 * Line budgets for a failed/stopped card, keyed to the layout slot size (not
 * its scaled size). These cards keep the intent headline and one readable
 * reason summary; done cards only show the todo plus completion timing.
 */
export function resultLineLimits(
  logicalWidth: number,
  logicalHeight: number,
  scale = 1,
): ResultLineLimits {
  const width = Math.max(0, logicalWidth)
  const height = Math.max(0, logicalHeight)
  let lines: ResultLineLimits
  if (width < 105 || height <= 108) lines = { intent: 2, result: 2 }
  else if (height <= 120) lines = { intent: 2, result: 3 }
  else if (height <= 145) lines = { intent: 2, result: 4 }
  else lines = { intent: 3, result: 4 }
  // Above 100% the clamped card fonts grow faster than the plate (their max px
  // cap is multiplied after the clamp), so give up one result line to keep the
  // summary clear of the bottom edge.
  if (scale >= 1.25 && lines.result > 2) return { ...lines, result: lines.result - 1 }
  return lines
}

const MAX_DETAIL = 640

/** Collapse agent Markdown into readable plain text without losing its content. */
export function plainResult(result: string): string {
  return stripMarkdown(result.replace(/\[Result node:[^\]]*\]/g, ' '))
}

/**
 * Done nodes only show the todo itself plus completion time and duration, so
 * the result summary is reserved for failed and stopped nodes where the reason
 * is the useful detail. The full prompt and response stay available in Focus.
 */
export function cardResult(node: TaskNode): CardResult | null {
  const kind = node.kind ?? 'task'
  if (kind !== 'task' && kind !== 'note') return null
  if (node.status !== 'error' && node.status !== 'cancelled') return null
  const preview = taskPreview(node)
  const intent = stripMarkdown(node.summary || node.title || node.prompt)
  const outcome = node.status === 'error' ? '' : stripMarkdown(node.outcome ?? '')
  const rawDetail = node.status === 'error' ? '' : plainResult(node.result)
  const detail = rawDetail.length > MAX_DETAIL ? `${rawDetail.slice(0, MAX_DETAIL).trimEnd()}…` : rawDetail
  const summary = outcome || detail || preview.text
  const label =
    node.status === 'error'
      ? 'ERROR'
      : node.status === 'cancelled'
        ? node.finishReason === 'interrupted'
          ? 'INTERRUPTED'
          : 'STOPPED'
        : 'RESULT'
  return {
    label,
    tone: preview.tone,
    intent,
    summary,
  }
}