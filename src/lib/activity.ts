import type { TaskActivity, TaskNode, TodoStatus } from '../../shared/types'
import { stripMarkdown } from '../../shared/title'

export interface ActivitySummary {
  /** Short, human-readable description of what the agent is doing. */
  action: string
  /** Optional object of the action (file name, URL host, search term…). */
  target?: string
}

export interface ActivityTrailItem extends ActivitySummary {
  id: string
  at: string
}

export interface TaskProgress {
  hasPlan: boolean
  total: number
  completed: number
  inProgress: number
  pending: number
  percent: number
  current: string | null
  currentStatus: TodoStatus | null
}

export interface ForestOverview {
  total: number
  done: number
  working: number
  queued: number
  failed: number
  stopped: number
  percent: number
}

const FILE_PATTERN =
  /(?:~\/|\/)?(?:[\w.@+-]+\/)*[\w.@+-]+\.(?:tsx?|jsx?|mjs|cjs|css|scss|html|json|md|py|yml|yaml|sh|astro|svg|png|jpe?g|webp|txt|log|out|csv|toml|lock)\b/i

function clipText(value: string, max = 44): string {
  const clean = value.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, Math.max(1, max - 1)).trimEnd()}…`
}

function basenameFrom(value: string | undefined): string | undefined {
  if (!value) return undefined
  const clean = value.trim().replace(/^['"`]|['"`]$/g, '')
  if (!clean || clean === '.' || clean === '..') return undefined
  const parts = clean.split(/[\\/]/).filter(Boolean)
  const base = parts.at(-1)
  return base ? clipText(base, 44) : undefined
}

function parseArgs(detail: string | undefined): Record<string, unknown> | null {
  if (!detail) return null
  const trimmed = detail.trim()
  if (!trimmed.startsWith('{')) return null
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // Older activity entries may hold clipped, invalid JSON. Ignore it.
  }
  return null
}

function firstString(args: Record<string, unknown> | null, keys: string[]): string | undefined {
  if (!args) return undefined
  for (const key of keys) {
    const value = args[key]
    if (typeof value === 'string' && value.trim()) return value
  }
  return undefined
}

function commandFile(command: string, depth = 0): string | undefined {
  if (depth > 4) return undefined
  const match = FILE_PATTERN.exec(command)
  if (!match || match.index === undefined) return undefined
  const candidate = match[0]
  if (candidate.includes('node_modules')) {
    return commandFile(command.slice(match.index + candidate.length), depth + 1)
  }
  return basenameFrom(candidate)
}

function hostnameFrom(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  try {
    const url = new URL(value.trim())
    return url.host || undefined
  } catch {
    return undefined
  }
}

function prettifyName(name: string): string {
  const clean = name
    .replace(/^.*[/.]/, '')
    .replace(/[_-]+/g, ' ')
    .trim()
  if (!clean) return 'Working'
  return `${clean.charAt(0).toUpperCase()}${clean.slice(1)}`
}

function isIgnoredRedirect(destination: string): boolean {
  const clean = destination.trim()
  if (!clean) return true
  return (
    clean === '-' ||
    clean.startsWith('&') ||
    clean.startsWith('/dev/') ||
    clean === 'nul' ||
    clean === 'NUL'
  )
}

function scriptTarget(command: string): string | undefined {
  const match = command.match(
    /(?:^|[;&|(]\s*|\s)(?:python3?|node|tsx|ts-node|bun|deno|ruby|perl)\s+['"]?([^\s'"&|;]+)/i,
  )
  const candidate = match?.[1]
  if (!candidate || candidate.startsWith('-')) return undefined
  return basenameFrom(candidate)
}

function summarizeShell(detail: string): ActivitySummary {
  const command = detail.trim()
  if (!command) return { action: 'Running a command' }
  const file = commandFile(command)
  const has = (pattern: RegExp) => pattern.test(command)

  const writeMatch = command.match(
    /\b(?:cat|printf|echo|tee)\b[^\n;&|]*?>{1,2}\s*['"]?([^\s'";&]+)/i,
  )
  if (writeMatch && !isIgnoredRedirect(writeMatch[1])) {
    return { action: 'Writing', target: basenameFrom(writeMatch[1]) }
  }
  const browserRun =
    has(/(?:^|[;&|(]\s*|\s)(?:npx\s+)?playwright\s+(?:test|screenshot|codegen|open)\b/i) ||
    has(/\brequire\(['"](?:playwright|puppeteer)['"]\)|\bfrom\s+['"](?:playwright|puppeteer)['"]/) ||
    has(/(?:^|[;&|(]\s*|\s)(?:chromium|google-chrome|chrome)\b[^\n]*--headless/i)
  if (browserRun) {
    return { action: 'Checking the app in a browser', target: file }
  }
  if (
    has(
      /\b(vitest|jest|pytest|npm\s+(run\s+)?test|pnpm\s+(run\s+)?test|yarn\s+test|node\s+--test)\b/i,
    )
  ) {
    return { action: 'Running tests' }
  }
  if (has(/\b(tsc\b[^\n]*--noEmit|typecheck)\b/i)) {
    return { action: 'Type-checking the code' }
  }
  if (has(/\b(npm\s+run\s+build|pnpm\s+(run\s+)?build|yarn\s+build|vite\s+build)\b/i)) {
    return { action: 'Building the app' }
  }
  if (has(/\b(curl|wget)\b/i)) {
    const url = command.match(/https?:\/\/[^\s'"]+/)
    return {
      action: 'Checking a web endpoint',
      target: url ? hostnameFrom(url[0]) : undefined,
    }
  }
  if (has(/\bgit\s+(status|diff|log|show|branch|rev-parse|remote|stash)\b/i)) {
    return { action: 'Reviewing git changes' }
  }
  if (has(/\b(pm2|ps\s+aux|ss\s+-|netstat|lsof|systemctl|service\s+\w+\s+status)\b/i)) {
    return { action: 'Checking running services' }
  }
  if (has(/(?:^|[;&|(]\s*|\s)(?:python3?|node|tsx|ts-node|bun|deno|ruby|perl)\s+/i)) {
    return { action: 'Running a script', target: scriptTarget(command) }
  }
  if (has(/(?:^|[;&|(]\s*|\s)(?:kill|pkill|killall)\s+/i)) {
    return { action: 'Stopping a background process' }
  }
  if (has(/\b(grep|rg|ripgrep|findstr|ag)\b/i)) {
    return { action: 'Searching the code', target: file }
  }
  if (has(/\b(ls|find|tree|du|stat|pwd)\b/i)) {
    return { action: 'Listing project files' }
  }
  if (has(/\b(sed|head|tail|less|more|nl|wc|awk|cat)\b/i)) {
    return { action: 'Reading', target: file }
  }
  if (has(/\b(rm|mv|cp|mkdir|touch|chmod)\b/i)) {
    return { action: 'Updating project files', target: file }
  }
  if (has(/\b(npm|pnpm|yarn|npx)\b/i)) {
    return { action: 'Running a project command', target: file }
  }
  return { action: 'Running a command', target: file }
}

function summarizeTool(entry: TaskActivity): ActivitySummary {
  const name = entry.name.toLowerCase()
  const detail = entry.detail?.trim() ?? ''
  const args = parseArgs(detail)

  switch (name) {
    case 'bash':
    case 'shell':
    case 'exec':
    case 'terminal':
    case 'run_command':
      return summarizeShell(detail)
    case 'read':
    case 'read_file':
    case 'view':
      return { action: 'Reading', target: basenameFrom(detail) }
    case 'write':
    case 'write_file':
      return { action: 'Writing', target: basenameFrom(detail) }
    case 'edit':
    case 'edit_file':
    case 'multi_edit':
      return { action: 'Editing', target: basenameFrom(detail) }
    case 'read_image':
    case 'view_image':
      return { action: 'Reviewing screenshot', target: basenameFrom(detail) }
    case 'glob': {
      const pattern = firstString(args, ['pattern', 'glob'])
      return { action: 'Finding files', target: pattern ? clipText(pattern, 36) : undefined }
    }
    case 'grep': {
      const pattern = firstString(args, ['pattern', 'query', 'text'])
      if (pattern) return { action: 'Searching for', target: clipText(pattern, 36) }
      return { action: 'Searching the code' }
    }
    case 'web_search':
    case 'search': {
      const queries = args?.queries
      const firstQuery = Array.isArray(queries)
        ? queries.find((item): item is string => typeof item === 'string')
        : firstString(args, ['query'])
      return { action: 'Searching the web', target: firstQuery ? clipText(firstQuery, 36) : undefined }
    }
    case 'web_fetch':
    case 'fetch': {
      const url = firstString(args, ['url'])
      return { action: 'Reading a web page', target: url ? hostnameFrom(url) : undefined }
    }
    case 'present': {
      const files = Array.isArray(args?.files) ? args.files : []
      const names = files
        .map((file) =>
          file && typeof file === 'object'
            ? basenameFrom((file as Record<string, unknown>).path as string | undefined)
            : undefined,
        )
        .filter((item): item is string => Boolean(item))
      return {
        action: 'Sharing',
        target: names.length ? clipText(names.slice(0, 2).join(', '), 44) : undefined,
      }
    }
    case 'ask_user_question': {
      const questions = Array.isArray(args?.questions) ? args.questions : []
      const first = questions[0]
      const label =
        first && typeof first === 'object'
          ? firstString(first as Record<string, unknown>, ['header', 'question'])
          : undefined
      return {
        action: 'Waiting for your answer',
        target: label ? clipText(stripMarkdown(label), 32) : undefined,
      }
    }
    case 'todo_write':
    case 'todo/write':
      return { action: 'Updating the plan' }
    default: {
      const explicitPath = firstString(args, ['path', 'file_path', 'filePath', 'url'])
      const target = basenameFrom(explicitPath) ?? commandFile(detail)
      return { action: prettifyName(entry.name), target }
    }
  }
}

function summarizeStep(entry: TaskActivity): ActivitySummary {
  const name = entry.name.toLowerCase()
  const detail = entry.detail?.trim() ?? ''
  switch (name) {
    case 'runtime':
    case 'start':
      return { action: 'Starting the task' }
    case 'todo/write':
    case 'todo_write':
      return { action: 'Updating the plan' }
    case 'reasoning':
      return { action: 'Thinking' }
    case 'assistant/message': {
      const target = detail ? clipText(stripMarkdown(detail), 44) : undefined
      return { action: 'Writing the response', ...(target ? { target } : {}) }
    }
    case 'user/message':
      return { action: 'Reading your message' }
    case 'approval/request':
      return { action: 'Waiting for your approval' }
    default: {
      const target =
        detail && !detail.startsWith('{') ? clipText(stripMarkdown(detail), 44) : undefined
      return { action: prettifyName(entry.name), target }
    }
  }
}

/**
 * Turn a raw runtime event (often a shell command) into a short, readable
 * action so the Activity panel explains intent instead of dumping tool cmds.
 */
export function describeActivity(entry: TaskActivity): ActivitySummary {
  if (entry.kind === 'tool') return summarizeTool(entry)
  return summarizeStep(entry)
}

export function activityLabel(summary: ActivitySummary): string {
  return summary.target ? `${summary.action} · ${summary.target}` : summary.action
}


/**
 * Most recent readable steps, newest first. Consecutive duplicates (for
 * example repeated browser probes) collapse to one entry.
 */
export function activityTrail(
  activity: TaskActivity[],
  options: { limit?: number; excludeLatest?: boolean } = {},
): ActivityTrailItem[] {
  const limit = Math.max(0, options.limit ?? 3)
  if (limit === 0) return []
  const source = [...activity].reverse()
  const trail: ActivityTrailItem[] = []
  let previousKey = ''
  let skippedLatest = options.excludeLatest === false
  for (const entry of source) {
    const summary = describeActivity(entry)
    const key = `${summary.action}|${summary.target ?? ''}`
    if (key === previousKey) continue
    previousKey = key
    if (!skippedLatest) {
      skippedLatest = true
      continue
    }
    trail.push({ id: entry.id, at: entry.at, ...summary })
    if (trail.length >= limit) break
  }
  return trail
}

/**
 * Plan progress when the agent published todos; otherwise an explicit empty
 * plan so callers can fall back to the readable activity trail.
 */
export function taskProgress(node: TaskNode): TaskProgress {
  const total = node.todos.length
  let completed = 0
  let inProgress = 0
  let pending = 0
  let current: string | null = null
  let currentStatus: TodoStatus | null = null
  for (const todo of node.todos) {
    if (todo.status === 'completed') completed += 1
    else if (todo.status === 'in_progress') {
      inProgress += 1
      if (current === null) {
        current = todo.content
        currentStatus = todo.status
      }
    } else {
      pending += 1
    }
  }
  if (current === null) {
    const next = node.todos.find((todo) => todo.status === 'pending')
    if (next) {
      current = next.content
      currentStatus = next.status
    }
  }
  return {
    hasPlan: total > 0,
    total,
    completed,
    inProgress,
    pending,
    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
    current,
    currentStatus,
  }
}

export function forestOverview(nodes: TaskNode[]): ForestOverview {
  const overview: ForestOverview = {
    total: nodes.length,
    done: 0,
    working: 0,
    queued: 0,
    failed: 0,
    stopped: 0,
    percent: 0,
  }
  for (const node of nodes) {
    switch (node.status) {
      case 'running':
        overview.working += 1
        break
      case 'queued':
        overview.queued += 1
        break
      case 'done':
        overview.done += 1
        break
      case 'error':
        overview.failed += 1
        break
      case 'cancelled':
        overview.stopped += 1
        break
    }
  }
  overview.percent = overview.total > 0 ? Math.round((overview.done / overview.total) * 100) : 0
  return overview
}

/** Percentage width for one segment of the overall progress bar. */
export function overviewSegmentPercent(overview: ForestOverview, count: number): string {
  if (overview.total <= 0 || count <= 0) return '0%'
  return `${(count / overview.total) * 100}%`
}
