import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { SessionRecord, TaskNode } from '../shared/types'
import { isPrintedNote } from '../shared/node-kind'
import { clip, stripMarkdown } from '../shared/title'
import { readContextCommand } from './context-command'

function kindOf(node: TaskNode): TaskNode['kind'] {
  return node.kind ?? 'task'
}

export function boardPathFor(storeDir: string, sessionId: string): string {
  return path.join(storeDir, 'boards', `${sessionId}.md`)
}

export interface BoardChat {
  turnId?: string
  id?: string
  title?: string
}

export type BoardChatMap = Record<string, BoardChat>

function nodeBlock(node: TaskNode, chats: BoardChatMap): string[] {
  const kind = kindOf(node)
  const label = isPrintedNote(node) ? 'printed note' : kind
  const lines: string[] = []
  const forkNote = node.forked ? ' · fork session' : ''
  lines.push(
    `### [${label} · ${node.status}${forkNote}] ${stripMarkdown(node.title || node.prompt || node.id)}`,
  )
  lines.push(
    `- id: \`${node.id}\` · parent: ${node.parentId ? `\`${node.parentId}\`` : 'root'} · exec: \`${node.execDshSessionId || '(pending)'}\``,
  )
  const chat = node.execDshSessionId ? chats[node.execDshSessionId] : undefined
  if (chat?.id) {
    lines.push(
      `- chat: \`${chat.id}\`${chat.title ? ` — ${clip(stripMarkdown(chat.title), 80)}` : ''}`,
    )
  }
  if (node.summary) lines.push(`- intent: ${stripMarkdown(node.summary)}`)
  if (kind === 'thought' || kind === 'note') {
    lines.push(`- content: ${stripMarkdown(node.prompt)}`)
  } else {
    lines.push(`- prompt: ${clip(stripMarkdown(node.prompt), 1200)}`)
  }
  if (node.outcome) lines.push(`- outcome: ${clip(stripMarkdown(node.outcome), 800)}`)
  if (node.queueAfterId) {
    lines.push(`- waiting for: ${[node.queueAfterId, ...(node.queueAlsoAfter ?? [])].join(', ')}`)
    if (node.conflictQueue) lines.push(`- conflict: ${stripMarkdown(node.conflictQueue.reason)}`)
  }
  if (node.conflictQueue?.publishWork && node.status !== 'done') {
    lines.push(`- pending Work publication: ${node.conflictQueue.publishWork}`)
  }
  for (const entry of node.conflictQueue?.history ?? []) {
    lines.push(`- deferred ${entry.at ?? '(legacy)'} behind ${entry.taskIds.join(', ')}: ${stripMarkdown(entry.reason)}`)
  }
  if (node.error) lines.push(`- error: ${clip(stripMarkdown(node.error), 400)}`)
  if (node.result) {
    const result = stripMarkdown(node.result.replace(/\[Result node:[^\]]*\]/g, ' '))
    if (result.trim()) {
      lines.push('- result (may be partial while running):')
      lines.push('')
      lines.push(clip(result.trim(), 3000))
      lines.push('')
    }
  }
  if (node.artifact) {
    const artifact = node.artifact
    if (artifact.kind === 'link') {
      lines.push(`- result link: ${stripMarkdown(artifact.title)} — ${artifact.url}`)
      if (artifact.description) lines.push(`  - description: ${clip(stripMarkdown(artifact.description), 240)}`)
    } else {
      lines.push(
        `- result table: ${stripMarkdown(artifact.title)} (${artifact.rows.length} × ${artifact.columns.length})`,
      )
      lines.push(`  - columns: ${artifact.columns.map((column) => stripMarkdown(column)).join(' | ')}`)
      for (const row of artifact.rows.slice(0, 12)) {
        lines.push(`  - ${row.map((cell) => clip(stripMarkdown(cell), 120)).join(' | ')}`)
      }
    }
  }
  if (node.references && node.references.length > 0) {
    lines.push('- reference files:')
    for (const ref of node.references) {
      lines.push(`  - ${stripMarkdown(ref.name)} — ${ref.path}`)
    }
  }
  const todos = node.todos.filter((todo) => todo.content)
  if (todos.length > 0) {
    lines.push('- todos:')
    for (const todo of todos) lines.push(`  - [${todo.status}] ${clip(todo.content, 200)}`)
  }
  const activity = node.activity.slice(-5)
  if (activity.length > 0) {
    lines.push('- recent activity:')
    for (const entry of activity) {
      const detail = entry.detail ? `: ${clip(stripMarkdown(entry.detail), 200)}` : ''
      const reason = entry.reason ? ` — why: ${clip(stripMarkdown(entry.reason), 160)}` : ''
      lines.push(`  - ${entry.name}${detail}${reason}`)
    }
  }
  return lines
}

/**
 * A shared Markdown snapshot of one Magic Hand tree, written under the store
 * directory so every DSH session working in the same workspace can read the
 * current statuses, partial results and sibling activity on demand instead of
 * receiving a stale prompt snapshot on every turn.
 */
export interface TreeBoardOptions {
  chatHint?: string
  chats?: BoardChatMap
  storeDir?: string
  helperPath?: string
}

export function renderTreeBoard(
  session: SessionRecord,
  nodes: TaskNode[],
  options: TreeBoardOptions = {},
): string {
  const updated = new Date().toISOString()
  const active = nodes.filter((node) => node.status === 'running' || node.status === 'queued')
  const chats = options.chats ?? {}
  const lines: string[] = [
    `# Tree board: ${stripMarkdown(session.title)}`,
    '',
    `- tree (Magic Hand session): \`${session.id}\``,
    `- main DSH session: \`${session.dshSessionId}\``,
    `- updated: ${updated}`,
    `- nodes: ${nodes.length} total, ${active.length} active`,
    '',
    'This file is refreshed whenever the tree changes. Read it to coordinate with other tasks in the same tree: it lists every node, current status, partial results while a task is still running, full outcomes, todos and recent tool activity.',
    '',
  ]
  if (options.storeDir && options.helperPath) {
    lines.push(
      'Need more than this summary? Pull only what you need:',
      `- Full node context (prompt, full result, todos, activity) via the workspace helper: \`${readContextCommand(options.storeDir, options.helperPath)}\``,
      options.chatHint ?? '- If a node lists a chat id, read that chat\'s original turns with the platform adapter when more detail is needed.',
      '',
    )
  }
  if (active.length > 0) {
    lines.push('## Active tasks right now', '')
    for (const node of active) {
      const last = node.activity.at(-1)
      const progress = last
        ? ` — working: ${last.name}${last.detail ? ` · ${clip(stripMarkdown(last.detail), 160)}` : ''}`
        : ''
      lines.push(
        `- [${kindOf(node)} · ${node.status}] ${clip(stripMarkdown(node.summary || node.title), 120)}${progress}`,
      )
      lines.push(`  - prompt: ${clip(stripMarkdown(node.prompt), 500)}`)
      const partial = clip(stripMarkdown(node.result || ''), 600)
      if (partial.trim()) lines.push(`  - partial result: ${partial}`)
    }
    lines.push('')
  }
  lines.push('## All nodes', '')
  for (const node of nodes) {
    lines.push(...nodeBlock(node, chats), '')
  }
  return `${lines.join('\n').trimEnd()}\n`
}

export interface WriteTreeBoardsOptions {
  chatHint?: string
  chats?: BoardChatMap
  helperPath?: string
}

export function writeTreeBoards(
  storeDir: string,
  sessions: SessionRecord[],
  nodes: TaskNode[],
  options: WriteTreeBoardsOptions = {},
): void {
  const dir = path.join(storeDir, 'boards')
  try {
    fs.mkdirSync(dir, { recursive: true })
    const chats = options.chats ?? {}
    for (const session of sessions) {
      if (session.archivedAt) continue
      const list = nodes.filter((node) => node.sessionId === session.id)
      const file = path.join(dir, `${session.id}.md`)
      const temp = `${file}.${process.pid}.tmp`
      fs.writeFileSync(
        temp,
        renderTreeBoard(session, list, {
          chats,
          storeDir,
          chatHint: options.chatHint,
          helperPath: options.helperPath,
        }),
      )
      fs.renameSync(temp, file)
    }
  } catch (error) {
    console.error('[magichand] could not write tree boards:', error)
  }
}


/**
 * Non-blocking variant used by the live server. Rendering stays in the Node
 * process (cheap per tree), while file writes use async I/O and the loop yields
 * between sessions so a board refresh never blocks an HTTP/SSE tick for long.
 */
/** Project only the fields renderTreeBoard reads so the worker payload stays tiny. */
function slimBoardNode(node: TaskNode): TaskNode {
  return {
    id: node.id,
    sessionId: node.sessionId,
    parentId: node.parentId,
    title: node.title,
    prompt: node.prompt,
    kind: node.kind,
    author: node.author,
    status: node.status,
    result: node.result,
    summary: node.summary,
    outcome: node.outcome,
    error: node.error,
    artifact: node.artifact,
    references: node.references,
    todos: node.todos,
    activity: node.activity.slice(-5),
    execDshSessionId: node.execDshSessionId,
    forked: node.forked,
  } as TaskNode
}

/**
 * Off-main-thread board refresh used by the live server. Sessions are
 * snapshotted on the main thread, rendered and written in a worker, and only
 * dirty trees are included. The callback receives the original node references
 * so the server's dirty-session cache stays valid.
 */
export async function writeTreeBoardsAsync(
  storeDir: string,
  sessions: SessionRecord[],
  nodes: TaskNode[],
  options: WriteTreeBoardsOptions = {},
  onWritten?: (session: SessionRecord, sessionNodes: TaskNode[]) => void,
): Promise<void> {
  const prepared = sessions
    .filter((session) => !session.archivedAt)
    .map((session) => {
      const originalNodes = nodes.filter((node) => node.sessionId === session.id)
      return {
        sessionSnapshot: { ...session },
        originalNodes,
        renderNodes: originalNodes.map(slimBoardNode),
      }
    })
  if (prepared.length === 0) return
  const byId = new Map(prepared.map((entry) => [entry.sessionSnapshot.id, entry]))
  await new Promise<void>((resolve) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./board-worker.ts', import.meta.url))
    } catch (error) {
      console.error('[magichand] could not start board worker:', error)
      resolve()
      return
    }
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      void worker.terminate()
      resolve()
    }
    worker.once('message', (reply: { ok: boolean; written?: string[]; error?: string }) => {
      if (!reply.ok) {
        console.error('[magichand] could not write tree boards:', reply.error)
      } else {
        for (const id of reply.written ?? []) {
          const entry = byId.get(id)
          if (entry) onWritten?.(entry.sessionSnapshot, entry.originalNodes)
        }
      }
      finish()
    })
    worker.once('error', (error) => {
      console.error('[magichand] board worker failed:', error)
      finish()
    })
    worker.once('exit', (code) => {
      if (!settled) {
        if (code !== 0) console.error('[magichand] board worker exited with code', code)
        finish()
      }
    })
    worker.postMessage({
      storeDir,
      sessions: prepared.map((entry) => entry.sessionSnapshot),
      nodes: prepared.flatMap((entry) => entry.renderNodes),
      options,
    })
  })
}
