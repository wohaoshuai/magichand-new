# Cohub 集成：身份区与树血统

本文只记录 Cohub 平台特有的集成内容；接入任意新平台时的通用顺序、能力矩阵和一次性优化清单见 [`platform-integration.md`](platform-integration.md)。

## 1. 适配层（cohub-dsh-shim）

Cohub 适配器位于仓库外的 `cohub-dsh-shim.mjs`，把 Magic Hand 的映射落到 Cohub：

- **树 ↔ Chat**：每棵树的主 DSH session 对应当前 Space 里的一个 Cohub chat。
- **节点 ↔ 一次 turn**：节点通过 `cohub spaces prompt --wait` 发送，读取 turn 结果与 `spaces sessions tail` 事件并折叠回节点。
- **原生 fork**：主 Chat 忙或不可恢复时，由 `spaces sessions turns fork <chatId> <turnId>` 从父对话最近一个 settled turn 分叉出新 Chat 继承完整历史；失败才回退到 `spaces sessions create` 空 Chat + prompt 上下文。
- **turn 记录**：映射文件 `.magichand/cohub-session-map.json` 记录每个 DSH session 的 `cohubId`、最近 settled `turnId`、`lastTurnAt` 和 `forkedFrom`（来源 Chat 与 turn）；旧版纯字符串映射自动兼容。
- **重启保护**：`session/resume` 时若该 Chat 仍有 running/queued turn，返回不可用，交给 Magic Hand 走带部分进度的 fork，避免撞上仍在执行的 turn。

## 2. Runtime → Cohub 身份区

`GET /api/cohub`（`server/cohub-identity.ts`）读取 `.magichand/cohub-session-map.json`，返回：

- bridge 状态（connected / awaiting / demo / local）
- 已映射 Chat 数、fork 数
- 当前 Space ID、Account
- 映射文件更新时间
- 每个 DSH session 的 Cohub Chat 与 `forkedFrom` 来源信息

Runtime 弹层中的 **COHUB / Cohub identity** 区块展示这些信息，支持 Copy Space ID 与 Refresh。

## 3. 顶栏 → 树血统面板

选中任意一棵树后，顶栏出现 **Cohub** 按钮，点开 **Cohub Lineage** 面板（`src/components/CohubLineagePanel.tsx`）：

- 列出这棵树使用过的主 Chat 和所有 fork Chat；
- 标记 fork 来源（父 Chat + turn）以及每个 Chat 对应的节点；
- 支持复制 Chat / turn id，便于回到 Cohub 中查看原始对话。

## 4. 测试

`tests/cohub-identity.test.ts` 覆盖映射文件解析（旧字符串格式、对象格式、`forkedFrom`）、bridge 状态推断以及 `/api/cohub` 使用的数据结构。
