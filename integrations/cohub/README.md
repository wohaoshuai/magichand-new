# Cohub

在项目根下运行（先配置本机 Cohub CLI，使用独立端口和存档时务必隔离登录配置）：

```sh
MAGICHAND_DSH_BIN="$PWD/integrations/cohub/shim.mjs" MAGICHAND_MODE=live npm start
```

旧版外部 shim 只要仍报告 `cohub-bridge` 就可继续使用。迁移时在停机窗口改启动配置，不要同时运行两个写同一份映射的进程。保留原 `MAGICHAND_STORE_DIR`、`model.json` 和 `cohub-session-map.json`；如指定 `COHUB_SHIM_MAP`，必须指向该存档内同名文件。`COHUB_BIN` 可指定 CLI。使用非默认工作路径时请显式给出绝对存档路径。

- `shim.mjs` 处理 SDK/CLI 转换、对话分叉、事件、用量回填。`server.ts` 将快照转换为平台无关数据，历史 Fast 徽标由插件恢复。
- `routes.ts` 保留 `/api/cohub`、`/api/cohub/sessions`、`/api/models`、`/api/sessions/import` 的旧地址。浏览器只在用户展开时取得身份和谱系；粘贴链接只预填，提交后才分叉。
- 节点上下文 HTTP 接口统一用 `chat.id`，不返回专属身份结构；离线 helper 的 `--json` 仍保留 `chat.cohubId`。`legacy.json` 允许新版浏览器兼容上一版明确报告连接状态的 API。
