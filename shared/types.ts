export type TaskStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'

export type TaskNodeKind = 'task' | 'note' | 'thought' | 'artifact'
export type TaskNodeAuthor = 'human' | 'agent'

export interface TableArtifact {
  kind: 'table'
  title: string
  columns: string[]
  rows: string[][]
}

/** A standalone link/file result node that the map can open directly. */
export interface LinkArtifact {
  kind: 'link'
  title: string
  /** External http(s) URL or a workspace file path such as /workspace/report.html. */
  url: string
  description?: string
}

export type NodeArtifact = TableArtifact | LinkArtifact

/** A file uploaded as reference material for a task or note. */
export interface ReferenceFile {
  id: string
  name: string
  /** Absolute local path the agent can read and the UI can preview. */
  path: string
  size: number
  mime: string
  uploadedAt: string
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
  /** Why the agent took this step, taken from its reasoning or active todo. */
  reason?: string
  /** Short preview of the tool result or error text, when the runtime reports it. */
  output?: string
  /** True when the tool call ended with an error. */
  failed?: boolean
  at: string
}

export interface TurnCost {
  turnId: string
  /** Model usage in USD, not an account balance or media-generation charge. */
  usd: number
}

export interface TaskNode {
  id: string
  sessionId: string
  parentId: string | null
  /** One-shot dispatch barrier, removed when the predecessor succeeds. */
  queueAfterId?: string
  /** Extra barriers for multi-writer conflicts; queueAfterId always holds the first. */
  queueAlsoAfter?: string[]
  conflictQueue?: {
    attempts: number
    reason: string
    taskIds: string[]
    /** Explicit stable Work ID for retries waiting to verify/publish edited sources. */
    publishWork?: string
    history?: { at?: string; taskIds: string[]; reason: string; checkpoint?: string }[]
  }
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
  /** Set only on slim initial client snapshots; full activity is hydrated on demand. */
  activityTruncated?: boolean
  /** Missing on state written before the map model existed; treat as `task`. */
  kind?: TaskNodeKind
  author?: TaskNodeAuthor
  /** Model-generated summaries. The raw prompt/result remain available. */
  summary?: string
  outcome?: string
  artifact?: NodeArtifact
  /** Reference files uploaded with this node's prompt. */
  references?: ReferenceFile[]
  /** Model sent with this run, independent of later Runtime selections. */
  execModel?: string
  execBadge?: { label: string; glyph: string }
  /** Settled turns for this node, including retries and continuations. */
  turnCosts?: TurnCost[]
  /** DSH session this node actually runs in. Forked nodes use a separate session. */
  execDshSessionId?: string | null
  /** True when the node runs in an inherited fork session instead of the tree's main session. */
  forked?: boolean
  /** True when the user edited the input after the last agent evaluation. */
  needsReevaluation?: boolean
  /**
   * True while a queued node should continue from preserved progress and its
   * previous execution session after a server restart instead of starting over.
   */
  resumeRequested?: boolean
  /**
   * Why a queued node is resuming: after a server restart (default) or after
   * the user explicitly stopped it. Controls the continuation prompt wording.
   */
  resumeReason?: 'restart' | 'stopped'
  /** Increments each time the same node is re-queued for a newer input. */
  inputRevision?: number
  /**
   * When the agent last responded or showed activity during a run. Used to
   * display working time and the freshness of the latest response.
   */
  lastResponseAt?: string | null
  /**
   * When the human opened this node after its latest result arrived.
   * `null` means a fresh result has not been read yet; missing means the node
   * predates read tracking (or has no result) and is treated as read.
   */
  resultReadAt?: string | null
  /** Client-only flag for a task inserted optimistically before the server confirms it. */
  optimistic?: boolean
}

export interface SessionRecord {
  id: string
  dshSessionId: string
  title: string
  createdAt: string
  updatedAt: string
  /** Set when the tree is archived. Archived trees are hidden from the active forest. */
  archivedAt?: string | null
  /**
   * "Always allow" approval rules for this tree, keyed by tool and permission
   * scope. Matching DSH approval requests are answered automatically.
   */
  autoApprovals?: string[]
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
  supportsQueue?: boolean
  /** Set only by a live handshake, never inferred from persisted chats. */
  integrationId?: string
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

/**
 * Incremental SSE update. Only changed nodes and session metadata are sent;
 * clients keep the rest of the forest by identity instead of parsing a full
 * multi-megabyte snapshot after every status change.
 */
export interface ForestStateDelta {
  revision: number
  runtime: RuntimeInfo
  sessions?: SessionRecord[]
  nodes?: TaskNode[]
  nodeOrder?: string[]
  removedNodeIds?: string[]
}

export interface CreateTaskRequest {
  prompt: string
  mode: 'inherit' | 'new' | 'queue'
  sessionId?: string | null
  references?: ReferenceFile[]
  /** Client-generated id so an optimistic card and the confirmed node share identity. */
  nodeId?: string
  /** Client-generated tree id used when mode is `new`. */
  clientSessionId?: string
}

export interface CreateTaskResponse {
  session: SessionRecord
  node: TaskNode
  /** Omitted for lightweight creation responses (`?light=1`). */
  state?: ForestState
  /** State revision for a lightweight response. */
  revision?: number
}

export interface CreateNoteRequest {
  sessionId: string
  content: string
  /** Explicit parent attachment for mind-map branches. Omit to append to the current tip. */
  parentId?: string | null
  references?: ReferenceFile[]
}

export interface CreateNoteResponse {
  node: TaskNode
  /** Omitted for lightweight mutation responses (`?light=1`). */
  state?: ForestState
  /** State revision for a lightweight response. */
  revision?: number
}

export type NodeCreateMode = 'thought' | 'agent'

export interface CreateNodeRequest {
  sessionId?: string | null
  parentId?: string | null
  content: string
  mode: NodeCreateMode
}

export interface CreateNodeResponse {
  node: TaskNode
  /** Omitted for lightweight mutation responses (`?light=1`). */
  state?: ForestState
  /** State revision for a lightweight response. */
  revision?: number
}

export interface UpdateNodeRequest {
  content: string
  /** Re-run the node with the revised input (or ask the agent about an edited thought). */
  reevaluate?: boolean
}

export interface UpdateNodeResponse {
  node: TaskNode
  /** Omitted for lightweight mutation responses (`?light=1`). */
  state?: ForestState
  /** State revision for a lightweight response. */
  revision?: number
}

export interface DeleteNodeResponse {
  removedIds: string[]
  /** Direct children that survived and were reattached to the deleted node's parent. */
  reparentedIds: string[]
  /** Omitted for lightweight mutation responses (`?light=1`). */
  state?: ForestState
  /** State revision for a lightweight response. */
  revision?: number
}

export interface SessionUpdateResponse {
  session: SessionRecord
  /** Omitted for lightweight mutation responses (`?light=1`). */
  state?: ForestState
  /** State revision for a lightweight response. */
  revision?: number
}

export interface CreateSessionRequest {
  title?: string
}

export interface CreateSessionResponse {
  session: SessionRecord
  /** Omitted for lightweight mutation responses (`?light=1`). */
  state?: ForestState
  /** State revision for a lightweight response. */
  revision?: number
}

export interface ImportSessionRequest {
  /** An adapter-specific chat id or URL. */
  chat: string
  title?: string
}

export interface ImportSessionResponse {
  session: SessionRecord
  state: ForestState
}
