# Cohub

## 数据边界

- 面向单用户可信本机。保持 `MAGICHAND_HOST=127.0.0.1`，不要直接公开服务；远程使用需在入口单独认证并按用户隔离进程、CLI 登录和存档。插件与宿主同进程，仅安装可信实现。
- `GET /api/cohub` 返回连接摘要（含 Space ID、映射统计），不返回账号 UUID，默认 `chats` 为空。谱系改用 `?tree=<Magic Hand session id>`，仅包含该树的映射和树内来源。过滤不是鉴权；导入选择器仍可列出当前 CLI 可见的近期会话。前后端请同步升级，旧前端无法从摘要获取谱系，旧后端不提供此过滤。
- 离线 `--json` 的 chat 只保留 cohubId、dshSessionId、title、turnId。存档含会话标识和标题，勿提交或分享。POSIX 下新写入的映射与偏好文件仅限所有者读写，旧文件需另行检查权限。保持调试日志关闭，避免把标识写入共享日志。

## 上下文能力

保留旧宿主的模型路由和增量同步开关。新宿主还可读取会话用量和按 provider + model 精确匹配的窗口。启动时异步预热模型目录，与选择器共享 60 秒缓存，派发不等待 CLI；刷新期间沿用上次结果，首次加载前、未命中或窗口无效时仅按宿主既有阈值处理。没有用量数据的对话不能保证自动轮换。

## 启动

在项目根下运行（先配置本机 Cohub CLI，使用独立端口和存档时务必隔离登录配置）：

```sh
MAGICHAND_DSH_BIN="$PWD/integrations/cohub/shim.mjs" MAGICHAND_MODE=live npm start
```

旧版外部 shim 只要仍报告 `cohub-bridge` 就可继续使用。迁移时在停机窗口改启动配置，不要同时运行两个写同一份映射的进程。保留原 `MAGICHAND_STORE_DIR`、`model.json` 和 `cohub-session-map.json`；如指定 `COHUB_SHIM_MAP`，必须指向该存档内同名文件。`COHUB_BIN` 可指定 CLI。使用非默认工作路径时请显式给出绝对存档路径。

- `shim.mjs` 处理 SDK/CLI 转换、对话分叉、事件、用量回填。`server.ts` 将快照转换为平台无关数据，历史 Fast 徽标由插件恢复。
- `routes.ts` 保留 `/api/cohub`、`/api/cohub/sessions`、`/api/models`、`/api/sessions/import` 的旧地址。浏览器只在用户展开时取得身份和谱系；粘贴链接只预填，提交后才分叉。
- 节点上下文 HTTP 接口统一用 `chat.id`，不返回专属身份结构；离线 helper 的 `--json` 仍保留 `chat.cohubId`。`legacy.json` 允许新版浏览器兼容上一版明确报告连接状态的 API。
