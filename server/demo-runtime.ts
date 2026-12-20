import type { TaskActivity, TaskNode, TodoItem } from '../shared/types'
import { clip } from '../shared/title'
import type { ForestStore } from './store'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class DemoRuntime {
  private timers = new Set<NodeJS.Timeout>()
  private disposed = false

  constructor(private readonly store: ForestStore) {}

  private later(ms: number, fn: () => void): void {
    if (this.disposed) return
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      if (!this.disposed) fn()
    }, ms)
    this.timers.add(timer)
  }

  run(node: TaskNode, inherited: boolean, previousTitle: string | null): void {
    const step = (label: string, detail?: string): TaskActivity => ({
      id: `demo-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      kind: 'step',
      name: label,
      detail,
      at: new Date().toISOString(),
    })

    const todoState = (states: TodoItem['status'][]): TodoItem[] =>
      ['读取任务与上下文', '组织这一轮的执行计划', '撰写结果并回传'].map((content, index) => ({
        content,
        status: states[index] ?? 'pending',
      }))

    this.later(180, () => {
      if (this.store.nodeById(node.id)?.status !== 'queued') return
      this.store.updateNode(node.id, {
        status: 'running',
        startedAt: new Date().toISOString(),
        todos: todoState(['in_progress', 'pending', 'pending']),
        activity: [step('runtime', 'Demo task admitted')],
      })
    })

    this.later(820, () => {
      if (this.store.nodeById(node.id)?.status !== 'running') return
      this.store.updateNode(node.id, {
        todos: todoState(['completed', 'in_progress', 'pending']),
        activity: [
          ...(this.store.nodeById(node.id)?.activity ?? []),
          step('todo/write', 'Planning step started'),
        ],
      })
    })

    this.later(1_700, () => {
      if (this.store.nodeById(node.id)?.status !== 'running') return
      this.store.updateNode(node.id, {
        todos: todoState(['completed', 'completed', 'in_progress']),
        activity: [
          ...(this.store.nodeById(node.id)?.activity ?? []),
          step('assistant/message', 'Composing the response'),
        ],
      })
    })

    this.later(2_900, () => {
      const current = this.store.nodeById(node.id)
      if (!current || current.status !== 'running') return
      this.store.updateNode(node.id, {
        status: 'done',
        finishReason: 'completed',
        dshMessageId: `demo-${node.id}`,
        todos: todoState(['completed', 'completed', 'completed']),
        result: this.resultText(current, inherited, previousTitle),
        activity: [
          ...current.activity,
          step('turn/end', 'completed'),
        ],
      })
    })
  }

  private resultText(node: TaskNode, inherited: boolean, previousTitle: string | null): string {
    return [
      'Demo runtime — 这是本地模拟输出，没有调用模型。',
      '',
      `任务：${clip(node.prompt, 220)}`,
      '',
      inherited
        ? `上下文：继承自上一节点「${previousTitle ?? '上一个任务'}」，在真实 runtime 中会复用同一个 DSH session。`
        : '上下文：这是一棵新树的根，映射到一个独立的 DSH session。',
      '',
      '真实接入后，这里会出现 assistant 的文本结果；执行中的步骤会进入下方的 todo 轨道，工具调用会记录在 activity 列表里。',
    ].join('\n')
  }

  dispose(): void {
    this.disposed = true
    for (const timer of this.timers) clearTimeout(timer)
    this.timers.clear()
  }

  async runNow(node: TaskNode, inherited: boolean, previousTitle: string | null): Promise<void> {
    // Kept as a helper for tests that want to wait for completion.
    this.run(node, inherited, previousTitle)
    const start = Date.now()
    while (Date.now() - start < 5_000) {
      const current = this.store.nodeById(node.id)
      if (current && (current.status === 'done' || current.status === 'error')) return
      await sleep(50)
    }
  }
}
