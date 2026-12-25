import {
  memo,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import type { DrawBoard } from '../boards'
import { modifyGraphWithAgent } from '../graph-agent'

interface DrawGraphComposerProps {
  open: boolean
  boards: DrawBoard[]
  activeBoard: DrawBoard
  onSelectBoard: (boardId: string) => void
  onCreateBoard: () => void
  onResetBoard: (boardId: string) => void
  onBoardUpdated: (board: DrawBoard) => void
  onBoardSession: (boardId: string, sessionId: string) => void
}

type AgentStatus = 'queued' | 'running' | 'done' | 'error'

interface AgentRunState {
  status: AgentStatus
  detail?: string
  message?: string
  prompt?: string
}

const SparkIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 20 20" aria-hidden="true">
    <path d="M10 2.8l1.7 4.4 4.5 1.6-4.5 1.7L10 15l-1.7-4.5L3.8 8.8l4.5-1.6L10 2.8Z" />
    <path d="M15.6 12.5l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7.7-1.9Z" />
  </svg>
)

const PlusIcon = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M10 4v12M4 10h12" />
  </svg>
)

const ArrowUpIcon = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M10 15V4.6M5.5 9.2 10 4.6l4.5 4.6" />
  </svg>
)

function graphCounts(board: DrawBoard): { nodes: number; edges: number } {
  let nodes = 0
  let edges = 0
  for (const graph of Object.values(board.graphs)) {
    nodes += graph.nodes.length
    edges += graph.edges.length
  }
  return { nodes, edges }
}

/**
 * Magic Hand-style prompt space pinned to the bottom of /draw. One Magic Hand
 * tree backs each graph board (like "New tree" in Magic Hand), and prompts ask
 * the agent to create cards/edges or rewrite the whole graph JSON.
 */
export const DrawGraphComposer = memo(function DrawGraphComposer({
  open,
  boards,
  activeBoard,
  onSelectBoard,
  onCreateBoard,
  onResetBoard,
  onBoardUpdated,
  onBoardSession,
}: DrawGraphComposerProps) {
  const [prompts, setPrompts] = useState<Record<string, string>>({})
  const [agentRuns, setAgentRuns] = useState<Record<string, AgentRunState>>({})
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const boardId = activeBoard.id
  const prompt = prompts[boardId] ?? ''
  const run = agentRuns[boardId]
  const running = run?.status === 'queued' || run?.status === 'running'
  const counts = graphCounts(activeBoard)
  const activeGraph = activeBoard.graphs[activeBoard.startGraph]
  const isEmptyGraph = counts.nodes === 0
  const builtinModified = activeBoard.builtin === true && activeBoard.revision > 1

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.style.height = 'auto'
    input.style.height = `${Math.min(input.scrollHeight, 128)}px`
  }, [prompt, boardId, open])

  useEffect(() => {
    // Creating a new graph behaves like Magic Hand's "New tree": focus its
    // first prompt as soon as the empty graph appears.
    if (!open || !isEmptyGraph) return
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open, boardId, isEmptyGraph])

  const updatePrompt = (value: string) => {
    setPrompts((current) => ({ ...current, [boardId]: value }))
  }

  const submitPrompt = async () => {
    if (running) return
    const targetBoard = activeBoard
    const instruction = prompt.trim()
    if (!instruction) return
    const targetId = targetBoard.id
    setAgentRuns((current) => ({
      ...current,
      [targetId]: { status: 'queued', prompt: instruction },
    }))
    try {
      const result = await modifyGraphWithAgent(targetBoard, instruction, {
        onProgress: (progress) => {
          setAgentRuns((current) => ({
            ...current,
            [targetId]: {
              ...(current[targetId] ?? { status: progress.status }),
              status: progress.status,
              detail: progress.detail,
              prompt: instruction,
            },
          }))
        },
        onSessionCreated: (sessionId) => onBoardSession(targetId, sessionId),
      })
      onBoardUpdated(result.board)
      setAgentRuns((current) => ({
        ...current,
        [targetId]: { status: 'done', message: result.summary, prompt: instruction },
      }))
      setPrompts((current) => {
        if (!(targetId in current)) return current
        const next = { ...current }
        delete next[targetId]
        return next
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setAgentRuns((current) => ({
        ...current,
        [targetId]: { status: 'error', message, prompt: instruction },
      }))
    }
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submitPrompt()
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    void submitPrompt()
  }

  const resetBuiltin = () => {
    if (
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function' &&
      !window.confirm('恢复默认图表？对默认图表的所有 prompt 修改将被还原。')
    ) {
      return
    }
    const targetId = activeBoard.id
    setAgentRuns((current) => {
      if (!(targetId in current)) return current
      const next = { ...current }
      delete next[targetId]
      return next
    })
    onResetBoard(targetId)
  }

  let statusContent
  if (run?.status === 'queued' || run?.status === 'running') {
    statusContent = (
      <div className="draw-graph-agent__row is-live">
        <span className="draw-graph-agent__pulse" aria-hidden="true" />
        <span className="draw-graph-agent__text">
          {run.status === 'queued' ? 'Agent 已排队…' : 'Agent 正在编辑图表…'}
        </span>
        {run.detail && (
          <span className="draw-graph-agent__detail" title={run.detail}>
            {run.detail}
          </span>
        )}
      </div>
    )
  } else if (run?.status === 'error') {
    statusContent = (
      <div className="draw-graph-agent__row is-error" role="alert">
        <span className="draw-graph-agent__text">Agent 编辑失败：{run.message}</span>
      </div>
    )
  } else if (run?.status === 'done') {
    statusContent = (
      <div className="draw-graph-agent__row is-done">
        <span className="draw-graph-agent__check" aria-hidden="true">✓</span>
        <span className="draw-graph-agent__text">
          已更新图表至 v{activeBoard.revision}
          {run.message ? ` · ${run.message}` : ''}
        </span>
      </div>
    )
  } else if (activeBoard.lastAgent) {
    statusContent = (
      <div className="draw-graph-agent__row is-idle">
        <span className="draw-graph-agent__label">上次 Agent</span>
        <span className="draw-graph-agent__text" title={activeBoard.lastAgent.summary}>
          {activeBoard.lastAgent.summary}
        </span>
      </div>
    )
  } else {
    statusContent = (
      <div className="draw-graph-agent__row is-idle">
        <span className="draw-graph-agent__text">
          {isEmptyGraph
            ? '在下面描述你想创建的图表，Agent 会生成卡片与连线；也可以点 + 新建另一张图表。'
            : '用 prompt 让 Agent 修改当前图表：新增、重命名、移动、连线或删除卡片。'}
        </span>
      </div>
    )
  }

  return (
    <div
      id="draw-graph-composer"
      className={`draw-graph-composer-wrap${open ? ' is-open' : ''}`}
      hidden={!open}
    >
      <div className="draw-graph-agent" aria-label="Agent 图表编辑">
        <div className="draw-graph-agent__status" role="status" aria-live="polite">
          {statusContent}
        </div>
        <form
          className={`composer draw-graph-prompt${prompt ? ' is-expanded' : ''}`}
          onSubmit={onSubmit}
        >
          <div className="composer__refs">
            <span
              className="composer-ref draw-graph-switch"
              title="每张图表对应一个 Magic Hand tree（图表 · 标题），切换图表即切换编辑上下文"
            >
              <span className="composer-ref__open draw-graph-switch__inner">
                <SparkIcon className="draw-graph-switch__icon" />
                <select
                  className="draw-graph-picker"
                  value={activeBoard.id}
                  onChange={(event) => onSelectBoard(event.target.value)}
                  aria-label="切换图表"
                >
                  {boards.map((board) => (
                    <option key={board.id} value={board.id}>
                      {board.builtin ? `${board.title}（默认）` : board.title}
                      {board.revision > 1 ? ` · v${board.revision}` : ''}
                    </option>
                  ))}
                </select>
              </span>
            </span>
            <span className="draw-graph-agent__meta">
              {counts.nodes} 张卡片 · {counts.edges} 条连线
              {activeGraph ? ` · ${activeGraph.title}` : ''}
              {builtinModified ? ' · 已修改' : ''}
            </span>
            {builtinModified && (
              <button
                type="button"
                className="draw-graph-reset"
                onClick={resetBuiltin}
                title="恢复默认图表内容"
              >
                恢复默认
              </button>
            )}
            <span className="draw-graph-prompt__hint">Enter 发送 · Shift+Enter 换行</span>
          </div>
          <div className="composer__row">
            <button
              type="button"
              className="composer__plus draw-graph-new"
              onClick={() => {
                onCreateBoard()
                requestAnimationFrame(() => inputRef.current?.focus())
              }}
              aria-label="新建图表"
              title="新建图表（像 Magic Hand 新建 tree 一样）"
            >
              <PlusIcon />
            </button>
            <div className="composer__input-wrap">
              <textarea
                ref={inputRef}
                className="composer__input draw-graph-prompt__input"
                rows={1}
                value={prompt}
                onChange={(event) => updatePrompt(event.target.value)}
                onKeyDown={onKeyDown}
                placeholder={
                  running
                    ? 'Agent 正在编辑图表…'
                    : isEmptyGraph
                      ? '描述你想创建的图表，例如：创建一个 SEO 内容生产流程，从选词到发布 5 步…'
                      : '告诉 Agent 如何修改这个图表，例如：在 Brief 后面加一张「合规检查」卡片并连线…'
                }
                aria-label="用 prompt 编辑图表"
                disabled={running}
                maxLength={4000}
                spellCheck={false}
              />
            </div>
            <button
              type="submit"
              className={`composer__send${running ? ' is-loading' : ''}`}
              disabled={running || !prompt.trim()}
              aria-label="发送给 Agent 编辑图表"
              title="发送给 Agent 编辑图表"
            >
              <ArrowUpIcon />
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
)
