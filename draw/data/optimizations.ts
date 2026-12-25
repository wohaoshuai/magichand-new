import type { DrawDocument } from '../types'

/**
 * Seeded board listing the performance work landed in Magic Hand. Info cards
 * carry plain bullet points (like a mindmap of important facts), not rigid
 * input/output contract templates; category cards drill into each direction.
 */
export const optimizationPointsDocument: DrawDocument = {
  "version": "1.1",
  "title": "性能优化清单",
  "subtitle": "Magic Hand 近期性能优化 · 6 个方向 · 点击卡片逐层下钻",
  "description": "Magic Hand 近期性能优化总览：先按提交链路、动效、输入、状态、结果和主进程分工六个方向分组，再点击进入每个方向的优化卡片及细节；主进程分工详细列出 Node 主进程保留项、已移出项与可继续移出项。",
  "startGraph": "overview",
  "phases": [
    {
      "id": "submit",
      "label": "01 · SUBMIT",
      "title": "提交链路"
    },
    {
      "id": "motion",
      "label": "02 · MOTION",
      "title": "动效与性能模式"
    },
    {
      "id": "input",
      "label": "03 · INPUT",
      "title": "输入与交互"
    },
    {
      "id": "state",
      "label": "04 · STATE",
      "title": "状态与布局"
    },
    {
      "id": "result",
      "label": "05 · RESULT",
      "title": "实测与后续"
    },
    {
      "id": "process",
      "label": "06 · PROCESS",
      "title": "主进程分工"
    }
  ],
  "graphs": {
    "overview": {
      "title": "性能优化清单",
      "subtitle": "6 个方向 · 点击卡片进入细节",
      "nodes": [
        {
          "id": "category-submit",
          "order": 1,
          "kicker": "WORKFLOW",
          "phase": "submit",
          "title": "提交链路",
          "summary": "乐观插入卡片 · 轻量创建响应 · 增量 SSE 状态同步。",
          "graph": "submit",
          "col": 0,
          "row": 0
        },
        {
          "id": "category-motion",
          "order": 2,
          "kicker": "WORKFLOW",
          "phase": "motion",
          "title": "动效与性能模式",
          "summary": "Performance 模式 · Working card 轻量动效 · 冲突暂停 · Hover 轻量反馈。",
          "graph": "motion",
          "col": 1,
          "row": 0
        },
        {
          "id": "category-input",
          "order": 3,
          "kicker": "WORKFLOW",
          "phase": "input",
          "title": "输入与交互",
          "summary": "任意文本输入暂停后台动效 · 平移手势降载 · 卡片上直接拖动画布。",
          "graph": "input",
          "col": 2,
          "row": 0
        },
        {
          "id": "category-state",
          "order": 4,
          "kicker": "WORKFLOW",
          "phase": "state",
          "title": "状态与布局",
          "summary": "共享 Live Clock · 状态身份复用 · Memo 隔离与 Bloom 统一 · Draw 画布渲染。",
          "graph": "state",
          "col": 3,
          "row": 0
        },
        {
          "id": "category-result",
          "order": 5,
          "kicker": "WORKFLOW",
          "phase": "result",
          "title": "实测与后续",
          "summary": "关键实测数据 · 待生效事项与后续服务端优化。",
          "graph": "result",
          "col": 4,
          "row": 0
        },
        {
          "id": "category-process",
          "order": 6,
          "kicker": "WORKFLOW",
          "phase": "process",
          "title": "主进程分工",
          "summary": "Node 主进程 / Worker / 异步 I/O / 浏览器 / DSH 各做什么，以及还能继续分出去什么。",
          "graph": "process",
          "col": 5,
          "row": 0
        }
      ],
      "edges": [
        {
          "from": "category-submit",
          "to": "category-motion"
        },
        {
          "from": "category-motion",
          "to": "category-input"
        },
        {
          "from": "category-input",
          "to": "category-state"
        },
        {
          "from": "category-state",
          "to": "category-result"
        },
        {
          "from": "category-result",
          "to": "category-process"
        }
      ]
    },
    "submit": {
      "title": "提交链路",
      "subtitle": "从按下 Enter 到卡片出现与状态同步",
      "nodes": [
        {
          "id": "submit-optimistic",
          "order": 1,
          "kicker": "CARD",
          "phase": "submit",
          "title": "乐观插入卡片",
          "summary": "提交瞬间本地生成 queued 卡片并定位镜头；失败自动回滚，保留输入。",
          "col": 0,
          "row": 0,
          "points": [
            "提交瞬间本地生成 queued 卡片并定位镜头，失败自动回滚并保留输入",
            "乐观节点与服务器确认节点共用同一 id，避免卡片重挂载",
            "提交到卡片出现：约 344ms → 72ms"
          ]
        },
        {
          "id": "submit-light",
          "order": 2,
          "kicker": "RESPONSE",
          "phase": "submit",
          "title": "轻量创建响应",
          "summary": "POST /api/tasks?light=1 只回传 session / node / revision；3.97MB → 670B。",
          "col": 1,
          "row": 0,
          "points": [
            "POST /api/tasks?light=1 只回传 session / node / revision",
            "创建响应 3.97MB → 670B（约 11ms），不再解析整棵森林",
            "客户端生成 nodeId / clientSessionId，服务器校验格式与唯一性",
            "旧后端仍可回退完整响应，兼容路径保留"
          ]
        },
        {
          "id": "submit-delta",
          "order": 3,
          "kicker": "SSE",
          "phase": "submit",
          "title": "增量 SSE 状态同步",
          "summary": "/api/events?delta=1 首次全量，之后只发变更节点；applyForestDelta 保持身份复用。",
          "col": 2,
          "row": 0,
          "points": [
            "首次连接发 event: state 全量，之后只发 event: delta",
            "单次 delta 约 5–15KB，替代 3.4MB 全量广播",
            "applyForestDelta 保持未变节点身份，并保留尚未确认的乐观节点",
            "任务完成时 main thread 从约 283ms 卡顿降为 0 long task"
          ]
        }
      ],
      "edges": [
        {
          "from": "submit-optimistic",
          "to": "submit-light"
        },
        {
          "from": "submit-light",
          "to": "submit-delta"
        }
      ]
    },
    "motion": {
      "title": "动效与性能模式",
      "subtitle": "保留动效信号，同时避免持续动画争抢主线程",
      "nodes": [
        {
          "id": "motion-perf",
          "order": 1,
          "kicker": "MODE",
          "phase": "motion",
          "title": "Performance 模式",
          "summary": "Runtime 开关持久化；关闭动画/过渡/模糊/hover，实时计时与状态仍更新。",
          "col": 0,
          "row": 0,
          "points": [
            "Runtime 菜单开关 + localStorage 持久化，跨标签同步",
            "关闭动画/过渡/模糊/backdrop-filter 与 hover 物理效果",
            "bloom/spring 直接跳到最终状态；实时计时和状态更新继续运行"
          ]
        },
        {
          "id": "motion-overlay",
          "order": 2,
          "kicker": "OVERLAY",
          "phase": "motion",
          "title": "Working card 轻量动效",
          "summary": "独立 .task-live overlay 只动画 transform/opacity；状态点静态，每卡 2 组动画。",
          "col": 1,
          "row": 0,
          "points": [
            "独立 .task-live overlay 只动画 transform/opacity，不触发布局",
            "状态点静态化，每张 working card 最多 2 组无限动画",
            "离屏、Filter 隐藏、输入聚焦、hover、平移时暂停或隐藏 overlay"
          ]
        },
        {
          "id": "motion-pause",
          "order": 3,
          "kicker": "PAUSE",
          "phase": "motion",
          "title": "冲突状态自动暂停",
          "summary": "离屏、Filter 隐藏、输入聚焦、Hover、平移时暂停或隐藏 working 动效。",
          "col": 2,
          "row": 0,
          "points": [
            "IntersectionObserver 只让可见 working card 运行 overlay",
            "Filter 隐藏会移除动画与 will-change，不保留合成层",
            "输入、hover、平移、性能模式共用暂停规则，不丢失状态与计时"
          ]
        },
        {
          "id": "motion-hover",
          "order": 4,
          "kicker": "HOVER",
          "phase": "motion",
          "title": "Hover 轻量反馈",
          "summary": "大小树统一 hover 放大上限 1.06×；120ms 离场缓冲减少抖动；移动状态立即清 hover 并停止弹簧。",
          "col": 3,
          "row": 0,
          "points": [
            "大树与小树 hover 最终放大统一上限 1.06×",
            "离开缓冲 120ms，鼠标短暂移开再回来不重置弹簧",
            "平移开始/结束时清空 hover 与定时器，弹簧立即归位或暂停",
            "只缩放 transform，不改变卡片布局尺寸"
          ]
        }
      ],
      "edges": [
        {
          "from": "motion-perf",
          "to": "motion-overlay"
        },
        {
          "from": "motion-overlay",
          "to": "motion-pause"
        },
        {
          "from": "motion-pause",
          "to": "motion-hover"
        }
      ]
    },
    "input": {
      "title": "输入与交互",
      "subtitle": "让打字和拖拽不与后台动效争抢帧预算",
      "nodes": [
        {
          "id": "input-focus",
          "order": 1,
          "kicker": "TYPING",
          "phase": "input",
          "title": "任意文本输入暂停",
          "summary": "Composer 与全局任意文本输入聚焦时暂停后台 working 动画，失焦恢复。",
          "col": 0,
          "row": 0,
          "points": [
            "Composer 与任意文本输入聚焦时暂停后台 working 动效",
            "输入 60 字符从约 3.0s → 2.2s，>50ms 卡顿帧 18 → 1",
            "最大帧间隔约 117ms → 50ms；失焦后自动恢复"
          ]
        },
        {
          "id": "input-pan",
          "order": 2,
          "kicker": "PAN",
          "phase": "input",
          "title": "平移手势降载",
          "summary": "拖拽平移暂停 live clock、hover 弹簧与连线动画；rAF 直写相机变换。",
          "col": 1,
          "row": 0,
          "points": [
            "平移期间暂停 live clock、hover 弹簧、连线与卡片过渡",
            "rAF 直接写相机 transform，不每帧同步 React",
            "触摸/笔松手惯性滑行 + 边界回弹 + 平滑起步；鼠标直拖",
            "触摸不触发伪 hover；停止/取消后释放移动状态并恢复计时"
          ]
        },
        {
          "id": "input-card-drag",
          "order": 3,
          "kicker": "DRAG",
          "phase": "input",
          "title": "卡片上直接拖动画布",
          "summary": "鼠标可从卡片主体 / 文字开始拖动画布；超过阈值抑制误触 click，未移动仍打开卡片；其他按钮与胶囊保持原手势。",
          "col": 2,
          "row": 0,
          "points": [
            "鼠标可从卡片主体/文字按住拖动，超过 slop 才激活平移",
            "拖动超过阈值后抑制 click，避免误打开卡片详情",
            "未超过阈值的普通点击仍正常打开 Focus",
            "卡片文字不可选中；操作按钮、折叠按钮与树胶囊保留原手势"
          ]
        }
      ],
      "edges": [
        {
          "from": "input-focus",
          "to": "input-pan"
        },
        {
          "from": "input-pan",
          "to": "input-card-drag"
        }
      ]
    },
    "state": {
      "title": "状态与布局",
      "subtitle": "减少不必要的重渲染、身份失效与重复布局",
      "nodes": [
        {
          "id": "state-clock",
          "order": 1,
          "kicker": "CLOCK",
          "phase": "state",
          "title": "共享 Live Clock",
          "summary": "同一 interval 共用定时器；RunningFoot 局部刷新计时，避免整卡重渲染。",
          "col": 0,
          "row": 0,
          "points": [
            "同一 interval 共用共享定时器，多个 working card 不各自计时",
            "计时由 RunningFoot 局部更新，避免整卡重渲染",
            "平移期间跳过 tick，停止后自动补齐时间"
          ]
        },
        {
          "id": "state-identity",
          "order": 2,
          "kicker": "RECONCILE",
          "phase": "state",
          "title": "状态身份复用",
          "summary": "reconcile 保留未变节点/数组身份；Flow 布局缓存、按 session 分组复用节点数组。",
          "col": 1,
          "row": 0,
          "points": [
            "reconcile 保留未变节点/数组/session 引用",
            "Flow 布局缓存按节点指纹和尺寸参数命中，新增节点只局部计算",
            "无变化时直接返回旧状态，memo 卡片跳过重渲染"
          ]
        },
        {
          "id": "state-memo",
          "order": 3,
          "kicker": "MEMO",
          "phase": "state",
          "title": "Memo 隔离与 Bloom 统一",
          "summary": "TaskCard / MobileForest / Composer memo 隔离；大树首次 bloom 与普通树统一。",
          "col": 2,
          "row": 0,
          "points": [
            "TaskCard / MobileForest / Composer memo 化，并保持稳定回调",
            "大树与普通树使用同一套 bloom 弹簧/错峰与完整加载动效",
            "键盘 selection focus 移动不触发 working 卡重渲染"
          ]
        },
        {
          "id": "state-draw",
          "order": 4,
          "kicker": "DRAW",
          "phase": "state",
          "title": "Draw 画布渲染",
          "summary": "相机变换直写 DOM、hover 仅重渲染当前 layer、组件 memo + 稳定回调、边路径按几何缓存，避免每帧 React 状态与逐卡测量。",
          "col": 3,
          "row": 0,
          "points": [
            "相机变换直接写 DOM（applyViewToDom），拖拽/聚焦动画不逐帧 setView",
            "hover 留在 GraphLayer 内，卡片重渲染只影响当前层",
            "边路径按几何 useMemo；标题换行在 layoutEffect 直接切换，无逐卡 ResizeObserver"
          ]
        },
        {
          "id": "state-initial",
          "order": 5,
          "kicker": "BOOT",
          "phase": "state",
          "title": "首屏状态瘦身",
          "summary": "初始快照只带最近 4 条 activity；Focus 打开旧卡时按需 hydrate 完整日志。",
          "col": 4,
          "row": 0,
          "points": [
            "初始 /api/state 与 SSE 首次快照每节点只保留最后 4 条 activity，状态 3.53MB → 约 1.6MB",
            "Focus 打开带 activityTruncated 标记的旧节点时，按需请求 /api/nodes/:id/context 补回完整 activity",
            "Delta SSE 后续更新仍携带完整变更节点；完整日志仍保存在服务端与持久化文件"
          ]
        }
      ],
      "edges": [
        {
          "from": "state-clock",
          "to": "state-identity"
        },
        {
          "from": "state-identity",
          "to": "state-memo"
        },
        {
          "from": "state-memo",
          "to": "state-draw"
        },
        {
          "from": "state-draw",
          "to": "state-initial"
        }
      ]
    },
    "result": {
      "title": "实测与后续",
      "subtitle": "当前收益数据、生效条件与后续服务端优化方向",
      "nodes": [
        {
          "id": "result-metrics",
          "order": 1,
          "kicker": "METRICS",
          "phase": "result",
          "title": "实测效果",
          "summary": "提交出卡 344ms → 72ms；创建响应 3.97MB → 670B；输入 3.0s → 2.2s；稳态任务活动 health max 41ms → 7.2ms。",
          "col": 0,
          "row": 0,
          "points": [
            "提交出卡 344ms → 72ms；创建响应 3.97MB → 670B",
            "输入 60 字符约 3.0s → 2.2s，卡顿帧 18 → 1",
            "稳态任务活动 health p95 约 2–3ms、max 约 7ms",
            "初始 /api/state 3.53MB → 约 1.6MB；Focus 旧节点按需补齐 activity"
          ]
        },
        {
          "id": "result-pending",
          "order": 2,
          "kicker": "NEXT",
          "phase": "result",
          "title": "已落地与生效条件",
          "summary": "提交链路与 audit 服务端优化均已落地；重启后端后增量 SSE / 轻量响应 / Worker 持久化 / 异步 boards 全部生效。",
          "col": 1,
          "row": 0,
          "points": [
            "提交链路与 audit 服务端优化已落地；重启后端后 delta SSE / light / Worker 持久化 / 异步 boards 全部生效",
            "连续写入 health p95 约 2–3ms、max 约 7ms；light note 响应约 450B",
            "boards 由 board-worker 只写变化树；持久化 worker 增量 patch 紧凑写盘",
            "保留旧客户端/旧后端兼容路径"
          ]
        }
      ],
      "edges": [
        {
          "from": "result-metrics",
          "to": "result-pending"
        }
      ]
    },
    "process": {
      "title": "主进程分工",
      "subtitle": "Node 主进程 / Worker / 异步 I/O / 浏览器主线程 / DSH 子进程",
      "nodes": [
        {
          "id": "process-main",
          "order": 1,
          "kicker": "MAIN",
          "phase": "process",
          "title": "仍留在 Node 主进程",
          "summary": "HTTP/API、DSH 事件、Store 变更与调度、delta 计算、轻量响应、dirty board 检查与 slim 投影；只保留需要顺序与低延迟的控制逻辑。",
          "col": 0,
          "row": 0,
          "points": [
            "HTTP/API、DSH bridge 事件、Store/revision/notify、queue pump 与 dispatch 调度",
            "delta SSE 构建与 light mutation 响应（node/session + revision）",
            "dirty board 检查 + slim 投影 + 变化节点 diff，只把必要数据交给 worker",
            "dispatchLive 前同步写单树 board（当前最大树约 47ms）；启动同步首次 boards 约 81ms"
          ]
        },
        {
          "id": "process-offloaded",
          "order": 2,
          "kicker": "OFFLOADED",
          "phase": "process",
          "title": "已经分出去的行为",
          "summary": "后台持久化 → Worker 增量写盘；tree boards → board-worker 渲染 + 写入；状态同步 → 增量 SSE + light mutation；浏览器只解析增量。",
          "col": 1,
          "row": 0,
          "points": [
            "Board Worker：独立线程渲染 dirty 树 Markdown + 写临时文件/rename",
            "持久化 Worker：从磁盘 state 初始化 + 增量节点 patch + 紧凑写盘；空闲 1.5s 回收",
            "增量 SSE /api/events?delta=1：首次全量，之后 5–15KB delta",
            "light mutation：notes/nodes/sessions/ask/retry/stop/resume/read/edit 返回小响应",
            "客户端 applyForestDelta 保持身份并按 revision 合并本地响应",
            "首屏快照：slimStateForClient 裁剪旧 activity 并标记 activityTruncated；Focus 端按需 hydrate"
          ]
        },
        {
          "id": "process-offloadable",
          "order": 3,
          "kicker": "NEXT",
          "phase": "process",
          "title": "仍在 main 但可以分出去",
          "summary": "首次全量快照与客户端首屏、dispatchLive/启动同步 board 写、DSH 事件与 context 构建、delta 全表扫描；浏览器主线程也可虚拟化。",
          "col": 2,
          "row": 0,
          "points": [
            "首屏 state 已瘦身（3.53MB → 约 1.6MB）：每节点 activity 只留最后 4 条，Focus 打开旧卡按需 hydrate",
            "但 265 张卡片首次 mount + bloom 仍产生浏览器长任务（约 300–600ms），下一步是虚拟化/延后挂载首屏卡片",
            "dispatchLive / 启动 boards 同步写与启动迁移仍可移到 worker 或 await 异步",
            "DSH 事件、Store notify、O(n) delta 扫描与 context/prompt 构建可批处理或 Worker 化",
            "浏览器主线程 React reconcile/布局/大画布 DOM 可窗口化或 Web Worker 派生"
          ]
        },
        {
          "id": "process-boundaries",
          "order": 4,
          "kicker": "MAP",
          "phase": "process",
          "title": "运行位置速查",
          "summary": "一张速查：Node 主进程 / Worker 线程 / 异步 I/O / 浏览器主线程 / DSH 子进程分别负责什么。",
          "col": 3,
          "row": 0,
          "points": [
            "Node 主进程：HTTP/API、SSE delta、Store、调度、轻量响应、dirty 检查",
            "持久化 Worker：磁盘加载 + 增量 patch + 序列化写盘（500ms debounce）",
            "Board Worker：dirty 树 Markdown 渲染与文件替换",
            "浏览器主线程：增量解析、React 状态/渲染、布局绘制、输入与动效暂停",
            "DSH 子进程：模型调用、工具执行与会话事件流"
          ]
        }
      ],
      "edges": [
        {
          "from": "process-main",
          "to": "process-offloaded"
        },
        {
          "from": "process-offloaded",
          "to": "process-offloadable"
        },
        {
          "from": "process-offloadable",
          "to": "process-boundaries"
        }
      ]
    }
  }
}
