import type { DrawDocument } from '../types'

/**
 * Curated built-in /draw boards documenting the UIkit design language, UILab
 * progress and suggested P0–P2 UILab todos. This is project documentation
 * shipped with the renderer (not user-created graph data); user boards remain
 * in browser localStorage. Each board is injected once into a browser store
 * when its id is missing and can then be edited/archived like any other board.
 */
export const UIKIT_SUMMARY_BOARD_ID = 'builtin_uikit_summary'

export const uiKitSummaryDocument: DrawDocument = {
  "version": "1.1",
  "title": "UIkit · 设计、体验与进展",
  "subtitle": "Magic Hand UI Component Skill / UILab — 当前设计与进展",
  "description": "Curated summary of the UIkit design language and the UILab product progress.",
  "startGraph": "overview",
  "phases": [
    {
      "id": "vision",
      "label": "00 · VISION",
      "title": "定位"
    },
    {
      "id": "design",
      "label": "01 · DESIGN",
      "title": "设计语言"
    },
    {
      "id": "experience",
      "label": "02 · EXPERIENCE",
      "title": "UILab 体验"
    },
    {
      "id": "components",
      "label": "03 · COMPONENTS",
      "title": "组件库"
    },
    {
      "id": "system",
      "label": "04 · SYSTEM",
      "title": "架构与数据"
    },
    {
      "id": "progress",
      "label": "05 · PROGRESS",
      "title": "进展"
    },
    {
      "id": "next",
      "label": "06 · NEXT",
      "title": "下一步"
    }
  ],
  "graphs": {
    "overview": {
      "title": "UIkit · 总览",
      "subtitle": "从 Magic Hand 设计语言到 UILab 组件实验场",
      "nodes": [
        {
          "id": "what",
          "order": 1,
          "kicker": "VISION",
          "phase": "vision",
          "title": "UIkit 是什么",
          "summary": "把 Magic Hand 的 UI 语言沉淀为可浏览、可收集、可重组的真实组件库",
          "col": 0,
          "row": 0,
          "points": [
            "外部组件源：公开仓库 wohaoshuai/ui-component-skill",
            "产品入口：独立页面 /UILab（Canvas + Grid）",
            "首屏展示 7 个 Magic Hand 设计亮点组件"
          ]
        },
        {
          "id": "design",
          "order": 2,
          "kicker": "DESIGN",
          "phase": "design",
          "title": "设计语言",
          "summary": "Paper/ink、hairline、玻璃胶囊、1px bloom link、黄色焦点、--archive-ease",
          "col": 1,
          "row": 0,
          "graph": "design-language"
        },
        {
          "id": "experience",
          "order": 3,
          "kicker": "EXPERIENCE",
          "phase": "experience",
          "title": "UILab 体验",
          "summary": "无限画布默认；真实 UI 直接摆放；130% Scale；交互预览、Undo/Redo、拖动",
          "col": 0,
          "row": 1,
          "graph": "uilab-experience"
        },
        {
          "id": "components",
          "order": 4,
          "kicker": "COMPONENTS",
          "phase": "components",
          "title": "组件库 · 7 个亮点",
          "summary": "Task Card / Bloom Link / Focus Sheet / Composer / Topbar / Task Art / Tokens",
          "col": 1,
          "row": 1,
          "graph": "component-library"
        },
        {
          "id": "system",
          "order": 5,
          "kicker": "SYSTEM",
          "phase": "system",
          "title": "架构与数据流",
          "summary": "外部 ui-component-skill → sync 快照 → 沙箱预览；Board 存浏览器 localStorage",
          "col": 0,
          "row": 2,
          "graph": "architecture"
        },
        {
          "id": "progress",
          "order": 6,
          "kicker": "PROGRESS",
          "phase": "progress",
          "title": "进展与下一步",
          "summary": "v1 → 130% 缩放 → 无限画布 → 交互与历史 → 手势拖动；持续沉淀组件",
          "col": 1,
          "row": 2,
          "graph": "progress"
        }
      ],
      "edges": [
        {
          "from": "what",
          "to": "design",
          "kind": "optional"
        },
        {
          "from": "design",
          "to": "experience",
          "kind": "optional"
        },
        {
          "from": "experience",
          "to": "components",
          "kind": "optional"
        },
        {
          "from": "components",
          "to": "system",
          "kind": "optional"
        },
        {
          "from": "system",
          "to": "progress",
          "kind": "optional"
        }
      ]
    },
    "design-language": {
      "title": "设计语言",
      "subtitle": "Magic Hand 的统一视觉与动效规则",
      "nodes": [
        {
          "id": "paper",
          "order": 1,
          "kicker": "FOUNDATION",
          "phase": "design",
          "title": "Paper & Ink",
          "summary": "暖纸 + 近黑墨；深色是纯黑纸 + 暖白墨",
          "col": 0,
          "row": 0,
          "points": [
            "Light: paper #ffffff / ink #111110",
            "Dark: paper #000000 / ink #f2efe7",
            "Hairline：1px 描边，ink 8–14% 透明度"
          ]
        },
        {
          "id": "glass",
          "order": 2,
          "kicker": "SURFACE",
          "phase": "design",
          "title": "Glass & Capsule",
          "summary": "透明浮层 + 玻璃胶囊，画布保持开阔",
          "col": 1,
          "row": 0,
          "points": [
            "浮层不抢画布：透明顶栏 + 悬浮控件",
            "胶囊用 surface 72–97% + blur(18px)",
            "卡片与面板只用细 hairline 分隔"
          ]
        },
        {
          "id": "motion",
          "order": 3,
          "kicker": "MOTION",
          "phase": "design",
          "title": "Motion Curve",
          "summary": "唯一主曲线 --archive-ease，统一所有交互",
          "col": 0,
          "row": 1,
          "points": [
            "--archive-ease = cubic-bezier(0.22, 1, 0.36, 1)",
            "菜单、卡片、面板、展开/收起统一使用",
            "黄色 --highlight (#e8b400 / #f5cf52) 焦点环"
          ]
        },
        {
          "id": "links",
          "order": 4,
          "kicker": "LINK",
          "phase": "design",
          "title": "Bloom Link",
          "summary": "1px 非缩放描边 + 三次贝塞尔 S 弯",
          "col": 1,
          "row": 1,
          "points": [
            "bloomLinkPath：控制点在水平跨度 52% 处",
            "cool / warm / hot 表达关系强度",
            "spring 展开：路径从父节点生长到子节点"
          ]
        },
        {
          "id": "scale",
          "order": 5,
          "kicker": "SCALE",
          "phase": "design",
          "title": "130% 阅读尺度",
          "summary": "默认 UI Scale 130%，字体与布局显式同步缩放",
          "col": 0,
          "row": 2,
          "points": [
            "Settings 可调 70%–160%，步进 10%",
            "UI 字号/控件用 --uilab-scale 显式缩放",
            "组件 iframe 480×300 × scale + 内部 zoom，字体清晰"
          ]
        }
      ],
      "edges": []
    },
    "uilab-experience": {
      "title": "UILab 体验",
      "subtitle": "浏览、收集、重组、演示 UI 组件的工作台",
      "nodes": [
        {
          "id": "canvas",
          "order": 1,
          "kicker": "CANVAS",
          "phase": "experience",
          "title": "无限画布（默认）",
          "summary": "真实 UI 直接摆在点阵纸上，只有标题在下方",
          "col": 0,
          "row": 0,
          "points": [
            "默认视图 Canvas；点阵纸背景 + 自由平移",
            "拖空白/标题栏或滚轮/触控板平移；内容坐标持久化",
            "标题或 info 图标打开详情；预览本身可交互"
          ]
        },
        {
          "id": "grid",
          "order": 2,
          "kicker": "GRID",
          "phase": "experience",
          "title": "Grid 模式",
          "summary": "响应式网格，快速扫视整套组件",
          "col": 1,
          "row": 0,
          "points": [
            "Settings → View: Canvas / Grid",
            "只保留实时预览 + 标题",
            "一屏快速浏览多个组件 Demo"
          ]
        },
        {
          "id": "gestures",
          "order": 3,
          "kicker": "MOVE",
          "phase": "experience",
          "title": "移动与编辑",
          "summary": "Edit 模式或手势直接拖动摆放",
          "col": 0,
          "row": 1,
          "optional": true,
          "points": [
            "Edit 模式：虚线框 + 拖动覆盖层 + 移除 ×，位置持久化",
            "当前迭代：⌘ + 鼠标进入拖动；手机 long hold 进入拖动",
            "预览 iframe 通过 postMessage 转发 ⌘ 状态 / 长按手势"
          ]
        },
        {
          "id": "boards",
          "order": 4,
          "kicker": "BOARDS",
          "phase": "experience",
          "title": "多 Board 与历史",
          "summary": "每个 Board 管理一个项目或探索主题",
          "col": 1,
          "row": 1,
          "points": [
            "Board 下拉：新建 / 切换 / 删除；localStorage 持久化",
            "每 Board 独立 undo / redo（50 步，按钮 + ⌘Z / ⌘⇧Z / Ctrl+Y）",
            "新添加或 Agent 创建后自动平移 reveal"
          ]
        },
        {
          "id": "catalog",
          "order": 5,
          "kicker": "CATALOG",
          "phase": "experience",
          "title": "Catalog Picker",
          "summary": "从外部组件库挑选真实组件放上画布",
          "col": 0,
          "row": 2,
          "points": [
            "搜索 catalog 并添加到当前 Board",
            "允许重复添加；自动分配 2 列画布空位",
            "添加后自动进入视野"
          ]
        },
        {
          "id": "agent",
          "order": 6,
          "kicker": "AGENT",
          "phase": "experience",
          "title": "Agent 对话",
          "summary": "通过 Magic Hand Agent 放置、移除或重组组件",
          "col": 1,
          "row": 2,
          "points": [
            "每 Board 绑定一个 Magic Hand session（UILab · title）",
            "返回 fenced magic-uilab：add / remove / title / subtitle",
            "可复用 componentId，或生成新 component / HTML demo"
          ]
        }
      ],
      "edges": []
    },
    "component-library": {
      "title": "组件库 · 7 个亮点",
      "subtitle": "已从 Magic Hand 主界面整理并公开的真实组件",
      "nodes": [
        {
          "id": "task-card",
          "order": 1,
          "kicker": "CARD",
          "phase": "components",
          "title": "Task Summary Card",
          "summary": "Magic Hand 主页的工作卡片：紧凑纸片 + 状态 + prompt/footer",
          "col": 0,
          "row": 0,
          "points": [
            "228×92 纸片、状态 pill、prompt + footer",
            "hover 2px lift；focus 黄色 ring",
            "文字在 lift 时不被重绘"
          ]
        },
        {
          "id": "bloom-link",
          "order": 2,
          "kicker": "LINK",
          "phase": "components",
          "title": "Bloom Curved Connector",
          "summary": "1px cubic bezier，从父节点生长到子节点",
          "col": 1,
          "row": 0,
          "points": [
            "bloomLinkPath + spring 展开",
            "vector-effect 保持 1px 非缩放描边",
            "cool / warm / hot 三档关系强度"
          ]
        },
        {
          "id": "focus-sheet",
          "order": 3,
          "kicker": "OVERLAY",
          "phase": "components",
          "title": "Focus Reading Sheet",
          "summary": "从卡片 morph 展开的 130% 阅读面板",
          "col": 0,
          "row": 1,
          "points": [
            "顶部上下文栏 + Copy / Close",
            "状态、时长 pill + 大字号正文",
            "暗色模式和移动端自适应"
          ]
        },
        {
          "id": "composer",
          "order": 4,
          "kicker": "INPUT",
          "phase": "components",
          "title": "Prompt Composer",
          "summary": "安静的玻璃 prompt 胶囊，聚焦后展开",
          "col": 1,
          "row": 1,
          "points": [
            "圆形 + / attach / send 控件",
            "聚焦后显示模式 chip 与键盘提示",
            "与 Magic Hand 主页面同一套语法"
          ]
        },
        {
          "id": "topbar",
          "order": 5,
          "kicker": "NAV",
          "phase": "components",
          "title": "Topbar Glass Controls",
          "summary": "透明顶栏上的玻璃胶囊控件",
          "col": 0,
          "row": 2,
          "points": [
            "Runtime / Activity / Draw 链接与状态点",
            "Aa 字号步进 + Day/Night",
            "只保留功能性控件，其余留空"
          ]
        },
        {
          "id": "task-art",
          "order": 6,
          "kicker": "ART",
          "phase": "components",
          "title": "Procedural Task Art",
          "summary": "按 task id 稳定生成的纸色封面",
          "col": 1,
          "row": 2,
          "points": [
            "8 套纸色 + 6 种几何 SVG 版式",
            "无需外部图片资源",
            "任务在刷新/设备间保持同一封面"
          ]
        },
        {
          "id": "tokens",
          "order": 7,
          "kicker": "FOUNDATION",
          "phase": "components",
          "title": "Design Tokens & Motion",
          "summary": "设计与动效 token 的单一来源",
          "col": 0,
          "row": 3,
          "points": [
            "Paper / Ink / Surface / Live / Highlight",
            "Warn / Error 语义色",
            "--archive-ease 唯一主曲线"
          ]
        }
      ],
      "edges": []
    },
    "architecture": {
      "title": "架构与数据流",
      "subtitle": "外部组件源、同步管线、独立入口与 Board 状态",
      "nodes": [
        {
          "id": "external",
          "order": 1,
          "kicker": "SOURCE",
          "phase": "system",
          "title": "外部组件源",
          "summary": "真实组件数据在公开仓库 ui-component-skill",
          "col": 0,
          "row": 0,
          "points": [
            "github.com/wohaoshuai/ui-component-skill（public）",
            "components/<id>/meta.json + preview.html/css",
            "tokens.css + SKILL.md + sources.md"
          ]
        },
        {
          "id": "sync",
          "order": 2,
          "kicker": "SYNC",
          "phase": "system",
          "title": "同步与构建",
          "summary": "外部 catalog 校验后成为前端快照",
          "col": 1,
          "row": 0,
          "points": [
            "node build-catalog.mjs → catalog.json",
            "npm run uilab:sync 校验并写入 uilab/data/catalog.json",
            "快照随 UILab 构建打包"
          ]
        },
        {
          "id": "entry",
          "order": 3,
          "kicker": "ENTRY",
          "phase": "system",
          "title": "独立入口",
          "summary": "与 /draw 一样独立于主应用的多入口",
          "col": 0,
          "row": 1,
          "points": [
            "uilab.html → uilab/bootstrap.tsx",
            "/UILab 与 /uilab（大小写不敏感）",
            "旧后端走 src/main.tsx lazy fallback；后端专用路由待重启"
          ]
        },
        {
          "id": "boards",
          "order": 4,
          "kicker": "DATA",
          "phase": "system",
          "title": "Board 数据",
          "summary": "Board 是用户本地数据，不提交到 repo",
          "col": 1,
          "row": 1,
          "points": [
            "localStorage['magichand.uilab-boards.v1']",
            "item：kind / componentId / preview / x / y / caption / addedAt",
            "历史栈 50 步（内存，不跨刷新持久化）"
          ]
        },
        {
          "id": "agent",
          "order": 5,
          "kicker": "AGENT",
          "phase": "system",
          "title": "Agent 契约",
          "summary": "复用 Magic Hand Agent API 的组件策展对话",
          "col": 0,
          "row": 2,
          "points": [
            "POST /api/sessions + /api/tasks + SSE/state",
            "prompt 包含 board 摘要 + 外部 catalog + baseCss",
            "解析 fenced magic-uilab；校验组件 id 与尺寸上限"
          ]
        },
        {
          "id": "preview",
          "order": 6,
          "kicker": "PREVIEW",
          "phase": "system",
          "title": "沙箱预览",
          "summary": "每个真实 UI 运行在独立 iframe 里",
          "col": 1,
          "row": 2,
          "points": [
            "sandbox=\"allow-scripts allow-forms\"（无 same-origin）",
            "UiPreviewFrame：480×300 × scale，字体清晰缩放",
            "Canvas view / Grid / Focus 可交互；Edit 模式暂停"
          ]
        }
      ],
      "edges": []
    },
    "progress": {
      "title": "进展与下一步",
      "subtitle": "从 v1 到当前迭代，以及接下来的方向",
      "nodes": [
        {
          "id": "v1",
          "order": 1,
          "kicker": "SHIPPED",
          "phase": "progress",
          "title": "v1 · 产品雏形",
          "summary": "UILab 独立入口 + 外部组件库初始化",
          "col": 0,
          "row": 0,
          "points": [
            "/UILab 独立页面 + Board 列表 + localStorage",
            "新建 ui-component-skill，整理 7 个 Magic Hand 亮点",
            "Catalog Picker、详情 Sheet、Agent Composer"
          ]
        },
        {
          "id": "v2",
          "order": 2,
          "kicker": "SHIPPED",
          "phase": "progress",
          "title": "v2 · 设计收敛",
          "summary": "默认 130% 缩放，精简所有多余文本",
          "col": 1,
          "row": 0,
          "points": [
            "Settings：Scale 130% 默认 / 70–160%；View：Canvas / Grid",
            "移除首页大标题、仓库链接、版本统计、筛选与页脚",
            "UI 与预览字体同步显式缩放，保持清晰"
          ]
        },
        {
          "id": "v3",
          "order": 3,
          "kicker": "SHIPPED",
          "phase": "progress",
          "title": "v3 · 无限画布",
          "summary": "真实 UI 直接摆放，可拖拽摆放编辑",
          "col": 0,
          "row": 1,
          "points": [
            "Canvas 为默认视图，点阵纸 + 平移 + x/y 持久化",
            "Edit 模式拖动组件、移除；新项自动 reveal",
            "Grid 保留为干净的预览 + 标题网格"
          ]
        },
        {
          "id": "v4",
          "order": 4,
          "kicker": "SHIPPED",
          "phase": "progress",
          "title": "v4 · 交互与历史",
          "summary": "预览直接交互，Board 级 Undo/Redo",
          "col": 1,
          "row": 1,
          "points": [
            "Canvas / Grid 预览直连交互；标题 / info 打开详情",
            "Undo/Redo 按钮 + ⌘Z / ⌘⇧Z / Ctrl+Y（50 步）",
            "外部 ui-component-skill 仓库已设为 public"
          ]
        },
        {
          "id": "wip",
          "order": 5,
          "kicker": "IN PROGRESS",
          "phase": "progress",
          "title": "v5 · 手势与拖动",
          "summary": "更自然的直接拖动：桌面 ⌘ + 拖动，移动端 long hold",
          "col": 0,
          "row": 2,
          "optional": true,
          "points": [
            "⌘ + 鼠标：默认进入拖动状态",
            "手机 long hold：进入拖动状态",
            "沙箱 iframe postMessage 转发手势状态"
          ]
        },
        {
          "id": "next",
          "order": 6,
          "kicker": "NEXT",
          "phase": "next",
          "title": "下一步",
          "summary": "继续积累组件与组合能力",
          "col": 1,
          "row": 2,
          "optional": true,
          "points": [
            "Agent 新组合的组件写回 ui-component-skill",
            "更多画布布局 / 分组 / 缩放手势",
            "可分享的 HTML demo 与组件详情页"
          ]
        }
      ],
      "edges": []
    }
  }
}

/**
 * Curated built-in /draw board with suggested P0–P2 UILab todos and their
 * acceptance criteria. Kept as project documentation alongside the UIkit
 * summary board so existing browser stores receive it once when missing.
 */
export const UILAB_TODO_BOARD_ID = 'builtin_uilab_todo'

export const uiLabTodoDocument: DrawDocument = {
  "version": "1.1",
  "title": "UILab · P0–P2 Todo 建议",
  "subtitle": "Magic Hand UILab — 优先级建议、验收标准与依赖",
  "description": "Curated project-documentation board with suggested P0–P2 UILab todos.",
  "startGraph": "overview",
  "phases": [
    {
      "id": "p0",
      "label": "P0 · NOW",
      "title": "立即处理"
    },
    {
      "id": "p1",
      "label": "P1 · NEXT",
      "title": "下个迭代"
    },
    {
      "id": "p2",
      "label": "P2 · LATER",
      "title": "后续增强"
    }
  ],
  "graphs": {
    "overview": {
      "title": "UILab Todo · 总览",
      "subtitle": "按 P0 / P1 / P2 分组的可执行建议；点开卡片查看逐项验收标准",
      "nodes": [
        {
          "id": "p0",
          "order": 1,
          "kicker": "P0",
          "phase": "p0",
          "title": "P0 · 立即处理",
          "summary": "上线正确性与资产安全：提交源码、启用专用路由、门禁内验收、发布引用校验",
          "col": 0,
          "row": 0,
          "graph": "p0"
        },
        {
          "id": "p1",
          "order": 2,
          "kicker": "P1",
          "phase": "p1",
          "title": "P1 · 下个迭代",
          "summary": "让组件库可持续增长：Agent 回流、导入导出、Live Agent 验收、Catalog 扩容、E2E 沉淀",
          "col": 1,
          "row": 0,
          "graph": "p1"
        },
        {
          "id": "p2",
          "order": 3,
          "kicker": "P2",
          "phase": "p2",
          "title": "P2 · 后续增强",
          "summary": "体验与生态：只读分享、画布增强、版本对比、跨设备同步、性能与无障碍、Agent 模板",
          "col": 2,
          "row": 0,
          "graph": "p2"
        }
      ],
      "edges": [
        {
          "from": "p0",
          "to": "p1",
          "kind": "optional"
        },
        {
          "from": "p1",
          "to": "p2",
          "kind": "optional"
        }
      ]
    },
    "p0": {
      "title": "P0 · 立即处理",
      "subtitle": "不做会影响上线可信度或存在资产丢失风险",
      "nodes": [
        {
          "id": "p0-commit",
          "order": 1,
          "kicker": "P0 · GIT",
          "phase": "p0",
          "title": "提交 UILab 源码与入口改动",
          "summary": "uilab/、测试、sync 脚本及主界面入口改动全部未提交，存在丢失风险",
          "col": 0,
          "row": 0,
          "points": [
            "提交 uilab/、uilab.html、scripts/uilab-sync-catalog.mjs、tests/uilab*.test.ts",
            "提交 server/index.ts、src/main.tsx、TopBar/MobileForest/Icons、styles.css、vite.config.ts、tsconfig.json、package.json",
            "验收：typecheck + 全量 vitest 通过；UILab 相关文件不再处于未跟踪/未提交状态"
          ]
        },
        {
          "id": "p0-route",
          "order": 2,
          "kicker": "P0 · ROUTE",
          "phase": "p0",
          "title": "重启后端并启用 /uilab 专用路由",
          "summary": "当前旧进程仍靠 src/main.tsx fallback 进入；server/index.ts 新路由需重启才生效",
          "col": 1,
          "row": 0,
          "points": [
            "在低峰窗口重启 Magic Hand 后端，先确认没有其他并行发布中的任务",
            "验收：登录后 /UILab 直接返回 dist/uilab.html，不再依赖主包懒加载",
            "回归 /、/draw、/UILab 三入口正常，资源请求全部 200"
          ]
        },
        {
          "id": "p0-gate-qa",
          "order": 3,
          "kicker": "P0 · QA",
          "phase": "p0",
          "title": "登录后真实浏览器验收",
          "summary": "线上受 /__gate 保护，目前只做过本地 mock 与隔离构建验证",
          "col": 0,
          "row": 1,
          "points": [
            "桌面 1440 / 1024 + 移动 390：主界面入口 → /UILab、7 组件加载、默认 130% 缩放",
            "预览直连交互、info 详情、⌘ 拖动、长按拖动、Edit、Undo/Redo、Board 切换",
            "用真实登录 session 跑一轮 Agent：add / remove / compose / demo，并留存截图",
            "验收：无 console / page error，关键请求 200，刷新后状态保持"
          ]
        },
        {
          "id": "p0-publish-check",
          "order": 4,
          "kicker": "P0 · RELEASE",
          "phase": "p0",
          "title": "发布产物与资源引用校验",
          "summary": "并行发布时 index.html / draw.html / uilab.html 的 hash 可能漂移或引用缺失",
          "col": 1,
          "row": 1,
          "points": [
            "发布前后脚本解析每个 html 的 /assets/*，逐一检查存在且内容 200",
            "发布顺序固定：先 assets 后 HTML；切换后再次核对三入口引用",
            "验收：校验脚本沉淀到 scripts/ 并写入发布清单"
          ]
        }
      ],
      "edges": []
    },
    "p1": {
      "title": "P1 · 下个迭代",
      "subtitle": "把 UILab 从可用 Demo 推进为可持续积累的组件工作台",
      "nodes": [
        {
          "id": "p1-writeback",
          "order": 1,
          "kicker": "P1 · SKILL",
          "phase": "p1",
          "title": "Agent 新组件回流 ui-component-skill",
          "summary": "Agent 组合出的 component / demo 目前只留在 localStorage，无法沉淀为资产",
          "col": 0,
          "row": 0,
          "points": [
            "详情面板 / Board 增加「沉淀为组件」：生成 components/<id>/meta.json + preview.html/css",
            "复用现有校验与尺寸上限；写入后执行 node build-catalog.mjs → npm run uilab:sync",
            "验收：Agent 新建组件 → 一键回流 → 刷新 catalog 可被其他 Board 引用；失败可回滚"
          ]
        },
        {
          "id": "p1-board-io",
          "order": 2,
          "kicker": "P1 · DATA",
          "phase": "p1",
          "title": "Board 导出 / 导入 / 备份",
          "summary": "Board 仅存 localStorage，换设备或清缓存即丢失",
          "col": 1,
          "row": 0,
          "points": [
            "导出单个 Board / 全量 store 为 JSON（带 schema 版本）",
            "导入时校验并合并，默认不覆盖同名 Board",
            "验收：导出 → 清缓存 → 导入后标题、位置、item 完整恢复"
          ]
        },
        {
          "id": "p1-live-agent",
          "order": 3,
          "kicker": "P1 · AGENT",
          "phase": "p1",
          "title": "Live Agent 端到端与故障恢复",
          "summary": "离线测试只 mock 了 API；真实登录 session 与 DSH runtime 尚未完整验收",
          "col": 0,
          "row": 1,
          "points": [
            "真实登录 session 跑通 POST /api/sessions、/api/tasks、SSE 事件与 /api/state 轮询",
            "覆盖 session 404/409 自动重建、SSE 断开重连、超时/取消、失败保留草稿",
            "验收：运行中禁用提交、状态文案正确、错误可重试且不丢输入"
          ]
        },
        {
          "id": "p1-catalog-growth",
          "order": 4,
          "kicker": "P1 · CATALOG",
          "phase": "p1",
          "title": "Catalog 从 7 个扩展到主力组件",
          "summary": "Draw 卡片、bloom link、Focus、Archive、移动端 tab 等高频组件尚未入库",
          "col": 1,
          "row": 1,
          "points": [
            "优先补 Draw 卡片 / Bloom Link / Focus Overlay / Archive 面板 / 移动端 tab",
            "每个组件保持 meta.json + preview.html/css + tokens + source 说明",
            "验收：新增组件通过 build-catalog / uilab:sync 校验并出现在 Picker"
          ]
        },
        {
          "id": "p1-e2e",
          "order": 5,
          "kicker": "P1 · E2E",
          "phase": "p1",
          "title": "把临时 Playwright 脚本沉淀为回归用例",
          "summary": "大量验证脚本散落在 .tmp，无法稳定复用",
          "col": 0,
          "row": 2,
          "points": [
            "整理为正式 e2e 用例或 npm run uilab:verify",
            "覆盖画布手势、长按优先级、漂移回归、Undo/Redo、Agent 应用、移动布局",
            "验收：一条命令可重复跑，不依赖手工步骤"
          ]
        }
      ],
      "edges": []
    },
    "p2": {
      "title": "P2 · 后续增强",
      "subtitle": "体验打磨、分享协作与长期扩展",
      "nodes": [
        {
          "id": "p2-share",
          "order": 1,
          "kicker": "P2 · SHARE",
          "phase": "p2",
          "title": "只读分享页 / 独立 Demo 导出",
          "summary": "把 Board 展示给评审或客户，无需进入整套 Magic Hand",
          "col": 0,
          "row": 0,
          "points": [
            "生成只读快照页：baseCss + 选中 items + 标题，保留交互预览",
            "支持导出单个 HTML demo 或复制分享 URL",
            "验收：未登录可打开只读页；不暴露编辑入口与本地数据"
          ]
        },
        {
          "id": "p2-canvas",
          "order": 2,
          "kicker": "P2 · CANVAS",
          "phase": "p2",
          "title": "画布能力增强",
          "summary": "多选、分组、对齐、适应视图与搜索定位",
          "col": 1,
          "row": 0,
          "points": [
            "框选/多选移动、对齐与自动整理布局",
            "Fit to view / 缩放控制 / 小地图或搜索跳转",
            "键盘微调与更细的吸附"
          ]
        },
        {
          "id": "p2-version",
          "order": 3,
          "kicker": "P2 · DETAILS",
          "phase": "p2",
          "title": "组件版本与设计说明管理",
          "summary": "详情面板可编辑 notes / tokens，并查看组件版本差异",
          "col": 0,
          "row": 1,
          "points": [
            "详情面板编辑 Design Notes / tags；组件版本 diff",
            "Token 查看器 + Day/Night 并排对比",
            "验收：修改随 Board 持久化并进入 Undo/Redo"
          ]
        },
        {
          "id": "p2-sync",
          "order": 4,
          "kicker": "P2 · SYNC",
          "phase": "p2",
          "title": "跨设备同步与账号体系",
          "summary": "从 localStorage 升级为用户级持久化",
          "col": 1,
          "row": 1,
          "points": [
            "接入服务端存储，按用户隔离 Board",
            "冲突合并 / 版本号；保留离线本地缓存",
            "验收：两设备登录看到同一 Board 且可回退历史"
          ]
        },
        {
          "id": "p2-perf-a11y",
          "order": 5,
          "kicker": "P2 · QUALITY",
          "phase": "p2",
          "title": "性能、国际化与无障碍",
          "summary": "30 个 iframe 的负载、中英混排与键盘可达性",
          "col": 0,
          "row": 2,
          "points": [
            "离屏预览暂停动画 / 懒加载；限制同屏 iframe 数量",
            "统一中英文文案；补 aria-label、focus trap、Esc / 方向键",
            "尊重 prefers-reduced-motion；移动端触控目标 ≥ 44px"
          ]
        },
        {
          "id": "p2-templates",
          "order": 6,
          "kicker": "P2 · TEMPLATES",
          "phase": "p2",
          "title": "Agent 模板与 /draw 联动",
          "summary": "沉淀常用组合模板，并与 UIkit 看板互相引用",
          "col": 1,
          "row": 2,
          "points": [
            "内置 onboarding / pricing / toolbar 等组合模板",
            "从 /draw UIkit 看板一键跳到对应 /UILab Board",
            "验收：模板生成可撤销、可回流组件库"
          ]
        }
      ],
      "edges": []
    }
  }
}
