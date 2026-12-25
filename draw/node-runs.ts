/** /draw node RUN support: tree binding, task creation and live run snapshots. */

import type {
  CreateTaskResponse,
  ForestState,
  TaskNode,
  TaskStatus,
} from '../shared/types'
import type { DrawBoard } from './boards'
import type { DrawGraphDef, DrawNode } from './types'

/**
 * Every task started from a draw card opens its prompt with this sentence.
 * Tree → draw auto filing uses it to avoid adding those tasks a second time.
 */
export const DRAW_NODE_RUN_PROMPT_PREFIX = '这是来自 Magic Hand Draw 的一个节点任务。'

/** Persisted per-node RUN state keyed by `${graphId}:${nodeId}`. */
export interface DrawNodeRun {
  taskId: string
  status: TaskStatus
  detail?: string
  todosDone: number
  todosTotal: number
  startedAt: string
  updatedAt: string
  completedAt?: string | null
  error?: string | null
  outcome?: string
}

export interface DrawTreeOption {
  id: string
  title: string
  updatedAt: string
  nodeCount: number
  activeCount: number
}

/** One binding selection confirmed in the tree modal. */
export interface DrawTreeBinding {
  id: string
  name: string
}

/** User-facing failure while binding or running a draw node. */
export class DrawRunError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DrawRunError'
  }
}

export const DRAW_RUN_ACTIVE_STATUSES: ReadonlySet<TaskStatus> = new Set([
  'queued',
  'running',
])

const RUN_DETAIL_MAX = 240
const RUN_PROMPT_MAX = 6000

export function nodeRunKey(graphId: string, nodeId: string): string {
  return `${graphId}:${nodeId}`
}

export function splitNodeRunKey(key: string): { graphId: string; nodeId: string } | null {
  const index = key.indexOf(':')
  if (index <= 0 || index === key.length - 1) return null
  return { graphId: key.slice(0, index), nodeId: key.slice(index + 1) }
}

export function isDrawRunActive(status: TaskStatus | undefined): boolean {
  return Boolean(status && DRAW_RUN_ACTIVE_STATUSES.has(status))
}

export function drawRunStatusLabel(status: TaskStatus): string {
  switch (status) {
    case 'queued':
      return '排队中'
    case 'running':
      return '运行中'
    case 'done':
      return '已完成'
    case 'error':
      return '运行失败'
    case 'cancelled':
      return '已停止'
    default:
      return status
  }
}

/** Completed todo ratio, or null when the task has no todo checklist yet. */
export function drawRunProgressPercent(run: DrawNodeRun): number | null {
  if (run.status === 'done') return 100
  if (run.todosTotal <= 0) return null
  const ratio = Math.round((run.todosDone / run.todosTotal) * 100)
  return Math.max(0, Math.min(100, ratio))
}

function latestActivityDetail(task: TaskNode): string {
  const activity = task.activity ?? []
  const latest = activity[activity.length - 1]
  if (latest) {
    const detail = [latest.detail, latest.name].find((part) => typeof part === 'string' && part.trim())
    if (detail) return detail
  }
  const inProgress = task.todos?.find((todo) => todo.status === 'in_progress')
  return inProgress?.content ?? ''
}

/**
 * Build a complete, self-contained task prompt from one draw node. The prompt
 * asks the agent to execute the node's work, not to rewrite the graph JSON.
 */
export function buildNodeRunPrompt(
  board: DrawBoard,
  graphId: string,
  node: DrawNode,
): string {
  const graph: DrawGraphDef | undefined = board.graphs[graphId]
  const phase = board.phases.find((item) => item.id === node.phase)
  const lines: string[] = []
  lines.push(`${DRAW_NODE_RUN_PROMPT_PREFIX}请直接执行该节点描述的工作，而不是修改图表结构。`)
  lines.push('')
  lines.push(`图表：${board.title}`)
  lines.push(`图：${graph?.title ?? graphId}`)
  lines.push(`节点：${node.title}`)
  if (node.kicker) lines.push(`类型：${node.kicker}${node.kind ? ` (${node.kind})` : ''}`)
  lines.push(`阶段：${phase?.title ?? node.phase}${node.optional ? '（可选）' : ''}`)
  if (node.summary) {
    lines.push('')
    lines.push('节点说明：')
    lines.push(node.summary)
  }
  const listSections: Array<[string, string[] | undefined]> = [
    ['要点', node.points],
    ['输入', node.inputs],
    ['输出', node.outputs],
    ['读取', node.reads],
    ['写入', node.writes],
    ['接口', node.apis],
    ['禁止', node.forbidden],
    ['规则', node.rules],
    ['验收门槛', node.gates],
    ['失败处理', node.failures],
  ]
  for (const [label, items] of listSections) {
    if (!items || items.length === 0) continue
    lines.push('')
    lines.push(`${label}：`)
    for (const item of items) lines.push(`- ${item}`)
  }
  if (node.graph) {
    const child = board.graphs[node.graph]
    if (child) {
      lines.push('')
      lines.push(`子流程：${child.title}${child.subtitle ? ` — ${child.subtitle}` : ''}`)
      const titles = child.nodes
        .slice()
        .sort((left, right) => left.order - right.order)
        .map((item) => item.title)
        .filter(Boolean)
        .slice(0, 12)
      if (titles.length > 0) lines.push(`子流程节点：${titles.join(' → ')}`)
    }
  }
  lines.push('')
  lines.push(
    '请完成上述节点任务，并返回简明的执行结果：做了什么、关键产出/结论，以及是否存在阻塞。' +
      '不要在回复里输出 magic-graph JSON，除非任务本身明确要求修改 /draw 图表。',
  )
  return lines.join('\n').slice(0, RUN_PROMPT_MAX)
}

function clipDetail(value: string | undefined | null): string | undefined {
  const trimmed = (value ?? '').trim()
  return trimmed ? trimmed.slice(0, RUN_DETAIL_MAX) : undefined
}

/** Convert a Magic Hand task into the compact per-node state persisted in draw. */
export function drawNodeRunFromTask(
  task: TaskNode,
  previous?: Pick<DrawNodeRun, 'startedAt' | 'completedAt' | 'detail' | 'outcome'>,
): DrawNodeRun {
  const now = new Date().toISOString()
  const todos = task.todos ?? []
  const todosDone = todos.filter((todo) => todo.status === 'completed').length
  const activityDetail = latestActivityDetail(task)
  let detail: string | undefined
  if (task.status === 'running') {
    detail = clipDetail(activityDetail || previous?.detail || 'Agent 正在处理…')
  } else if (task.status === 'queued') {
    detail = clipDetail(activityDetail || '等待执行')
  } else if (task.status === 'done') {
    detail = clipDetail(task.outcome || task.summary || '任务已完成')
  } else if (task.status === 'error') {
    detail = clipDetail(task.error || '任务运行失败')
  } else if (task.status === 'cancelled') {
    detail = clipDetail(task.error || '任务已停止')
  }
  const outcome = clipDetail(task.outcome || task.summary || previous?.outcome)
  return {
    taskId: task.id,
    status: task.status,
    ...(detail ? { detail } : {}),
    todosDone,
    todosTotal: todos.length,
    startedAt: previous?.startedAt || task.startedAt || task.createdAt || now,
    updatedAt: task.updatedAt || now,
    completedAt: task.completedAt ?? previous?.completedAt ?? null,
    ...(task.error ? { error: task.error.slice(0, 500) } : {}),
    ...(outcome ? { outcome } : {}),
  }
}

export function sameDrawNodeRun(left: DrawNodeRun, right: DrawNodeRun): boolean {
  return (
    left.taskId === right.taskId &&
    left.status === right.status &&
    left.detail === right.detail &&
    left.todosDone === right.todosDone &&
    left.todosTotal === right.todosTotal &&
    left.updatedAt === right.updatedAt &&
    (left.completedAt ?? null) === (right.completedAt ?? null) &&
    (left.error ?? '') === (right.error ?? '') &&
    (left.outcome ?? '') === (right.outcome ?? '')
  )
}

function errorMessageForStatus(status: number, serverMessage: string): string {
  if (status === 401 || status === 403) {
    return '无法访问 Magic Hand API，请先在 /__gate 登录后重试。'
  }
  if (status === 503) {
    return serverMessage || 'Magic Hand Agent 当前不可用，请确认本地 DSH runtime 在线后重试。'
  }
  return serverMessage || `Magic Hand API 请求失败（HTTP ${status}）。`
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
    throw new DrawRunError('无法连接 Magic Hand API，请确认本地服务正在运行。')
  }
  let text = ''
  try {
    text = await response.text()
  } catch {
    throw new DrawRunError('读取 Magic Hand API 响应失败。')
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
    throw new DrawRunError(errorMessageForStatus(response.status, serverMessage))
  }
  if (data === null || typeof data !== 'object') {
    throw new DrawRunError('Magic Hand API 返回了无法解析的响应，请确认当前页面已登录。')
  }
  return data as T
}

/** Load bindable Magic Hand trees (active sessions) with light node counts. */
export async function fetchDrawTrees(): Promise<DrawTreeOption[]> {
  const state = await fetchJson<ForestState>('/api/state')
  const counts = new Map<string, { nodes: number; active: number }>()
  for (const node of state.nodes ?? []) {
    const entry = counts.get(node.sessionId) ?? { nodes: 0, active: 0 }
    entry.nodes += 1
    if (node.status === 'queued' || node.status === 'running') entry.active += 1
    counts.set(node.sessionId, entry)
  }
  return (state.sessions ?? [])
    .filter((session) => !session.archivedAt)
    .map((session) => ({
      id: session.id,
      title: session.title || '未命名 Tree',
      updatedAt: session.updatedAt,
      nodeCount: counts.get(session.id)?.nodes ?? 0,
      activeCount: counts.get(session.id)?.active ?? 0,
    }))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
}

/** Create and dispatch a task for one draw node in the bound tree. */
export async function createDrawNodeRunTask(
  treeId: string,
  prompt: string,
): Promise<TaskNode> {
  const reply = await fetchJson<CreateTaskResponse>('/api/tasks?light=1', {
    method: 'POST',
    body: JSON.stringify({ prompt, mode: 'inherit', sessionId: treeId }),
  })
  if (!reply.node?.id) {
    throw new DrawRunError('Magic Hand 任务创建失败：返回内容缺少节点信息。')
  }
  return reply.node
}
