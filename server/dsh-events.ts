import type { TaskActivity } from '../shared/types'
import { clip, stripMarkdown } from '../shared/title'

/** Keep the newest activity entries per node bounded while preserving process detail. */
export const MAX_ACTIVITY_ITEMS = 60
/** Longest concise reasoning excerpt stored on an activity entry. */
export const MAX_REASONING_CHARS = 180

type ContentBlock = Record<string, unknown>

function contentBlocks(content: unknown): ContentBlock[] {
  if (!Array.isArray(content)) return []
  return content.filter(
    (block): block is ContentBlock => Boolean(block) && typeof block === 'object',
  )
}

/** Visible assistant text blocks from a DSH message content array. */
export function extractText(content: unknown): string {
  if (!content) return ''
  if (typeof content === 'string') return content
  return contentBlocks(content)
    .filter((block) => block.type === 'text')
    .map((block) => String(block.text ?? ''))
    .filter(Boolean)
    .join('\n\n')
}

/**
 * Reasoning / thinking blocks from a DSH `assistant/message`.
 * DSH emits `{ type: 'reasoning', text }`; accept `thinking` too so providers
 * and adapters that use that spelling keep working.
 */
export function extractReasoning(content: unknown): string {
  return contentBlocks(content)
    .filter((block) => block.type === 'reasoning' || block.type === 'thinking')
    .map((block) => String(block.text ?? block.thinking ?? ''))
    .filter((text) => text.trim().length > 0)
    .join('\n\n')
    .trim()
}


/**
 * True when a `user/message` event is the real prompt submitted through
 * session/prompt, not one of DSH's automatic injections: background tool-job
 * notices (`tool-jobs`), runtime context, or time context.
 */
export function isPromptUserMessage(
  event: any,
  expectedMessageId?: string | null,
): boolean {
  if (String(event?.type ?? '') !== 'user/message') return false
  const data = event?.data ?? {}
  if (data?.source?.kind !== 'user') return false
  const id = typeof data?.id === 'string' ? data.id : ''
  return !expectedMessageId || !id || id === expectedMessageId
}

export type TurnEventDecision = 'ignore' | 'arm' | 'accept' | 'end'

/**
 * Decide whether a DSH session event belongs to the node's own prompt turn.
 * A node starts "armed" only once its matching real user/message arrives, so
 * background job-notice turns that happen before/around it can never overwrite
 * the node's result or complete it early.
 */
export function decideTurnEvent(
  event: any,
  options: { armed: boolean; expectedMessageId?: string | null },
): TurnEventDecision {
  if (!options.armed) {
    return isPromptUserMessage(event, options.expectedMessageId) ? 'arm' : 'ignore'
  }
  return String(event?.type ?? '') === 'turn/end' ? 'end' : 'accept'
}

export function countToolCallBlocks(content: unknown): number {
  return contentBlocks(content).filter((block) => block.type === 'tool-call').length
}

/**
 * Keep intermediate `why` text readable: take the first sentence of the
 * reasoning (plain text, markdown stripped) and cap it at a short excerpt.
 */
export function conciseReasoning(reasoning: string, max = MAX_REASONING_CHARS): string {
  const clean = stripMarkdown(reasoning).replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const match = clean.match(/^(.{1,240}?[.!?。！？])(?:\s|$)/)
  return clip((match?.[1] ?? clean).trim(), max)
}

/**
 * Pick the `why` attached to a tool call: an adapter-provided reason wins,
 * then the latest reasoning from the native DSH assistant message, and
 * finally the active todo as a plain plan fallback.
 */
export function resolveToolReason(
  explicitReason: unknown,
  reasoning: string | undefined,
  activeTodo: string | undefined,
): string {
  const explicit =
    typeof explicitReason === 'string'
      ? conciseReasoning(explicitReason, 200)
      : ''
  if (explicit) return explicit
  const derived = reasoning ? conciseReasoning(reasoning) : ''
  if (derived) return derived
  return activeTodo ? `Plan: ${clip(activeTodo.replace(/\s+/g, ' ').trim(), 160)}` : ''
}

export interface ToolResultSummary {
  output: string
  failed: boolean
}

/** Short readable result/error text from a DSH `tool/result` event. */
export function summarizeToolResult(data: any): ToolResultSummary {
  const message = data?.message ?? {}
  const failed = Boolean(message?.isError || data?.error)
  const text = extractText(message?.content).trim()
  const errorReason =
    typeof data?.error?.reason === 'string' ? data.error.reason.trim() : ''
  const clean = stripMarkdown(text || errorReason).replace(/\s+/g, ' ').trim()
  return {
    output: clean ? clip(clean, 240) : failed ? 'Tool call failed.' : '',
    failed,
  }
}

export function toolResultCallId(data: any): string {
  return String(data?.message?.toolCallId ?? data?.message?.source?.callId ?? '')
}

/**
 * Attach tool output/status to the existing tool activity row. Returns null
 * when the matching call is no longer retained (e.g. very old or truncated),
 * so callers can leave the list untouched.
 */
export function attachToolResult(
  activity: readonly TaskActivity[],
  callId: string,
  output: string,
  failed: boolean,
): TaskActivity[] | null {
  if (!callId) return null
  let matched = false
  const next = activity.map((entry) => {
    if (matched || entry.kind !== 'tool' || entry.id !== callId) return entry
    matched = true
    return {
      ...entry,
      ...(output ? { output } : {}),
      ...(failed ? { failed: true } : {}),
    }
  })
  return matched ? next : null
}
