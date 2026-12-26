import type { DrawDocument } from '../types'

/**
 * Curated built-in /draw board summarising the Draw architecture, product
 * capabilities and recent work. This is project documentation shipped with the
 * renderer (not user-created graph data); user boards remain in browser
 * localStorage. It is injected once into a browser store when missing and can
 * then be edited/archived like any other board.
 */
export const DRAW_ARCHITECTURE_BOARD_ID = 'builtin_draw_architecture'

export const drawArchitectureDocument: DrawDocument = {
  "version": "1.1",
  "title": "Draw · 总览、架构与进展",
  "subtitle": "独立图形看板：入口、模型、交互、Agent 工具链与最近迭代",
  "description": "Curated summary of the /draw architecture, capabilities and recent work.",
  "startGraph": "overview",
  "phases": [
    {
      "id": "vision",
      "label": "00 · VISION",
      "title": "定位"
    },
    {
      "id": "shell",
      "label": "01 · SHELL",
      "title": "入口与外壳"
    },
    {
      "id": "data",
      "label": "02 · DATA",
      "title": "数据与存储"
    },
    {
      "id": "render",
      "label": "03 · RENDER",
      "title": "模型与布局"
    },
    {
      "id": "interaction",
      "label": "04 · UX",
      "title": "交互与视觉"
    },
    {
      "id": "agent",
      "label": "05 · AGENT",
      "title": "Agent 与工具链"
    },
    {
      "id": "recent",
      "label": "06 · RECENT",
      "title": "最近进展"
    },
    {
      "id": "next",
      "label": "07 · NEXT",
      "title": "边界与后续"
    }
  ],
  "graphs": {
    "overview": {
      "title": "Draw · 总览",
      "subtitle": "独立流程图/知识看板：架构、能力与当前进展",
      "nodes": [
        {
          "id": "what",
          "order": 1,
          "kicker": "VISION",
          "phase": "vision",
          "title": "Draw 是什么",
          "summary": "Magic Hand 的独立图形/知识看板画布，用 prompt Agent 创建与编辑",
          "col": 0,
          "row": 0,
          "points": [
            "独立产品 /draw：流程图、知识看板与项目文档画布",
            "入口：Magic Hand 顶栏 Draw / 移动端 Draw tab；沿用 /__gate",
            "用户建图存浏览器 localStorage；内置项目看板随 repo 发布"
          ]
        },
        {
          "id": "shell",
          "order": 2,
          "kicker": "SHELL",
          "phase": "shell",
          "title": "入口与外壳",
          "summary": "独立 Vite 入口 + 路由 / 门禁 / draw-only 发布",
          "col": 1,
          "row": 0,
          "graph": "entry-shell"
        },
        {
          "id": "core",
          "order": 3,
          "kicker": "CORE",
          "phase": "render",
          "title": "数据 · 模型 · 布局",
          "summary": "DrawDocument / localStorage 存储 / graph-model / tree-layout",
          "col": 0,
          "row": 1,
          "graph": "model-layout"
        },
        {
          "id": "ux",
          "order": 4,
          "kicker": "UX",
          "phase": "interaction",
          "title": "交互 · 渲染 · 视觉",
          "summary": "无限平移缩放、多层穿透、Focus 阅读、键盘导航、卡片与连线",
          "col": 1,
          "row": 1,
          "graph": "interaction-ux"
        },
        {
          "id": "agent",
          "order": 5,
          "kicker": "AGENT",
          "phase": "agent",
          "title": "Agent 与 CRUD 工具链",
          "summary": "Prompt composer、magic-graph 契约、draw:crud CLI 与 benchmark",
          "col": 0,
          "row": 2,
          "graph": "agent-tools"
        },
        {
          "id": "recent",
          "order": 6,
          "kicker": "RECENT",
          "phase": "recent",
          "title": "最近在做什么",
          "summary": "归档与内置看板、Agent 速写/CRUD 优化、交互收尾、当前架构看板",
          "col": 1,
          "row": 2,
          "graph": "recent-work"
        }
      ],
      "edges": [
        {
          "from": "what",
          "to": "shell",
          "kind": "optional"
        },
        {
          "from": "shell",
          "to": "core",
          "kind": "optional"
        },
        {
          "from": "core",
          "to": "ux",
          "kind": "optional"
        },
        {
          "from": "ux",
          "to": "agent",
          "kind": "optional"
        },
        {
          "from": "agent",
          "to": "recent",
          "kind": "optional"
        }
      ]
    },
    "entry-shell": {
      "title": "入口与外壳",
      "subtitle": "独立 Vite 入口、路由、App 壳层与发布方式",
      "nodes": [
        {
          "id": "entry",
          "order": 1,
          "kicker": "ENTRY",
          "phase": "shell",
          "title": "独立 Vite 入口",
          "summary": "draw.html → draw/bootstrap.tsx，和主应用 bundle 隔离",
          "col": 0,
          "row": 0,
          "points": [
            "draw.html 独立 HTML entry；引入共享 styles/theme + draw.css",
            "draw-only 构建可单独产出 draw-*.js + draw-*.css",
            "不把 draw 模块导入主应用 bundle（旧后端 fallback 除外）"
          ]
        },
        {
          "id": "routing",
          "order": 2,
          "kicker": "ROUTE",
          "phase": "shell",
          "title": "路由与宿主",
          "summary": "server / Vite rewrite / 旧后端 fallback / Magic Hand 入口",
          "col": 1,
          "row": 0,
          "points": [
            "server/index.ts 对 /draw 返回 dist/draw.html",
            "Vite dev/preview：/draw → draw.html 重写",
            "旧后端：src/main.tsx lazy import draw/bootstrap",
            "Magic Hand 顶栏 Draw / 移动端 Draw tab 打开新标签页"
          ]
        },
        {
          "id": "shell",
          "order": 3,
          "kicker": "SHELL",
          "phase": "shell",
          "title": "DrawApp 壳层",
          "summary": "状态与事件编排中心：Board / expansion / camera / focus",
          "col": 0,
          "row": 1,
          "points": [
            "boards + activeBoard + expansion tree + camera + focus 状态",
            "ref 持有相机/焦点/指针运行态；回调保持稳定以便 memo",
            "loadDocument 切换 Board 并重建模型缓存"
          ]
        },
        {
          "id": "assets",
          "order": 4,
          "kicker": "RELEASE",
          "phase": "shell",
          "title": "构建与发布",
          "summary": "draw-only 隔离构建，先资产后 HTML，不重启后端",
          "col": 1,
          "row": 1,
          "points": [
            "dev:draw = Vite 独立端口；MAGICHAND_BUILD_OUT_DIR 隔离构建",
            "发布顺序：assets 先、draw.html 原子切换最后",
            "保留 public/ui-refresh.js；生产 /draw 受 /__gate 保护"
          ]
        },
        {
          "id": "access",
          "order": 5,
          "kicker": "POLICY",
          "phase": "shell",
          "title": "门禁与数据边界",
          "summary": "沿用 Magic Hand 访问控制，用户数据不进 repo",
          "col": 0,
          "row": 2,
          "points": [
            "与主应用同一套 /__gate 会话门禁",
            "用户图表/表格只存浏览器 localStorage，绝不提交 repo",
            "repo 只保留空的 default-document + curated 项目看板"
          ]
        }
      ],
      "edges": []
    },
    "model-layout": {
      "title": "数据 · 模型 · 布局",
      "subtitle": "从 JSON schema 到规范化、建模、树布局与相机",
      "nodes": [
        {
          "id": "schema",
          "order": 1,
          "kicker": "SCHEMA",
          "phase": "data",
          "title": "DrawDocument / DrawBoard",
          "summary": "图文档 schema 与 Board 元数据",
          "col": 0,
          "row": 0,
          "points": [
            "DrawDocument：version / title / subtitle / startGraph / phases / graphs",
            "DrawGraphDef：title / subtitle / nodes[] / edges[]",
            "DrawBoard：id / createdAt / updatedAt / revision / sessionId / lastAgent / archivedAt"
          ]
        },
        {
          "id": "node-edge",
          "order": 2,
          "kicker": "MODEL",
          "phase": "data",
          "title": "节点与连线",
          "summary": "卡片节点字段与同图 edge 引用",
          "col": 1,
          "row": 0,
          "points": [
            "node：id / order / kicker / phase / title / summary / col / row",
            "可选 optional / kind / label / points / graph / inputs-outputs-rules-gates-failures",
            "edge：from / to / kind(main|optional|feedback) / label；同图引用"
          ]
        },
        {
          "id": "normalize",
          "order": 3,
          "kicker": "VALIDATE",
          "phase": "data",
          "title": "校验与规范化",
          "summary": "容错布局、严格图引用与损坏保护",
          "col": 0,
          "row": 1,
          "points": [
            "normalizeGraphDocument：唯一 node id、phase 补全、自动 col/row",
            "清理悬空 node.graph、非法 edge、自环；限制 30 graphs / 80 nodes / 200 edges",
            "缺失 coords 自动网格放置；startGraph fallback 到第一个图"
          ]
        },
        {
          "id": "store",
          "order": 4,
          "kicker": "STORE",
          "phase": "data",
          "title": "localStorage Store",
          "summary": "magichand.draw-boards.v1 + 内置项目看板注入",
          "col": 1,
          "row": 1,
          "points": [
            "boards + activeBoardId 持久化；读取时规范化",
            "内置项目看板按 id 注入一次并首次激活；不覆盖用户 Board",
            "归档保护：不会让 store 全部处于 archived"
          ]
        },
        {
          "id": "model",
          "order": 5,
          "kicker": "MODEL",
          "phase": "render",
          "title": "图模型与派生层",
          "summary": "graph-model 生成显式子图 / points / 自动详情层",
          "col": 0,
          "row": 2,
          "points": [
            "graph-model.ts：phase 标签、grid geometry、node rect、模型缓存",
            "node.graph → 显式子图；points → bullet-card 子层",
            "leaf 自动派生 contract detail graph；contract → item graph"
          ]
        },
        {
          "id": "layout",
          "order": 6,
          "kicker": "LAYOUT",
          "phase": "render",
          "title": "树布局与相机",
          "summary": "单行每 depth、独立 bus lanes、平滑 camera",
          "col": 1,
          "row": 2,
          "points": [
            "tree-layout.ts：每层一行，多分支并排；LINK_LANE_GAP=12 / EDGE=14",
            "正交树连线走独立 gutter 与水平 bus，避免交叉/重叠",
            "layer-scene.ts：fit / focus / span；展开/切换只平移不改 scale"
          ]
        },
        {
          "id": "scale",
          "order": 7,
          "kicker": "SCALE",
          "phase": "render",
          "title": "显式缩放与兼容",
          "summary": "--draw-scale 驱动几何与字号，保持清晰",
          "col": 0,
          "row": 3,
          "points": [
            "显式计算世界尺寸 × scale 与字体 calc(px × scale)，不用 CSS zoom hack",
            "translate3d 只做平移；线宽 1px non-scaling-stroke",
            "Chrome / Safari / iPadOS 字体随 scale 清晰放大"
          ]
        },
        {
          "id": "archive",
          "order": 8,
          "kicker": "ARCHIVE",
          "phase": "data",
          "title": "归档 / 切换 / 持久化",
          "summary": "Board 级别的归档恢复与安全回退",
          "col": 1,
          "row": 3,
          "points": [
            "archive / restore 保留完整 graph 内容与 archivedAt",
            "归档活动 Board 自动切到下一个 active；至少保留一个 active",
            "Board 切换、revision、sessionId、lastAgent 都持久化"
          ]
        }
      ],
      "edges": []
    },
    "interaction-ux": {
      "title": "交互 · 渲染 · 视觉",
      "subtitle": "画布手势、多层穿透、Focus、键盘与 Magic Hand 视觉语言",
      "nodes": [
        {
          "id": "canvas",
          "order": 1,
          "kicker": "CANVAS",
          "phase": "interaction",
          "title": "平移与缩放",
          "summary": "平滑 pan、触摸惯性、显式 zoom 与记住 scale",
          "col": 0,
          "row": 0,
          "points": [
            "整张画布可拖拽（卡片也可起拖）：4px 鼠标 / 6px 触摸 slop",
            "滚轮/双指默认平移；Shift 横移；pinch/Ctrl-wheel 不缩放",
            "DOM translate3d 直写 + coalesced 采样 + 触摸摩擦惯性",
            "缩放仅顶栏 −/+/Fit；localStorage 记住上次 scale"
          ]
        },
        {
          "id": "drill",
          "order": 2,
          "kicker": "DRILL",
          "phase": "interaction",
          "title": "多层穿透",
          "summary": "点击 node.graph 卡片进入子图，面包屑/返回返回",
          "col": 1,
          "row": 0,
          "points": [
            "点击卡片展开子图；breadcrumb / Esc 回退一层",
            "单个展开为默认（MULTI_EXPAND_ENABLED=false 暂禁多分支）",
            "展开保持当前 scale，仅平移相机聚焦；卡片保持稳定"
          ]
        },
        {
          "id": "focus",
          "order": 3,
          "kicker": "FOCUS",
          "phase": "interaction",
          "title": "Focus 阅读面板",
          "summary": "从卡片 morph 到 130% 阅读面板",
          "col": 0,
          "row": 1,
          "points": [
            "卡片 rect → ~1064×686 阅读面板；背景模糊、顶栏隐藏",
            "标题 32.5px / 正文列表 16.9px；Prev/Next、复制、Esc、遮罩关闭",
            "移动端全屏面板；空 detail 不渲染空段落/占位"
          ]
        },
        {
          "id": "keyboard",
          "order": 4,
          "kicker": "KEYS",
          "phase": "interaction",
          "title": "键盘导航",
          "summary": "方向键空间导航 + 聚焦自动展开 + 安全边距",
          "col": 1,
          "row": 1,
          "points": [
            "↑↓←→ 空间导航；Tab/方向键 focus 非 item 卡片自动展开",
            "安全区：左右 20% / 上下 15%，自动避开顶栏",
            "Enter 打开 item Focus；输入框保留原生键盘行为"
          ]
        },
        {
          "id": "cards",
          "order": 5,
          "kicker": "CARDS",
          "phase": "interaction",
          "title": "卡片与密度",
          "summary": "228×92 紧凑 plate + 50–300% 密度 + 超紧凑模式",
          "col": 0,
          "row": 2,
          "points": [
            "228×92 卡片：ordinal、status pill、两行 prompt、hairline footer",
            "hover lift 2px；focus 1.5px 黄色 --highlight ring",
            "密度 50–300%；超紧凑标题-only 自适应宽高（24/36px 高）"
          ]
        },
        {
          "id": "links",
          "order": 6,
          "kicker": "LINKS",
          "phase": "interaction",
          "title": "连线与视觉",
          "summary": "1px 恒宽线、直线树通道、hover 命中区",
          "col": 1,
          "row": 2,
          "points": [
            "同图 S 曲线 / 同排直线；1px stroke + hover 1.4px",
            "树连线正交直线 + bus lanes + 端点圆点",
            "超紧凑标题用 paper 底色遮挡跨列直线；无箭头/标签"
          ]
        },
        {
          "id": "topbar",
          "order": 7,
          "kicker": "TOPBAR",
          "phase": "interaction",
          "title": "顶栏与 Graph 切换",
          "summary": "透明浮层 + 玻璃胶囊；全层级 graph 下拉",
          "col": 0,
          "row": 3,
          "points": [
            "透明浮层 + 玻璃胶囊，控件默认 130% 缩放",
            "图名在所有层级可点击：切换 Board / 新建 / 归档恢复",
            "编辑图表、超紧凑、密度、缩放 −/+/Fit、Day/Night"
          ]
        },
        {
          "id": "archive",
          "order": 8,
          "kicker": "ARCHIVE",
          "phase": "interaction",
          "title": "归档与恢复面板",
          "summary": "归档 Board 不丢内容，可从归档面板恢复",
          "col": 1,
          "row": 3,
          "points": [
            "Board 下拉里归档；归档 active 自动切下一个 active",
            "「已归档 N」面板恢复；最后 active 保护",
            "归档内容保留完整 nodes/edges 与元数据"
          ]
        }
      ],
      "edges": []
    },
    "agent-tools": {
      "title": "Agent 与 CRUD 工具链",
      "subtitle": "Prompt 编辑闭环、输出契约、本地 CRUD CLI 与 benchmark",
      "nodes": [
        {
          "id": "composer",
          "order": 1,
          "kicker": "PROMPT",
          "phase": "agent",
          "title": "Prompt Composer",
          "summary": "底部 Magic Hand 风格 prompt 空间，直接改图",
          "col": 0,
          "row": 0,
          "points": [
            "「编辑图表」开关；Board 选择器 + 新建（+）",
            "新 Board 自动创建 Magic Hand session（图表 · title）",
            "空图用精简 sketch contract；状态 pill 显示 queued/running/outcome"
          ]
        },
        {
          "id": "pipeline",
          "order": 2,
          "kicker": "FLOW",
          "phase": "agent",
          "title": "Agent 调用链",
          "summary": "复用 Magic Hand Agent API，板级 session",
          "col": 1,
          "row": 0,
          "points": [
            "POST /api/sessions → POST /api/tasks（mode=inherit）",
            "SSE /api/events 等待完成，失败回退 /api/state polling",
            "404/409 自动重建 session；超时/错误保留原图与 prompt"
          ]
        },
        {
          "id": "contract",
          "order": 3,
          "kicker": "REPLY",
          "phase": "agent",
          "title": "magic-graph 契约",
          "summary": "只接受 fenced magic-graph JSON + magic-meta",
          "col": 0,
          "row": 1,
          "points": [
            "JSON 顶层 version / title / subtitle / startGraph / phases / graphs",
            "节点/边必填与引用规则写入 prompt；最小字段可自动补齐",
            "parseGraphAgentReply 支持 magic-graph / JSON fence / raw fallback"
          ]
        },
        {
          "id": "safety",
          "order": 4,
          "kicker": "GUARD",
          "phase": "agent",
          "title": "安全与容错",
          "summary": "严格校验输出，不破坏当前图",
          "col": 1,
          "row": 1,
          "points": [
            "normalizeGraphDocument 校验 node/edge/graph 引用与大小上限",
            "无效 JSON、无效图、API 错误 → 保留原图/原 prompt",
            "请求中禁用输入；关闭 composer 不影响任务继续应用"
          ]
        },
        {
          "id": "crud",
          "order": 5,
          "kicker": "TOOL",
          "phase": "agent",
          "title": "draw:crud CLI",
          "summary": "给 agent 的快速本地 CRUD 工具（单命令 + batch）",
          "col": 0,
          "row": 2,
          "points": [
            "create / list / get / find / add-* / update-* / delete-* / archive / validate",
            "batch：一次读入内存执行多条操作最后写一次；失败不改文件",
            "自动识别 store/board/document；仅操作本地 JSON 文件"
          ]
        },
        {
          "id": "guide",
          "order": 6,
          "kicker": "DOCS",
          "phase": "agent",
          "title": "AGENTS 快速指南",
          "summary": "draw/AGENTS.md 同步到 repo 各处入口",
          "col": 1,
          "row": 2,
          "points": [
            "draw/AGENTS.md：最小数据模型 + 命令 + 数据政策 + pitfall",
            "同步 root AGENTS / README / ARCHITECTURE；类型/命令/bench 测试",
            "agent 先读指南即可操作 draw 文件，无需读全源码"
          ]
        },
        {
          "id": "bench",
          "order": 7,
          "kicker": "BENCH",
          "phase": "agent",
          "title": "Agent 速写 / CRUD Benchmark",
          "summary": "prompt 与 CRUD 工具化都有可复跑基准",
          "col": 0,
          "row": 3,
          "points": [
            "sketch prompt：1328 → 853 字符（-35.8%），输出契约收紧",
            "CRUD context：5 docs → AGENTS（-85.9% tokens）",
            "tool calls 34 → 4（-88.2%）；CRUD 1.26ms vs 1.45ms 基线",
            "README/tests 同步；结果输出到 ../reports/"
          ]
        }
      ],
      "edges": []
    },
    "recent-work": {
      "title": "最近在做什么",
      "subtitle": "最近迭代、当前焦点与接下来的边界",
      "nodes": [
        {
          "id": "current",
          "order": 1,
          "kicker": "NOW",
          "phase": "recent",
          "title": "当前 · 本看板",
          "summary": "新增内置看板「Draw · 总览、架构与进展」",
          "col": 0,
          "row": 0,
          "points": [
            "board id：builtin_draw_architecture，注入一次即可在 /draw 打开",
            "与 UIkit Summary / UILab Todo 同为 curated 项目看板",
            "不覆盖用户 Board；首次注入后自动激活展示"
          ]
        },
        {
          "id": "recent-data",
          "order": 2,
          "kicker": "RECENT",
          "phase": "recent",
          "title": "最近 · 看板与数据治理",
          "summary": "从内置文档到用户数据隔离、归档与注入机制",
          "col": 1,
          "row": 0,
          "points": [
            "archive / restore + 归档面板 + 最后 active 保护",
            "清理 repo 中历史用户图/表格；保留 default 空文档 + 数据政策",
            "curated 内置看板注入机制：UIkit 汇总、UILab P0–P2 Todo"
          ]
        },
        {
          "id": "recent-agent",
          "order": 3,
          "kicker": "RECENT",
          "phase": "recent",
          "title": "最近 · Agent 效率优化",
          "summary": "速写 prompt 收紧 + CRUD 指南/CLI/benchmark",
          "col": 0,
          "row": 1,
          "points": [
            "空白新图改为 compact sketch contract，最小字段自动补齐",
            "新增 draw/AGENTS.md + draw:crud / batch CLI + 6+ 测试",
            "draw:crud:bench 量化上下文、工具调用、输出和延迟"
          ]
        },
        {
          "id": "recent-ux",
          "order": 4,
          "kicker": "RECENT",
          "phase": "recent",
          "title": "最近 · 交互与视觉收尾",
          "summary": "Focus 边距、卡片压缩、连线、键盘与平移",
          "col": 1,
          "row": 1,
          "points": [
            "Focus 安全区左右 20% / 上下 15%；空内容不渲染占位",
            "隐藏独立层级标签；卡片压缩 228×92；键盘自动展开",
            "树连线改直线 + bus lanes；超紧凑标题自适应/遮挡直线",
            "显式缩放修复模糊/Safari 字体；触摸惯性 + 平移丝滑"
          ]
        },
        {
          "id": "recent-ui",
          "order": 5,
          "kicker": "ECOSYSTEM",
          "phase": "recent",
          "title": "并行生态 · UILab",
          "summary": "相邻独立产品 /UILab 与 draw 内置看板互相引用",
          "col": 0,
          "row": 2,
          "points": [
            "UILab：组件库浏览/收集/重组 + 无限画布 + Agent，外部 ui-component-skill",
            "Magic Hand 顶栏与移动端已暴露 UILab 入口",
            "/draw 内置 UIkit 汇总看板 + UILab P0–P2 Todo 建议"
          ]
        },
        {
          "id": "quality",
          "order": 6,
          "kicker": "QUALITY",
          "phase": "recent",
          "title": "质量保障",
          "summary": "类型检查、单测与多端浏览器验证",
          "col": 1,
          "row": 2,
          "points": [
            "Vitest：boards/archive/graph/edge routing/card mode/scale/CRUD",
            "draw-crud benchmark + prompt 契约/build 校验",
            "Playwright：桌面/移动端交互、focus、键盘、平移与发布 dist 验证"
          ]
        },
        {
          "id": "next",
          "order": 7,
          "kicker": "NEXT",
          "phase": "next",
          "title": "边界与后续",
          "summary": "保持简单稳定，同时预留扩展点",
          "col": 0,
          "row": 3,
          "optional": true,
          "points": [
            "多分支展开保留代码但 MULTI_EXPAND_ENABLED=false，暂不启用",
            "内置看板继续作为项目文档；用户自建 Board 仍只存本地",
            "继续完善 Agent 输出契约、CRUD 工具与看板注入体验"
          ]
        }
      ],
      "edges": []
    }
  }
}
