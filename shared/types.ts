export type TaskStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'

export type TaskNodeKind = 'task' | 'note' | 'artifact'
export type TaskNodeAuthor = 'human' | 'agent'

export interface TableArtifact {
  kind: 'table'
  title: string
  columns: string[]
  rows: string[][]
}

export type TodoStatus = 'pending' | 'in_progress' | 'completed'

export interface TodoItem {
  content: string
  status: TodoStatus
}

export interface TaskActivity {
  id: string
  kind: 'tool' | 'step' | 'status'
  name: string
  detail?: string
  at: string
}

export interface TaskNode {
  id: string
  sessionId: string
  parentId: string | null
  title: string
  prompt: string
  status: TaskStatus
  result: string
  error: string | null
  createdAt: string
  updatedAt: string
  startedAt: string | null
  completedAt: string | null
  dshMessageId: string | null
  finishReason: string | null
  durationMs: number | null
  todos: TodoItem[]
  activity: TaskActivity[]
  /** Missing on state written before the map model existed; treat as `task`. */
  kind?: TaskNodeKind
  author?: TaskNodeAuthor
  /** Model-generated summaries. The raw prompt/result remain available. */
  summary?: string
  outcome?: string
  artifact?: TableArtifact
}

export interface SessionRecord {
  id: string
  dshSessionId: string
  title: string
  createdAt: string
  updatedAt: string
}

export interface ApprovalRequest {
  id: string
  sessionId: string
  toolName: string
  reason: string
  createdAt: string
}

export type RuntimeMode = 'live' | 'demo'

export type RuntimeStatus = 'starting' | 'ready' | 'offline' | 'error'

export interface RuntimeInfo {
  mode: RuntimeMode
  status: RuntimeStatus
  label: string
  error: string | null
  provider: string
  model: string
  cwd: string
  pendingApprovals: ApprovalRequest[]
}

export interface ForestState {
  sessions: SessionRecord[]
  nodes: TaskNode[]
  runtime: RuntimeInfo
  revision: number
}

export interface CreateTaskRequest {
  prompt: string
  mode: 'inherit' | 'new'
  sessionId?: string | null
}

export interface CreateTaskResponse {
  session: SessionRecord
  node: TaskNode
  state: ForestState
}

export interface CreateNoteRequest {
  sessionId: string
  content: string
}

export interface CreateNoteResponse {
  node: TaskNode
  state: ForestState
}
