import type { CreateTaskResponse, ForestState, TaskNode } from '../shared/types'
import {
  applyUiLabAgentReply,
  buildUiLabAgentPrompt,
  parseUiLabAgentReply,
} from './prompt'
import type {
  UiCatalog,
  UiLabAgentProgress,
  UiLabAgentSuccess,
  UiLabBoard,
} from './types'

export type { UiLabAgentProgress } from './types'

/** User-facing failure; the composer shows this message verbatim. */
export class UiLabAgentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UiLabAgentError'
  }
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

function errorMessageForStatus(status: number, serverMessage: string): string {
  if (status === 401 || status === 403) {
    return '无法访问 Magic Hand Agent API，请先在 /__gate 登录后重试。'
  }
  if (status === 503) {
    return serverMessage || 'Magic Hand Agent 当前不可用，请确认本地 DSH runtime 在线后重试。'
  }
  return serverMessage || `Magic Hand Agent API 请求失败（HTTP ${status}）。`
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    })
  } catch {
    throw new UiLabAgentError('无法连接 Magic Hand Agent API，请确认本地服务正在运行。')
  }
  let text = ''
  try {
    text = await response.text()
  } catch {
    throw new UiLabAgentError('读取 Magic Hand Agent API 响应失败。')
  }
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }
  if (!response.ok) {
    const serverMessage =
      data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : ''
    throw new ApiError(response.status, errorMessageForStatus(response.status, serverMessage))
  }
  if (data === null || typeof data !== 'object') {
    throw new UiLabAgentError('Magic Hand Agent API 返回了无法解析的响应，请确认当前页面已登录。')
  }
  return data as T
}

function uiLabSessionTitle(board: UiLabBoard): string {
  return `UILab · ${board.title || '未命名 Board'}`.slice(0, 80)
}

async function createUiLabSession(board: UiLabBoard): Promise<string> {
  const reply = await fetchJson<{ session?: { id?: string } }>('/api/sessions', {
    method: 'POST',
    body: JSON.stringify({ title: uiLabSessionTitle(board) }),
  })
  const sessionId = reply.session?.id
  if (!sessionId) throw new UiLabAgentError('无法为 UILab Board 创建 Magic Hand 会话。')
  return sessionId
}

const pendingSessions = new Map<string, Promise<string>>()

/** Create the board's Magic Hand tree once; first task and session share it. */
export function ensureUiLabSession(board: UiLabBoard): Promise<string> {
  if (board.sessionId) return Promise.resolve(board.sessionId)
  const existing = pendingSessions.get(board.id)
  if (existing) return existing
  const pending = createUiLabSession(board).finally(() => {
    if (pendingSessions.get(board.id) === pending) pendingSessions.delete(board.id)
  })
  pendingSessions.set(board.id, pending)
  return pending
}

async function createUiLabTask(
  board: UiLabBoard,
  prompt: string,
  onSessionCreated?: (sessionId: string) => void,
): Promise<{ node: TaskNode; sessionId: string }> {
  let sessionId = board.sessionId ?? null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      if (!sessionId) {
        sessionId = attempt === 0 ? await ensureUiLabSession(board) : await createUiLabSession(board)
        onSessionCreated?.(sessionId)
      }
      const reply = await fetchJson<CreateTaskResponse>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({ prompt, mode: 'inherit', sessionId }),
      })
      const nextSessionId = reply.session?.id ?? sessionId
      if (nextSessionId !== sessionId) onSessionCreated?.(nextSessionId)
      if (!reply.node?.id) throw new UiLabAgentError('Agent 任务创建失败：返回内容缺少节点信息。')
      return { node: reply.node, sessionId: nextSessionId }
    } catch (error) {
      // The board's Magic Hand tree may have been deleted or archived; start a fresh one.
      if (
        attempt === 0 &&
        error instanceof ApiError &&
        (error.status === 404 || error.status === 409)
      ) {
        sessionId = null
        continue
      }
      if (error instanceof ApiError) throw new UiLabAgentError(error.message)
      throw error
    }
  }
  throw new UiLabAgentError('无法为 UILab Board 创建 Magic Hand 会话。')
}

const AGENT_WAIT_TIMEOUT_MS = 180_000
const AGENT_POLL_INTERVAL_MS = 1600
const AGENT_SSE_STALL_MS = 2400

function waitForUiLabTask(
  nodeId: string,
  onProgress?: (progress: UiLabAgentProgress) => void,
): Promise<TaskNode> {
  return new Promise<TaskNode>((resolve, reject) => {
    let settled = false
    let eventSource: EventSource | null = null
    let pollTimer: number | null = null
    let stallTimer: number | null = null
    let timeoutTimer: number | null = null
    let lastProgressKey = ''
    let polling = false

    const cleanup = () => {
      if (eventSource) {
        eventSource.close()
        eventSource = null
      }
      if (pollTimer !== null) window.clearTimeout(pollTimer)
      if (stallTimer !== null) window.clearTimeout(stallTimer)
      if (timeoutTimer !== null) window.clearTimeout(timeoutTimer)
      pollTimer = null
      stallTimer = null
      timeoutTimer = null
    }
    const succeed = (node: TaskNode) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(node)
    }
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const reportProgress = (status: 'queued' | 'running', detail?: string) => {
      const key = `${status}:${detail ?? ''}`
      if (key === lastProgressKey) return
      lastProgressKey = key
      onProgress?.({ status, ...(detail ? { detail } : {}) })
    }
    const inspect = (state: ForestState) => {
      if (settled) return
      const node = state.nodes.find((item) => item.id === nodeId)
      if (!node) return
      if (node.status === 'queued' || node.status === 'running') {
        const activity = node.activity?.[node.activity.length - 1]
        reportProgress(node.status, activity?.detail || activity?.name || '')
        return
      }
      if (node.status === 'done') {
        succeed(node)
        return
      }
      if (node.status === 'error' || node.status === 'cancelled') {
        fail(new UiLabAgentError(node.error || 'Agent 未能完成 Board 更新，请重试。'))
      }
    }
    const pollState = async () => {
      if (settled) return
      polling = true
      try {
        const state = await fetchJson<ForestState>('/api/state')
        inspect(state)
      } catch {
        // Keep trying until the overall timeout; the server may be restarting.
      } finally {
        polling = false
      }
      if (!settled) pollTimer = window.setTimeout(() => void pollState(), AGENT_POLL_INTERVAL_MS)
    }
    const startPolling = () => {
      if (settled || polling || pollTimer !== null) return
      pollTimer = window.setTimeout(() => void pollState(), 500)
    }

    if (typeof EventSource !== 'undefined') {
      try {
        eventSource = new EventSource('/api/events')
        eventSource.addEventListener('state', (event) => {
          try {
            inspect(JSON.parse((event as MessageEvent).data) as ForestState)
          } catch {
            // Ignore a malformed snapshot; the next state event or poll will win.
          }
        })
        eventSource.onerror = () => startPolling()
      } catch {
        startPolling()
      }
    } else {
      startPolling()
    }
    stallTimer = window.setTimeout(() => startPolling(), AGENT_SSE_STALL_MS)
    timeoutTimer = window.setTimeout(() => {
      fail(new UiLabAgentError('等待 Agent 更新 Board 超时（3 分钟）。可以稍后重试。'))
    }, AGENT_WAIT_TIMEOUT_MS)
  })
}

/**
 * Ask the Magic Hand agent to place, remove or recompose components on a
 * UILab board. Each board owns one Magic Hand tree/session, created lazily.
 */
export async function modifyUiLabWithAgent(
  board: UiLabBoard,
  instruction: string,
  catalog: UiCatalog,
  options: {
    onProgress?: (progress: UiLabAgentProgress) => void
    onSessionCreated?: (sessionId: string) => void
  } = {},
): Promise<UiLabAgentSuccess> {
  const trimmed = instruction.trim()
  if (!trimmed) throw new UiLabAgentError('请输入想让 Agent 如何整理这个 Board。')
  let prompt: string
  try {
    prompt = buildUiLabAgentPrompt(board, catalog, trimmed)
  } catch (error) {
    throw new UiLabAgentError(error instanceof Error ? error.message : String(error))
  }
  const { node, sessionId } = await createUiLabTask(board, prompt, options.onSessionCreated)
  const initialStatus = node.status === 'running' ? 'running' : 'queued'
  options.onProgress?.({ status: initialStatus })
  const finished = await waitForUiLabTask(node.id, options.onProgress)
  if (finished.status !== 'done') {
    throw new UiLabAgentError(finished.error || 'Agent 未能完成 Board 更新，请重试。')
  }
  const parsed = parseUiLabAgentReply(finished.result || '')
  if (!parsed) {
    throw new UiLabAgentError(
      'Agent 完成了任务，但没有返回可解析的 UILab JSON（需要 fenced magic-uilab 块）。请重试。',
    )
  }
  const summary = finished.outcome || finished.summary || parsed.summary || '已更新 Board'
  let applied
  try {
    applied = applyUiLabAgentReply(board, parsed, catalog, { prompt: trimmed, summary })
  } catch (error) {
    throw new UiLabAgentError(error instanceof Error ? error.message : String(error))
  }
  return {
    board: { ...applied.board, sessionId },
    summary,
    sessionId,
  }
}
