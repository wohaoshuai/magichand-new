# Agent 接入契约

**安装多个，单个进程一次绑定一个。** 这里扩展的是 SDK 兼容的执行端，不是每棵树独立的多运行时路由。不同执行端不要共用一个在线 store。非 SDK 协议的 Agent 通过插件自己的可执行桥接脚本转成 JSON-RPC；用 `MAGICHAND_DSH_BIN` 选择。原生 DSH 不需要插件。

## 新接一个 Agent

在 `integrations/example/` 添加以下内容，无需改核心、注册列表或其他插件：

1. `manifest.json` 写入 `{ "serverName": "example-bridge" }`。目录名是稳定 id，使用小写字母开头、小写字母/数字/连字符。握手后只扫描本地清单，精确匹配 initialize 的 `serverInfo.name`，未知名称走原生协议。非法或重复名称拒绝启动；不能让远端控制 import 路径。
2. `server.ts` 默认导出类型为 `IntegrationFactory` 的工厂。例：

```ts
import type { IntegrationFactory } from '../../server/integration'
const create: IntegrationFactory = ({ request }) => ({
  promptParams: ({ forkFromSessionId }) => forkFromSessionId ? { parent: forkFromSessionId } : {},
  routes(router) {
    router.get('/api/integrations/example/usage', async (_req, res) => {
      res.json(await request('usage/read', {}, 5000))
    })
  },
})
export default create
```

3. 需要界面时才加 `web.tsx`，默认导出 `WebIntegration`。`Runtime` 是 React 插槽；`chatImport.match` 仅匹配自己的链接，`Dialog` 通过宿主 `onImport` 调用 `POST /api/sessions/import`，成功返回 `{session,state}`。组件、CSS、SDK 和供应商类型留在插件中，不从浏览器导入服务端代码。Vite 只给已连接的对应执行端加载分包。`legacy.json` 仅用于已有后端的显式连接标记过渡，新接入不需要。
4. 可选 `context.mjs` 导出只读同步 `context(storeDir, node, readJson)`，返回 `{chat,lines}`。独立 Node CLI 不加载 TS 服务端；仅依据 live 存档记录的上次插件 id 选择本地 helper，离线存档不证明连接仍在线。没有记录时不探测任何平台文件。

## 能力与边界

- 新插件用 `contextCapabilities` 声明 `supportsModelRouting`、`supportsIncrementalSync`、`supportsNativeFork`、`reportsContextUsage`，未声明的能力默认关闭。旧插件未提供该对象时保留原有行为。`managesOwnCompaction` 为真时宿主不按长度或冷缓存轮换。未接入插件的 DSH 保持原协议。
- `contextWindow({provider,model})` 只能同步读缓存，未知返回 undefined。上报用量时，按最近一次用量与 min(成本上限, 窗口的 80%) 比较，预留 20% 给下次输入和输出；这不是单次请求长度保证。串行模式没有替代槽时仍优先保证进度。增量交接单独附最近四个已结束祖先，合计最多八条摘要。

- 工厂每次启动创建一个实例。`initialize` 恢复偏好，`snapshot` 提供通用聊天引用、上下文用量和树板提示，`modelAware` 开启模型亲和调度，`incrementalSync` 独立开启增量交接。`modelBadge` 返回随任务保存的标记，`history` 解码历史费用。缺省能力不发送额外参数；宿主保留 sessionId 和 contentBlocks。
- 仅信任随源码安装、审查过的插件：它们在宿主进程内运行，不是安全沙箱。路由挂在认证及来源校验之后，离线时跳过。新路由用 `/api/integrations/<id>/...`，不得覆盖核心端点。身份和谱系必须由用户显式展开后再请求。只读映射不能替代握手。
- 加入自己的 `tests/`。验收时删除该插件的副本仍须通过 `npm run build`；测试未知握手、demo、掉线、旧存档及本插件的外部调用。新增插件后需重建前端并重启服务，不能在承载任务的进程内重启。
