import type { ForestState, SessionRecord, TaskNode, TodoItem } from '../shared/types'
import { deriveSessionTitle, deriveTaskTitle } from '../shared/title'

interface SeedTask {
  prompt: string
  result: string
  todos?: TodoItem[]
}

const DONE_TODOS: TodoItem[] = [
  { content: '读取结构并记录关键尺寸', status: 'completed' },
  { content: '还原动画参数与时间线', status: 'completed' },
  { content: '整理成可复用的基础算法', status: 'completed' },
]

function makeTasks(now: number, sessionId: string, tasks: SeedTask[]): TaskNode[] {
  let parentId: string | null = null
  return tasks.map((task, index) => {
    const createdAt = new Date(now - (tasks.length - index) * 3_600_000).toISOString()
    const completedAt = new Date(Date.parse(createdAt) + 90_000 + index * 13_000).toISOString()
    const node: TaskNode = {
      id: `seed_${sessionId}_${index}`,
      sessionId,
      parentId,
      title: deriveTaskTitle(task.prompt),
      prompt: task.prompt,
      status: 'done',
      result: task.result,
      error: null,
      createdAt,
      updatedAt: completedAt,
      startedAt: new Date(Date.parse(createdAt) + 2_000).toISOString(),
      completedAt,
      dshMessageId: null,
      finishReason: 'completed',
      durationMs: Date.parse(completedAt) - Date.parse(createdAt) - 2_000,
      todos: task.todos ?? DONE_TODOS,
      activity: [],
    }
    parentId = node.id
    return node
  })
}

/**
 * A small read-only world for the visual preview. Live mode never seeds it:
 * every card there comes from a real DSH session.
 */
export function seedDemoForest(now = Date.now()): Pick<ForestState, 'sessions' | 'nodes'> {
  const sessions: SessionRecord[] = []
  const nodes: TaskNode[] = []

  const specs: { title: string; tasks: SeedTask[] }[] = [
    {
      title: 'Archive motion',
      tasks: [
        {
          prompt: '拆解 DMCG Archive 节点树的几何结构',
          result:
            '结构分成三层：Catalog 根胶囊、当前家族的 bloom 卡片云、覆盖其上的发丝贝塞尔。家族在根节点右侧 +72px，纵向按 58px 等距展开；卡片锚点由 JS 算法在画布上分布。',
        },
        {
          prompt: '还原 bloom 进场的 spring 参数',
          result:
            'animate(p, 1, { type: "spring", stiffness: 64, damping: 15, mass: 1, delay: .26 + .024 × min(rank, 40) })\\n\\np 同时驱动卡片位置、.38–1 的缩放和 min(1, 1.6p) 的透明度；连线随 p 向来源胶囊回收。',
        },
        {
          prompt: '复刻点击卡片的开盘弹开动作',
          result:
            '从被点击卡片的屏幕矩形出发，用 .72s 的 cubic-bezier(.22, 1, .36, 1) 弹到居中的 940×559 面板；关闭时用 .46s 回到卡片矩形。画布同步 blur(34px) / opacity(.4)。',
        },
        {
          prompt: '给节点树加上输入与下一轮对话',
          result:
            '输入框默认继承当前会话最近的任务，新任务沿父节点生长；如果上下文不同，则用新树模式创建独立的 DSH session。视觉上每个 session 就是一棵树，集合起来是 forest。',
        },
        {
          prompt: '把本机 DSH 的 todo 事件映射到节点状态',
          result:
            'SDK 的 session.event 里会收到 todo/write 的完整列表。取最近一次整表替换，把它挂到当前任务；turn/end 和 session.status 一起决定节点何时从 running 变为 done。',
        },
      ],
    },
    {
      title: 'Brand field notes',
      tasks: [
        {
          prompt: '梳理 brand-design 家族的视觉语气',
          result:
            '高留白、弱对比的发丝线、只有悬停时才出现的文字说明。层级靠墨色透明度而不是更多颜色，唯一的高饱和色留给运行中的状态。',
        },
        {
          prompt: '给任务卡片设计一套程序化封面',
          result:
            '每张卡片由任务 id 派生纸色、短码、序数和几何构件。没有外部图片依赖，离线可用，同时保持档案图版式的封面质感。',
        },
        {
          prompt: '确定界面里的字体与层级',
          result:
            '界面使用 Instrument Sans 可变字体，正文 14–15px，元信息 10–12px 并增加字距；中文回退到系统 Noto Sans CJK。标题最多换行两次。',
        },
        {
          prompt: '提取胶囊与卡片的圆角比例',
          result:
            '胶囊半径 14.73px，卡片圆角约 5.06px，并尝试 corner-shape: superellipse(2)。边缘遮罩用 3.89vw 与 6.25vw 的页面底色渐变。',
        },
      ],
    },
    {
      title: 'DSH bridge',
      tasks: [
        {
          prompt: '验证本机 DSH SDK 的 initialize 握手',
          result:
            'dsh --profile sdk 通过 stdio 提供换行分隔的 JSON-RPC。initialize 携带 cwd、provider、model、reasoning effort 后返回 deepseek-harness-sdk-runtime。',
        },
        {
          prompt: '映射 session/prompt 与事件流',
          result:
            '一个 DSH session 对应一棵视觉树，每次 prompt 是一个新节点。session.event 按事件类型折叠：assistant/message 取 text 块，tool/call 记活动，todo/write 更新步骤。',
        },
        {
          prompt: '处理审批请求与中断状态',
          result:
            '示例实现了审批队列：approval/request 会暂停在界面里等待批准或拒绝。服务重启时，未完成的本地节点被标记为 interrupted，不会假装仍在运行。',
        },
      ],
    },
  ]

  for (const [index, spec] of specs.entries()) {
    const sessionNow = now - index * 2 * 86_400_000
    const sessionId = `seed_session_${index}`
    const tasks = makeTasks(sessionNow, sessionId, spec.tasks)
    const latestTask = tasks.at(-1)
    const session: SessionRecord = {
      id: sessionId,
      dshSessionId: `demo-${sessionId}`,
      title: spec.title || deriveSessionTitle(spec.tasks[0]?.prompt ?? ''),
      createdAt: new Date(sessionNow - 6 * 3_600_000).toISOString(),
      updatedAt: latestTask?.updatedAt ?? new Date(sessionNow).toISOString(),
    }
    sessions.push(session)
    nodes.push(...tasks)
  }

  return { sessions, nodes }
}
