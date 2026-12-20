# Magic Hand — prompt forest

一个面向 **DeepSeek Harness（DSH）** 的本地项目地图。

它把“正在做的事”画成一片森林：每棵树是一个 DSH session，节点可以是用户提出的 task、人插入的 note，或 agent 产出的结果（例如一张表）。上下文相同就继续同一个 session；结果和 note 也会长成节点；agent 会读取新加入的人类 note，并决定是否回应或扩展。左侧的胶囊、发丝贝塞尔连线、bloom 云、悬停弹簧和点击卡片后的 FLIP 聚焦，来自对 DMCG Archive 节点树的视觉拆解。

![Magic Hand prompt forest](docs/screenshots/forest.png)

> 这是独立 web app，不是 DSH 内置页面。它通过官方 `dsh --profile sdk` 的 stdio JSON-RPC 连接本机 DSH。视觉参考归 DMCG 所有；本仓库只复用了可观察的视觉语法和运动参数。

---

## 快速开始

要求：Node.js 22+（当前在 Node 24 上开发），npm。live 模式还需要本机可运行的 `dsh`。

```sh
cd magichand-new
npm install

# 先看 UI / 不调用模型（推荐第一次启动）
npm run dev:demo

# 打开 http://127.0.0.1:5173
```

真实 DSH：

```sh
# 自动检测：DSH 可用则使用 live，否则回退 demo
npm run dev

# 强制真实 DSH；SDK 初始化失败时直接报错
npm run dev:live
```

如果 DSH 环境还没装 SDK profile，`dsh --profile sdk` 会按 DSH 自己的模板初始化；如果想隔离测试，可以设置 `MAGICHAND_DSH_HOME`（见 `.env.example`）。DSH 会话与凭据由 DSH 管理，本项目不会读取模型 API key。

生产构建：

```sh
npm run build
npm start          # http://127.0.0.1:4318，同时提供 API 与构建后的前端
```

需要临时从公网测试时，不要直接暴露本机 DSH。服务始终只 bind `127.0.0.1`，公网通过本机 nginx 反代或隧道进入；项目内置单管理员密码保护和公网使用说明，见 [公网测试](docs/public-testing.md)。

## 它在做什么

- **一棵树 = 一个 DSH session**。树胶囊显示节点数、最新状态、todo 进度和最新节点摘要；点击后展开整棵树。
- **一个节点 = 一次 task / human note / result**。卡片展示模型提炼的 intent / outcome 摘要、状态、todo 进度；prompt 原文放在 hover caption 和 Focus 里，不占卡片主体。
- **结果节点**：agent 把独立的表格用 `magic-table` 围栏标出，应用解析后把它提升为独立的 result node；画布卡片显示迷你表格，Focus 显示完整表格。
- **人类 note**：输入框切到 **Note** 后可以随时插入节点。当前树忙时它先排队，空闲后自动交给 agent 阅读；如果 agent 认为需要行动，回复会成为该 note 的 result；如果不需要，回复 `No action needed.`。
- **Continue** 继承当前树的 DSH session；普通新任务的 `parentId` 是最近一个 task / note（结果节点不改变对话链）。
- **New tree** 创建新的 DSH session 和新的树根。
- **Forest** 胶囊回到森林索引：相机飞向中部，只保留树根胶囊；点任意树根再展开。
- **Focus**：点击卡片从原矩形弹到 `940×559` 阅读面板，画布 `blur(34px) / opacity(.4)`。prompt 和 result 现在用 GFM Markdown 渲染（粗体、列表、代码、链接、表格）；note 的 prompt/response 分栏标识。Focus 不再带插画背景，改为全宽纸面阅读列。Esc / 背景 / ✕ 关闭。
- **排版**：顶栏 `Aa − 100% +`（窄屏在 Runtime 面板内）提供 90%–120% 的全局字号缩放，保存在 localStorage。卡面和 Focus 均已去掉程序化几何底纹，保留低对比纸面色及状态层。
- 顶栏 **Activity** 显示全森林 in-flight 数量；活动面板跨树列出正在运行 / 排队的任务和最近结果，点击任一任务切换到对应树。
- 滚轮与拖动画布可平移；桌面树在 ≤900px 时退化为手机列表（和参考页一样，不在手机上画树）。

### 输入语义

底部输入框有三种模式：

| 模式 | 行为 | DSH 映射 |
|---|---|---|
| Continue | 继承当前树的上下文，新任务成为子节点 | 同一个 DSH `sessionId` 追加 prompt |
| New tree | 独立上下文，新树根 | 新 DSH `sessionId` |
| Note | 插入一个人工节点；空闲时立刻交给 agent，忙时排队 | 同一个 `sessionId` 追加带说明的 prompt |

“同一个 DSH session 一次只跑一个 active turn”仍是当前版本的明确限制。普通任务和 note 不能并发；note 会在当前 turn 结束后按顺序被 agent 读取。运行中的树禁用 Continue，但仍可继续插入 note 排队。

## 架构

```text
React 19 + Vite
        │  REST + SSE
        ▼
Express (127.0.0.1:4318)
        │  state / task queue / SSE
        ▼
DshBridge ── stdio, newline-delimited JSON-RPC ──► dsh --profile sdk
        │                                         │
        ▼                                         ▼
.magichand/state.live.json              DSH session / tool / model
```

- demo 模式使用 `server/demo-runtime.ts`，不启动 DSH、不发模型请求。
- live 模式使用真实 SDK 的 `session/prompt`、`session/resume` 和 `session.event`；`todo/write` 与 `tool/call` 会回填到任务节点。
- DSH SDK profile 启动时加载 [`server/map-protocol.yml`](server/map-protocol.yml)：要求 agent 在回答末尾附 `magic-meta`（intent / outcome），并把独立结果表放进 `magic-table` 围栏。应用解析后剥离元数据、写入摘要字段，并把表提升为 result node。
- SSE 在每次状态变化时推送完整 `ForestState`（当前规模很小，先保证实现简单、状态一致）。

详细的 UI/motion 拆解见 [`docs/ui-teardown.md`](docs/ui-teardown.md)，DSH 协议与事件折叠见 [`docs/dsh-bridge.md`](docs/dsh-bridge.md)，公网测试步骤见 [`docs/public-testing.md`](docs/public-testing.md)。

## 目录

```text
magichand-new/
├── src/
│   ├── App.tsx
│   ├── components/        ForestCanvas, BloomLayer, TaskCard, FocusOverlay, Composer, ...
│   ├── hooks/             useSpringValue, useForest, useElementSize, useViewportSize
│   ├── lib/               motion.ts, layout.ts, format.ts
│   └── styles.css
├── server/
│   ├── index.ts           Express API, SSE, task dispatch, event folding
│   ├── access.ts          password gate, login pages, cookie sessions, origin policy
│   ├── password.ts        scrypt password hash + auth file
│   ├── store.ts           sessions / nodes / scheduling state
│   ├── dsh-bridge.ts      dsh --profile sdk stdio JSON-RPC client
│   ├── demo-runtime.ts    simulated task execution
│   └── demo-seed.ts       three-tree demo forest
├── shared/                types + title derivation
├── tests/                 unit tests
├── docs/                  teardown + integration notes + screenshots
└── .env.example
```

## 配置

| 变量 | 默认 | 含义 |
|---|---|---|
| `MAGICHAND_MODE` | `auto` | `auto` / `demo` / `live` |
| `MAGICHAND_DSH_BIN` | `dsh` | DSH 可执行文件 |
| `MAGICHAND_DSH_HOME` | 未设置 | 给子进程设置独立的 `DSH_HOME` |
| `MAGICHAND_PROVIDER` | `deepseek-official` | SDK `initialize.provider` |
| `MAGICHAND_MODEL` | `deepseek-flash` | SDK `initialize.model` |
| `MAGICHAND_EFFORT` | `high` | SDK `reasoningEffort` |
| `MAGICHAND_WORKDIR` | API 进程 cwd | DSH session 的工作目录 |
| `MAGICHAND_STORE_DIR` | `.magichand/` | 本地状态目录（demo/live 分文件保存） |
| `MAGICHAND_AUTH_FILE` | `.magichand/auth.json` | 单管理员密码哈希文件 |
| `MAGICHAND_PUBLIC_ORIGINS` | 未设置 | 可选；逗号分隔的公网 origin 白名单 |
| `PORT` | `4318` | API / 生产页面端口 |

把 `.env.example` 复制为 `.env` 即可覆盖这些值（真实 shell 环境变量优先；`.env` 已加入 `.gitignore`）。实际系统里 DSH 的工具权限仍由 DSH 的 policy、sandbox 和审批机制决定。本仓库只透传 prompt 和事件，不绕过它们。

## 密码管理

- 初次使用：本地打开 app → 右上角 `Runtime` → `Password & access`（或直接访问 `/__gate`）→ 设置 12 位以上密码。
- 设置后，所有浏览器都必须通过 `/__gate` 登录；登录会话是 12 小时 HttpOnly / SameSite=Lax cookie。
- 再次进入 `Runtime → Password & access` 可以改密码或退出登录；改密码会让所有其他浏览器立刻失效。
- 密码使用带随机盐的 scrypt 哈希保存到 `.magichand/auth.json`（权限 `0600`），不保存明文。
- 为了防止共享给公网测试者后被改密：**修改密码只允许从 localhost 发起**；公网登录者只能退出自己的会话。
- 同一 IP 连续 5 次输错会被限速 5 分钟。
- 忘记密码：先停掉 API 和公网入口（隧道或 nginx 路由），删除 `MAGICHAND_AUTH_FILE`（默认 `.magichand/auth.json`），重启后在 localhost 重新设置。删除前确保服务未暴露到公网。
- 没有密码时只允许 localhost 访问；任何非 loopback Host 都会 403。服务永远只 bind `127.0.0.1`，公网入口由本机 nginx 或隧道提供。

## 公网测试（简要）

1. 先构建并启动生产服务：`npm run build && npm start`（前端和 API 都在 `4318`；不要暴露 Vite 开发服务器）。
2. 在本机打开 `http://127.0.0.1:4318`，进入 `Runtime → Password & access`，设置管理员密码。
3. 用 Cloudflare Tunnel、ngrok、Tailscale 等把这个 localhost 端口发布出去，例如：
   ```sh
   cloudflared tunnel --url http://127.0.0.1:4318
   ```
   项目不会自动启动隧道。
4. 打开隧道 URL，用刚设置的密码登录。浏览器拿到 12 小时会话 cookie。
5. 如果隧道改写了 `Host` / `X-Forwarded-Host` 导致 POST 被 403，把公开 URL 的 origin 填进 `MAGICHAND_PUBLIC_ORIGINS`。

只测 UI 时使用 `MAGICHAND_MODE=demo`；测试真实 DSH 时至少使用独立工作区和独立 DSH home，并且只分享给受信任的测试者。完整命令、风险、验证和清理步骤见 [public-testing.md](docs/public-testing.md)。

## 当前主机部署（your-host.example）

本机通过 nginx 把 `https://your-host.example/` 反代到 `127.0.0.1:4318`：

- PM2 app：`magichand`，配置见 [`ecosystem.config.cjs`](ecosystem.config.cjs)；
- 运行模式：`live`，工作区 `/workspace`，使用本机主 DSH home（共享本机 DSH 会话存储）；
- 生产密码：`.magichand/auth.json`（git 忽略，scrypt 哈希）；修改密码仍只允许从 localhost；
- nginx：`/etc/nginx/sites-available/example-site` 中 `your-host.example` 原上游是 `127.0.0.1:4000`（the host app），现改为 `127.0.0.1:4318`；`/api/events` 单独关闭 proxy buffering；
- 旧应用进程仍在 `127.0.0.1:4000` 运行，nginx 配置备份在 `/workspace/nginx-backups/` 和主机上的 `/etc/nginx/sites-available/site.before-magichand`。

更新代码后重启：

```sh
npm run build
pm2 startOrReload ecosystem.config.cjs --only magichand --update-env
pm2 logs magichand
```

回滚域名（需要本机 root 权限）：恢复 `/etc/nginx/sites-available/example-site` 的备份并 reload nginx；`magichand` 进程可以继续运行。

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/state` | 当前森林状态 |
| GET | `/api/events` | SSE，事件名 `state` |
| POST | `/api/tasks` | `{ prompt, mode: "inherit" \| "new", sessionId? }` |
| POST | `/api/notes` | `{ sessionId, content }`；创建 human note 并自动排队 |
| POST | `/api/approvals/:id` | `{ decision: "allowed-once" \| "rejected" \| "cancelled" }` |
| GET | `/api/health` | 运行模式与状态 |

## 已实现 / 已验证

- UI：首屏、悬停、bloom 进/退场、缩放到父节点、hover 避让、focus FLIP、森林索引、相机飞行、wheel + drag 平移、手机列表。
- 项目地图：task / note / result 三种节点；模型生成的 intent / outcome 摘要；`magic-table` 结果节点；人类 note 自动排队并由 agent 读取；树胶囊和 Activity 面板同步显示摘要。
- 可读性：prompt/result 的 GFM Markdown 渲染（粗体/列表/代码/链接/表格），卡片和标签显示纯文本摘要；90%–120% 全局字号缩放；卡面和 Focus 背景简化。
- 任务可观测性：节点卡片直接透出摘要 / 状态 / 运行活动；树胶囊显示每个 session 的实时状态与最新摘要；全局 Activity 面板汇总并行任务并支持跨树切换；手机端同步显示。
- 输入：Continue 继承、New tree、Note、submit 后收拢、busy 状态禁用、错误 toast、审批条。
- 公网保护：单管理员密码（scrypt + 随机盐）、首次设置、修改密码、退出登录、HttpOnly session cookie、登录限速、Origin 白名单；无密码时拒绝非 loopback Host。
- 生产部署：`https://your-host.example/` 经 nginx 反代到 `127.0.0.1:4318`，PM2 进程 `magichand` 使用 Live DSH；已通过公网验证密码登录、真实任务执行与 SSE 推送。
- 真实 DSH（隔离 home、`live`）：
  - prompt 执行，节点 running → done；
  - 同 session 继续，返回值带有上一轮上下文（`MAGICHAND_LIVE_OK_2`）；
  - `todo_write` → todo rail / focus panel 中的 AGENT TODO；
  - bash tool → tool activity 与结果回填；
  - API 重启后 `session/resume` 恢复上下文，继续追问得到 `MAGICHAND_BASH_OK_RESUMED`。
- `npm test`：61 个单测（含密码 gate 的 HTTP 测试、map protocol 解析、note 队列与结果节点 store 行为）。
- `npm run build`：生产构建通过。

## 截图

- [首屏：三棵 demo 树与信息卡片](docs/screenshots/forest.png)
- [地图：摘要卡片、结果节点与人类 note](docs/screenshots/map-tree.png)
- [Focus：Markdown 阅读视图](docs/screenshots/map-markdown-focus.png)
- [排版：120% 字号](docs/screenshots/text-size.png)
- [森林索引：每个 session 的状态与最新摘要](docs/screenshots/forest-index.png)
- [运行态：Working 进度、最新活动、完整 prompt 悬停](docs/screenshots/hover.png)
- [并行活动：Activity 面板](docs/screenshots/activity.png)
- [聚焦：全宽 Markdown 阅读面板](docs/screenshots/focus.png)
- [输入：Continue / New tree / Note](docs/screenshots/composer.png)
- [手机：信息卡片列表](docs/screenshots/mobile.png)
- [手机：森林索引与树摘要](docs/screenshots/mobile-forest.png)
- [真实 DSH：todo_write + tool activity](docs/screenshots/live-todo.png)
- [密码登录](docs/screenshots/login.png)
- [首次设置密码](docs/screenshots/password-setup.png)
- [密码管理](docs/screenshots/password-manage.png)

## 已知边界

- 一个 DSH session 同时只运行一个 turn；普通任务不能排队，但人类 note 会自动排队；没有取消、per-session close。
- 不支持从旧节点 fork 新树；SDK 层面的 `session/fork` 不是当前 SDK profile 的公开方法。
- 不发送图片/文件附件；不处理 `user-question/ask`；没有模型 / effort 的 UI 切换。
- 只列出由本 app 创建并保存在 `.magichand/state.live.json` 的树，不读取本机已有的 DSH session 列表。
- 卡片以低对比纸面色作底，主体是摘要 / 状态 / 活动信息层；Focus 使用全宽纸面阅读列，不带插图。
- 悬停避让使用距离力场近似，不是原页面捕获的 60 卡布局。
- 没有 token 级流式文本；工具与 todo 活动是实时/step 级的。
- 审批 UI 已接线，但 workspace-write 下的最小 bash 测试不需要审批，因此不同工具的审批边缘路径仍需更多验证。
- 默认只 bind `127.0.0.1`，面向本地单用户；没有多用户账号隔离。公网测试使用单管理员密码，所有测试者共享一个森林、DSH session 和工作区；没有密码时任何非 loopback Host 都会被拒绝。
- 密码 gate 不会把访问者区分成不同用户，也不隔离浏览器到 DSH workspace 的权限；所有登录者共享同一份数据。登录 session 只保存在 API 进程内存中，重启后需要重新登录。
- 密码修改仅允许从 localhost 发起；公网无法改密码。同一份 `MAGICHAND_AUTH_FILE` 不建议被多个正在运行的实例同时管理，密码变更后请重启其他实例。

进一步的限制与下一轮路线见 [`docs/dsh-bridge.md`](docs/dsh-bridge.md)。

## 测试

```sh
npm test
npm run typecheck
npm run build
```

`tests/` 覆盖：cubic-bezier、damped spring、bloom 时间线、focus rect、布局 slot 与树关系、store 状态机、demo seed、标题派生、map protocol 解析（metadata/表格）、note 创建与排队、访问 gate 的密码哈希 / 首次设置 / cookie / 登录限速 / 修改密码 / 过期行为。

## 设计来源

- UI / motion：DMCG Archive 节点树（`dmcg.co/archive`），以及随任务提供的只读 capture log 和 reference HTML。
- 协议：DeepSeek Harness `0.2.2-rc.1` 的官方 SDK stdio 文档和本机 `dsh --profile sdk` 实测。
