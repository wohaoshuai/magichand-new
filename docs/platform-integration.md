# 接入一个新的 agent 平台

Magic Hand 的核心（树 / 节点 / 调度 / UI）不依赖某一个模型平台。把一个新的 agent 平台接进来，只需要在桥接层完成一次映射；之后同一套 session 继承、同树多任务、断点续跑和上下文传递都会直接可用。

本文是面向任意平台的通用接入顺序和一次性优化清单，不是某个平台的协议规范。具体平台的调用方式（CLI、HTTP、SDK）放在它自己的适配器里即可，核心代码不需要跟着平台变化。

## 1. 最小映射

先把平台概念翻译成 Magic Hand 的两个对象：

| Magic Hand | 平台侧 | 说明 |
|---|---|---|
| 一棵树 `SessionRecord` | 一个会话 / chat / thread | 树的 `dshSessionId` 对应平台会话 id |
| 一个节点 `TaskNode` | 一次 turn / 一次 prompt | 节点状态由平台事件或调用结果回填 |
| Continue | 向同一会话继续发消息 | 由平台自己保留对话历史 |
| New tree | 新建一个会话 | 新的树根 |
| 节点 `＋` / Note | 在同一棵树里追加一条输入 | 交给 agent 时附带树位置上下文 |
| `thought` / `result` | 本地节点 | thought 不调用模型；表格结果提升为独立 result node |

核心只需要一个稳定的桥接接口：

```text
initialize()                      握手，声明适配器名称/能力
session/prompt(sessionId, text)   向会话发送 prompt
session/resume(sessionId)         启动时恢复历史会话
shutdown()                        退出并清理子进程
session.event(sessionId, event)   通知：assistant 文本、tool call、todo、turn 结束
session.status(sessionId, status) 通知：running / idle
approval/request                  平台允许把审批转为回调时使用
```

如果平台没有 stdio JSON-RPC，也可以写 HTTP 适配器；只要把它翻译成上面的调用和事件，前端与调度层无需改动。

## 2. 必须对接的基础能力

按这个顺序接入，前四项做完就已经能正常聊天、看状态和恢复历史：

1. **会话创建与继续**：`session/prompt` 能用同一个会话 id 追加输入，平台保留上下文；首次出现未知 id 时能创建会话。
2. **prompt 生命周期**：知道一次 turn 何时开始、何时结束（completed / max-tokens / error / cancelled），并把错误原文保留到节点。
3. **事件折叠**：把平台的 assistant 文本、工具调用（名称 + 命令/参数摘要）、todo 写回映射成 `assistant/message`、`tool/call`、`todo/write`、`turn/end`。这是卡片状态、Working 计时和 Focus 活动的基础。
4. **历史恢复**：API 重启后能 `session/resume` 既有平台会话；恢复失败时不要直接把任务判死，交给上层 fork 或带进度重试。
5. **元数据协议**：启动时给 agent 叠加 `magic-meta`（intent / outcome）与 `magic-table` 围栏约束，解析后剥离元数据并提升结果节点；只在真正新建的会话里注入协议说明，避免每轮重复污染上下文。

## 3. 同树多任务与上下文继承

一个平台会话通常同时只能跑一个 active turn；Magic Hand 不因此阻塞整棵树：

- **优先继承**：节点默认沿父节点链找到最近的执行会话，空闲时直接复用，继承完整对话历史。
- **忙时 fork**：首选会话忙或不可恢复时，为这个节点新建一个会话，并注入：
  - 整棵树的 outline（`◆` 标出当前节点）和 root → … → 当前节点的路径；
  - 当前 active tasks 列表（谁在做什么），要求 agent 先判断能否安全并行，有冲突就只说明需要等待什么；
  - 分支路径上的已完成祖先和近期完成节点的 outcome / result，结果表给出标题和行列数。
- **原生 fork（平台支持时）**：如果平台能从已有会话的最近已完成 turn 分叉出新会话，就传 `forkFromSessionId` 让新会话直接继承真实对话，而不是只靠 prompt 塞上下文。平台不支持时自动退回“新会话 + 完整 prompt 上下文”，行为保持不变。
- **已继承的 fork 不重复注入**：fork 会话如果已在更早的节点收到过整棵树上下文，后续节点直接复用它的对话历史，只保留 prompt 本体和共享树板指针，避免每轮叠一遍大纲。
- **共享实时树板**：每个未归档的树把全部节点、状态、进行中的部分输出、todo、最近活动写成 Markdown 快照到 `.magichand/boards/<sessionId>.md`，状态变化时节流刷新、原子替换；prompt 里给出路径，并行任务可以按需读取最新状态，而不是依赖派发时的旧快照。
- **重启与中断续跑**：正在运行的任务在服务停止或崩溃时保存为可续跑状态，保留部分 result、activity、todo 和原执行会话；重启后优先回到原执行会话，不可用或仍在忙时自动 fork，并在 prompt 里带上已保存进度。归档树里的排队/中断任务保持暂停，恢复归档后再继续。

## 4. 对接选项：平台有什么就接什么

拿到一个新平台时，先核对这张能力表，决定适配器里接哪些方法、哪些能力只能靠 prompt 补偿：

| 平台能力 | 有则怎么用 | 没有怎么办 |
|---|---|---|
| 会话继续 / 历史保留 | 直接映射树，Continue 复用同一会话 | 适配器自己保存对话并重放上下文 |
| 会话列表 / 读取 | 接入 `session/resume`、会话标题 | 只维护本地状态文件里的树 |
| 原生 fork / 分支 | 传 `forkFromSessionId`，新会话继承历史 | 新会话 + 完整 outline / 路径 / active tasks |
| 事件流 / 订阅 | 折叠 assistant、tool、todo、turn 状态 | 用同步返回结果兜底，至少回填 result 和终态 |
| 审批回调 | 转发到 UI，并支持按树记住 Always allow | 依赖平台自身策略；不要绕过它的审批 |
| 取消 / 中断 | 映射到 cancelled，保留部分输出 | 不提供取消按钮；靠重启恢复兜底 |
| 图片 / 文件附件 | 映射为内容块 | 只发文本，在边界中说明 |
| 模型 / 参数切换 | 写入能力配置或环境变量 | 用平台默认值 |
| 嵌入 / 反向代理 | 允许配置 host、CSP frame-ancestors、public origins | 默认只监听本地 |

适配器实现必须遵守两个边界：

- 平台没给的能力不要假装有（例如没有取消就不要显示可用的取消语义）；
- 平台自身的权限、sandbox、审批不能被适配器绕过。

## 5. 一次性优化清单

按收益排序。P0/P1 完成后，一般的新平台就能达到“够用的 one-shot 优化”：

### P0：让对话和状态跑通

- [ ] 树 ↔ 会话、节点 ↔ turn 的稳定映射，并持久化到本地状态文件；
- [ ] 同一会话继续输入能复用到历史上下文；New tree 创建新会话；
- [ ] 事件折叠为 assistant / tool / todo / turn 状态，错误原文保留；
- [ ] 服务重启时恢复历史会话；运行中任务不被直接标成失败；
- [ ] prompt 超时、prompt 失败、turn 非正常结束都能落到可读的错误或 cancelled 状态。

### P1：让同树多任务不互相卡住

- [ ] 识别会话忙状态；忙时不拒绝请求，改为 fork 新会话并行；
- [ ] 新 fork 注入完整树 outline、当前节点路径、active tasks 和近期完成结果；
- [ ] 平台支持原生 fork 时让新会话继承历史；失败自动退回普通新会话；
- [ ] 已经带上下文的 fork 会话复用时，不重复注入整棵树上下文；
- [ ] 活跃任务列表包含正在运行的节点摘要与当前活动，agent 能判断是否冲突；
- [ ] 写入共享实时树板（`.magichand/boards/<sessionId>.md`），并在 prompt 中给出路径；
- [ ] 近期结果优先取当前分支的已完成祖先，再取整棵树近期完成项，并把结果表列进去；
- [ ] 中断续跑优先回原执行会话，保留部分输出、activity、todo。

### P2：减少接入后的摩擦

- [ ] 审批转发与按树记住规则；
- [ ] 平台会话列表 / 历史列表接入（如果当前只展示本 app 创建的树）；
- [ ] 取消 / 中断、附件、模型切换；
- [ ] host、CSP frame-ancestors、public origin 等部署参数可配置；
- [ ] 树板等内部文件路径在 worktree / 带点目录下也能正常写出和读取。

### 常见反模式

- 树忙时把新请求排队等，或直接拒绝 Continue；
- fork 出空白会话却不传树上下文；
- 每轮都注入完整树大纲和协议说明，上下文迅速膨胀；
- 重启后把运行中的任务一律判为失败或重头重跑；
- 把共享状态只放在派发时的 prompt 里，并行任务彼此看不到最新进展；
- 适配器绕过平台的权限 / 审批，或伪造平台没有的能力。

## 6. 验收新平台接入

1. `npm test`、`npm run typecheck`、`npm run build` 通过；
2. demo 模式能跑通树 / 节点 / Focus / 手机列表；
3. 真实平台：发一条 prompt 能 running → done；同一树 Continue 能带上上一轮上下文；
4. 树忙时发 Continue / Note 不阻塞，自动 fork，节点带 `⇢` 与 Parallel session 标记；
5. 平台支持原生 fork 时，新会话能回答依赖父会话历史的追问；
6. 触发 tool / todo 事件，卡片和 Focus 能看到活动与 todo；
7. 重启 API 后历史树恢复，运行中任务继续而不是重头开始；
8. 状态变化后 `.magichand/boards/<sessionId>.md` 更新，并行节点可读到最新进度。

## 可插拔执行端

安装约定、生命周期、能力接口与最小示例见 [Agent 接入契约](../integrations/README.md)。
