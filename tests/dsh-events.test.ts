import { describe, expect, it } from 'vitest'
import type { TaskActivity } from '../shared/types'
import {
  attachToolResult,
  conciseReasoning,
  countToolCallBlocks,
  decideTurnEvent,
  isPromptUserMessage,
  extractReasoning,
  extractText,
  resolveToolReason,
  summarizeToolResult,
  toolResultCallId,
} from '../server/dsh-events'

describe('DSH event detail extraction', () => {
  it('extracts visible text and reasoning blocks separately', () => {
    const content = [
      { type: 'reasoning', text: 'I should inspect the server first.' },
      { type: 'tool-call', id: 'call_1', name: 'read', arguments: '{"path":"server/index.ts"}' },
      { type: 'text', text: 'Final answer' },
    ]
    expect(extractText(content)).toBe('Final answer')
    expect(extractReasoning(content)).toBe('I should inspect the server first.')
    expect(countToolCallBlocks(content)).toBe(1)
    expect(extractReasoning([{ type: 'thinking', thinking: 'Legacy spelling' }])).toBe(
      'Legacy spelling',
    )
    expect(extractText([{ type: 'reasoning', text: 'only thinking' }])).toBe('')
  })

  it('prefers explicit reason then DSH reasoning then the active plan', () => {
    expect(resolveToolReason('Explicit reason', 'DSH reasoning', 'Active todo')).toBe(
      'Explicit reason',
    )
    expect(resolveToolReason(undefined, 'DSH reasoning', 'Active todo')).toBe('DSH reasoning')
    expect(resolveToolReason('', '', 'Active todo')).toBe('Plan: Active todo')
    expect(resolveToolReason(undefined, undefined, undefined)).toBe('')
  })

  it('condenses long DSH reasoning to a short readable sentence', () => {
    const reasoning =
      '**Inspect** the server first. Then read the event folding and verify the changed behavior in a long second sentence that should not be kept.'
    expect(conciseReasoning(reasoning)).toBe('Inspect the server first.')
    expect(conciseReasoning('x'.repeat(500))).toHaveLength(181)
    expect(resolveToolReason(undefined, reasoning, undefined)).toBe('Inspect the server first.')
    expect(resolveToolReason('**Explicit** reason with detail. More', undefined, undefined)).toBe(
      'Explicit reason with detail.',
    )
  })

  it('distinguishes the real prompt message from DSH background notices', () => {
    const background = {
      type: 'user/message',
      data: {
        source: { kind: 'tool-jobs', form: 'notice' },
        id: 'notice-1',
        content: [{ type: 'text', text: 'background job finished' }],
      },
    }
    const timeContext = {
      type: 'user/message',
      data: { source: { kind: 'time-context' }, id: 'time-1', content: [] },
    }
    const prompt = {
      type: 'user/message',
      data: { source: { kind: 'user' }, id: 'prompt-1', content: [] },
    }
    expect(isPromptUserMessage(background, 'prompt-1')).toBe(false)
    expect(isPromptUserMessage(timeContext, 'prompt-1')).toBe(false)
    expect(isPromptUserMessage(prompt, null)).toBe(true)
    expect(isPromptUserMessage(prompt, 'prompt-1')).toBe(true)
    expect(isPromptUserMessage(prompt, 'other-prompt')).toBe(false)
    expect(isPromptUserMessage({ type: 'turn/start', data: { turn: 1 } }, 'prompt-1')).toBe(false)
  })

  it('ignores background notice turns until this node prompt actually starts', () => {
    const events = [
      { type: 'turn/start', data: { turn: 8 } },
      {
        type: 'user/message',
        data: { source: { kind: 'tool-jobs' }, id: 'notice-1' },
      },
      {
        type: 'assistant/message',
        data: { message: { content: [{ type: 'text', text: '预览任务按预设超时后退出，无需处理。' }] } },
      },
      { type: 'turn/end', data: { turn: 8, reason: { kind: 'completed' } } },
      { type: 'turn/start', data: { turn: 9 } },
      { type: 'user/message', data: { source: { kind: 'user' }, id: 'prompt-1' } },
      {
        type: 'assistant/message',
        data: { message: { content: [{ type: 'text', text: 'Actual task result' }] } },
      },
      { type: 'turn/end', data: { turn: 9, reason: { kind: 'completed' } } },
    ]
    let armed = false
    const decisions = events.map((event) => {
      const decision = decideTurnEvent(event, { armed, expectedMessageId: 'prompt-1' })
      if (decision === 'arm') armed = true
      if (decision === 'end') armed = false
      return decision
    })
    expect(decisions).toEqual([
      'ignore',
      'ignore',
      'ignore',
      'ignore',
      'ignore',
      'arm',
      'accept',
      'end',
    ])
    expect(armed).toBe(false)
  })

  it('summarizes tool results and errors', () => {
    const result = summarizeToolResult({
      message: {
        toolCallId: 'call_1',
        content: [{ type: 'text', text: 'line one\nline two' }],
        isError: false,
      },
    })
    expect(result).toEqual({ output: 'line one line two', failed: false })
    expect(toolResultCallId({ message: { toolCallId: 'call_1' } })).toBe('call_1')

    const failed = summarizeToolResult({
      message: { toolCallId: 'call_2', content: [], isError: true },
      error: { reason: 'Permission denied' },
    })
    expect(failed).toEqual({ output: 'Permission denied', failed: true })

    const emptyFailed = summarizeToolResult({
      message: { toolCallId: 'call_3', content: [], isError: true },
    })
    expect(emptyFailed).toEqual({ output: 'Tool call failed.', failed: true })
  })

  it('attaches result output to the matching tool activity row only', () => {
    const activity: TaskActivity[] = [
      { id: 'call_1', kind: 'tool', name: 'read', detail: 'a.ts', reason: 'why', at: '2026-01-01T00:00:00Z' },
      { id: 'call_2', kind: 'tool', name: 'bash', detail: 'npm test', at: '2026-01-01T00:00:01Z' },
    ]
    const updated = attachToolResult(activity, 'call_1', 'file contents', false)
    expect(updated?.[0]).toMatchObject({
      id: 'call_1',
      output: 'file contents',
      reason: 'why',
    })
    expect(updated?.[1]).toEqual(activity[1])
    expect(attachToolResult(activity, 'missing', 'x', false)).toBeNull()
    expect(attachToolResult(activity, '', 'x', false)).toBeNull()
  })
})
