# Cohub 集成：身份区与树血统

本文只记录 Cohub 平台特有的集成内容；接入任意新平台时的通用顺序、能力矩阵和一次性优化清单见 [`platform-integration.md`](platform-integration.md)。

## 1. 适配层（cohub-dsh-shim）

Cohub 适配器位于仓库外的 `cohub-dsh-shim.mjs`，把 Magic Hand 的映射落到 Cohub：

- **树 ↔ Chat**：每棵树的主 DSH session 对应当前 Space 里的一个 Cohub chat。
- **节点 ↔ 一次 turn**：节点通过 `cohub spaces prompt --wait` 发送，读取 turn 结果与 `spaces sessions tail` 事件并折叠回节点。
- **原生 fork**：主 Chat 忙或不可恢复时，由 `spaces sessions turns fork <chatId> <turnId>` 从父对话最近一个 settled turn 分叉出新 Chat 继承完整历史；失败才回退到 `spaces sessions create` 空 Chat + prompt 上下文。
- **turn 记录**：映射文件 `.magichand/cohub-session-map.json` 记录每个 DSH session 的 `cohubId`、最近 settled `turnId`、`lastTurnAt` 和 `forkedFrom`（来源 Chat 与 turn）；旧版纯字符串映射自动兼容。
- **重启保护**：`session/resume` 时若该 Chat 仍有 running/queued turn，返回不可用，交给 Magic Hand 走带部分进度的 fork，避免撞上仍在执行的 turn。

## 2. Runtime → Cohub 身份区与树血统

`GET /api/cohub`（`server/cohub-identity.ts`）读取 `.magichand/cohub-session-map.json`，返回：

- bridge 状态（connected / awaiting / demo / local）
- 已映射 Chat 数、fork 数
- 当前 Space ID、Account
- 映射文件更新时间
- 每个 DSH session 的 Cohub Chat 与 `forkedFrom` 来源信息

Runtime 弹层中展示 **Cohub identity** 区块（`CohubIdentitySection.tsx`），支持 Copy Space ID 与 Refresh；选中任意一棵树后，同一弹层还展示该树的 **Cohub Lineage** 区块（`CohubLineagePanel.tsx` 的 `CohubLineageSection`）：

- 列出这棵树使用过的主 Chat 和所有 fork Chat；
- 标记 fork 来源（父 Chat + turn）以及每个 Chat 对应的节点；
- 支持复制 Chat / turn id，便于回到 Cohub 中查看原始对话。

Cohub 相关内容统一收在 Runtime 弹层里，顶栏不再额外占用入口。

## 3. 从 Cohub Chat 一键建树（Import chat）

- 在输入框粘贴任意 Cohub Chat 链接（`https://cohub.live/sessions/<id>`、`https://cohub.live/<user>/<space>/sessions/<id>`、`cohub.live/...` 或纯 chat id）会触发 **Import chat** 对话框，也可在对话框内搜索最近 Chat 或粘贴链接。
- `GET /api/cohub/sessions` 通过 bridge 的 `session/listExternal` 列出当前 Space 最近 Chat；`POST /api/sessions/import` 调用 `session/import`，由 shim 从该 Chat 最近一个 settled turn 原生 fork 出新 Chat，并把来源记录进映射；原 Chat 不会修改。
- 新树直接绑定 fork 出的 Chat，标题为 `继续：<原标题>`；空树的首条任务可以作为根节点直接续写。
- 导入响应通过前端 `useForest.importSession` 立即合并进状态并自动切到新树；对尚未落进 state 的新 session id 使用 pending 保护，避免在状态更新前一帧被回退到旧树。
- 链接解析统一由 `shared/cohub-link.ts` 提供（`normalizeCohubChatRef` / `parseCohubChatLink`），服务端与前端共用。
- `session/import` 失败时直接报错，不会静默降级为创建空 Chat。

## 4. 测试

`tests/cohub-identity.test.ts` 覆盖映射文件解析（旧字符串格式、对象格式、`forkedFrom`）、bridge 状态推断以及 `/api/cohub` 使用的数据结构。
