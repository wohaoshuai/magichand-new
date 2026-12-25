/**
 * Tree → draw todo capture.
 *
 * When a board is bound to a Magic Hand tree and carries P0/P1/P2 phases
 * (e.g. 「UILab · P0–P2 Todo 建议」), tasks created in that tree are filed
 * into the matching priority graph automatically. The board keeps an
 * `autoTodos` ledger keyed by task id so syncing is idempotent and manual
 * edits/removals of the generated cards are never undone.
 */

import type { TaskNode } from '../shared/types'
import type { AutoTodoRef, DrawBoard } from './boards'
import { normalizeGraphDocument } from './boards'
import {
  DRAW_NODE_RUN_PROMPT_PREFIX,
  drawNodeRunFromTask,
  nodeRunKey,
  type DrawNodeRun,
} from './node-runs'
import type { DrawNode } from './types'

export type TreeTodoPriority = 'p0' | 'p1' | 'p2'

export const TREE_TODO_PRIORITIES: readonly TreeTodoPriority[] = ['p0', 'p1', 'p2']

const MAX_GRAPH_NODES = 80
const MAX_TITLE = 120
const MAX_SUMMARY = 260

const P0_KEYWORDS =
  /(崩溃|丢失|阻塞|紧急|立即|马上|故障|线上|安全|泄露|无法使用|打不开|白屏|挂了|修复|回滚|crash|urgent|blocker|broken|outage|security|data loss|asap)/i
const P2_KEYWORDS =
  /(以后|后续|有空|不急|可选|长期|backlog|someday|later|optional|nice to have|future)/i

/**
 * Pick a priority for a new tree task. Explicit markers win (`P0` at the start
 * of the task or `优先级：P1`), then urgent / later keywords, then P1 default.
 */
export function classifyTreeTodoPriority(input: string): TreeTodoPriority {
  const text = input ?? ''
  const leading = /^\s*[\[(（]?p([012])[\])）]?(?![0-9a-z])(?:\s*[-–—·:：]|\s|$)/i.exec(text)
  if (leading) return `p${leading[1]}` as TreeTodoPriority
  const labelled = /(?:优先级|priority)\s*[:：]?\s*p([012])(?![0-9a-z])/i.exec(text)
  if (labelled) return `p${labelled[1]}` as TreeTodoPriority
  if (P0_KEYWORDS.test(text)) return 'p0'
  if (P2_KEYWORDS.test(text)) return 'p2'
  return 'p1'
}

/** Only boards with P0/P1/P2 phases or graphs receive auto-filed tree todos. */
export function isTreeTodoBoard(board: DrawBoard): boolean {
  const ids = new Set<string>()
  for (const phase of board.phases ?? []) ids.add(phase.id.toLowerCase())
  for (const id of Object.keys(board.graphs ?? {})) ids.add(id.toLowerCase())
  return TREE_TODO_PRIORITIES.some((priority) => ids.has(priority))
}

/** A task created in the bound tree that should become a todo card. */
export function isTreeTodoTask(node: TaskNode, treeId: string): boolean {
  if (!node || typeof node.id !== 'string' || !node.id) return false
  if (node.sessionId !== treeId) return false
  if ((node.kind ?? 'task') !== 'task') return false
  if (node.artifact) return false
  const prompt = (node.prompt ?? '').trim()
  if (!prompt) return false
  // Draw's own card RUN already has a card and a run record for this task.
  if (prompt.startsWith(DRAW_NODE_RUN_PROMPT_PREFIX)) return false
  return true
}

interface TodoTarget {
  graphId: string
  phaseId: string
}

function resolveTodoTarget(board: DrawBoard, priority: TreeTodoPriority): TodoTarget {
  const upper = priority.toUpperCase()
  const marker = new RegExp(`(?:^|[^A-Za-z0-9])${upper}(?:[^A-Za-z0-9]|$)`)
  const phase =
    board.phases.find((item) => item.id.toLowerCase() === priority) ??
    board.phases.find((item) => marker.test(`${item.label} ${item.title}`)) ??
    board.phases[0]
  const graphId =
    (board.graphs[priority] ? priority : undefined) ??
    (phase && board.graphs[phase.id] ? phase.id : undefined) ??
    Object.keys(board.graphs).find((id) => id.toLowerCase() === priority) ??
    board.startGraph
  return { graphId, phaseId: phase?.id ?? 'flow' }
}

function collapse(value: string, max: number): string {
  const text = (value ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  return text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text
}

function promptPoints(prompt: string): string[] | undefined {
  const lines = (prompt ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length <= 1 && (lines[0]?.length ?? 0) <= 280) return undefined
  return lines.slice(0, 30).map((line) => line.slice(0, 320))
}

function uniqueTodoNodeId(taskId: string, nodes: DrawNode[]): string {
  const base =
    `todo-${taskId
      .replace(/^task[_-]/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 42) || 'item'}`
  const used = new Set(nodes.map((node) => node.id))
  let id = base
  let suffix = 2
  while (used.has(id)) {
    id = `${base}-${suffix}`
    suffix += 1
  }
  return id
}

export interface SyncedTreeTodo {
  taskId: string
  graphId: string
  nodeId: string
  priority: TreeTodoPriority
}

export interface TreeTodoSyncResult {
  board: DrawBoard
  changed: boolean
  added: SyncedTreeTodo[]
}

/**
 * File any not-yet-filed task of the bound tree into the board's P0/P1/P2
 * graphs. Pure: returns the same board reference when nothing new arrived.
 */
export function syncTreeTasksToBoard(
  board: DrawBoard,
  tasks: TaskNode[],
  options: { treeId?: string; now?: string } = {},
): TreeTodoSyncResult {
  const treeId = options.treeId ?? board.boundTreeId
  if (!treeId || !isTreeTodoBoard(board)) return { board, changed: false, added: [] }
  if (!Array.isArray(tasks) || tasks.length === 0) return { board, changed: false, added: [] }

  const ledger: Record<string, AutoTodoRef> = { ...(board.autoTodos ?? {}) }
  const knownRunTaskIds = new Set<string>()
  for (const run of Object.values(board.runs ?? {})) {
    if (run?.taskId) knownRunTaskIds.add(run.taskId)
  }

  // Oldest first so generated card order follows task creation order.
  const sorted = [...tasks].sort((left, right) => {
    const byTime = (left.createdAt || '').localeCompare(right.createdAt || '')
    return byTime !== 0 ? byTime : (left.id || '').localeCompare(right.id || '')
  })

  const additions: SyncedTreeTodo[] = []
  const taskById = new Map<string, TaskNode>()
  const rawGraphs = new Map<
    string,
    { title: string; subtitle?: string; description?: string; nodes: DrawNode[]; edges: unknown[] }
  >()

  for (const task of sorted) {
    if (!task || typeof task.id !== 'string' || !task.id) continue
    if (ledger[task.id]) continue // already filed (keeps user edits / removals)
    if (!isTreeTodoTask(task, treeId)) continue
    if (knownRunTaskIds.has(task.id)) continue // already a card's RUN target
    const priority = classifyTreeTodoPriority(`${task.title ?? ''}\n${task.prompt ?? ''}`)
    const target = resolveTodoTarget(board, priority)
    const graph = board.graphs[target.graphId]
    if (!graph) continue

    let bucket = rawGraphs.get(target.graphId)
    if (!bucket) {
      if (graph.nodes.length >= MAX_GRAPH_NODES) continue
      bucket = {
        title: graph.title,
        ...(graph.subtitle ? { subtitle: graph.subtitle } : {}),
        ...(graph.description ? { description: graph.description } : {}),
        nodes: graph.nodes.map((node) => ({ ...node })),
        edges: graph.edges.map((edge) => ({ ...edge })),
      }
      rawGraphs.set(target.graphId, bucket)
    }
    if (bucket.nodes.length >= MAX_GRAPH_NODES) continue

    const nodeId = uniqueTodoNodeId(task.id, bucket.nodes)
    const maxOrder = bucket.nodes.reduce(
      (max, node) => Math.max(max, Number(node.order) || 0),
      0,
    )
    const title = collapse(task.title || task.prompt, MAX_TITLE) || '新 Todo'
    const summary = collapse(task.summary || task.outcome || task.prompt, MAX_SUMMARY)
    const points = promptPoints(task.prompt)
    // Omit col/row: normalizeGraphDocument auto-places the card in the next free cell.
    bucket.nodes.push({
      id: nodeId,
      order: maxOrder + 1,
      kicker: `${priority.toUpperCase()} · TODO`,
      phase: target.phaseId,
      title,
      summary,
      ...(points ? { points } : {}),
    } as unknown as DrawNode)

    ledger[task.id] = { graphId: target.graphId, nodeId }
    additions.push({ taskId: task.id, graphId: target.graphId, nodeId, priority })
    taskById.set(task.id, task)
  }

  if (additions.length === 0) return { board, changed: false, added: [] }

  const normalized = normalizeGraphDocument(
    {
      ...board,
      graphs: {
        ...board.graphs,
        ...Object.fromEntries(rawGraphs),
      },
    },
    board,
  )
  if (!normalized) return { board, changed: false, added: [] }

  const now = options.now ?? new Date().toISOString()
  const runs: Record<string, DrawNodeRun> = { ...(board.runs ?? {}) }
  for (const addition of additions) {
    const task = taskById.get(addition.taskId)
    if (!task) continue
    runs[nodeRunKey(addition.graphId, addition.nodeId)] = drawNodeRunFromTask(task, {
      startedAt: task.createdAt || now,
    })
  }

  const nextBoard: DrawBoard = {
    ...board,
    ...normalized,
    id: board.id,
    createdAt: board.createdAt,
    updatedAt: now,
    revision: board.revision + 1,
    autoTodos: ledger,
    ...(Object.keys(runs).length > 0 ? { runs } : {}),
  }
  return { board: nextBoard, changed: true, added: additions }
}
