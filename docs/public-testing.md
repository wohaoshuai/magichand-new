# 公网测试

这个 app 默认只监听 `127.0.0.1`，而且没有账号体系。**不要把未加保护的本机 DSH 直接暴露到公网。** 真实 DSH 模式可以运行 bash、读写工作区、调用模型；一个公开链接相当于把工作区的操作能力交给拿到链接的人。

本仓库提供了可选的共享令牌访问控制，适合短期、可信测试：

- 页面登录：`/__gate`，输入 `MAGICHAND_GATE_TOKEN`；
- 浏览器会话：服务端随机 session，`HttpOnly` + `SameSite=Lax` cookie，12 小时过期；
- API：也接受 `Authorization: Bearer <token>`，方便 curl / 脚本；
- 未配置 gate 时，任何非 loopback Host 的请求都会被 403 拒绝，避免误把服务挂到隧道上；
- Origin 校验：请求的 `Origin` 必须是 loopback、显式配置的 `MAGICHAND_PUBLIC_ORIGINS`，或与隧道的 `Host` / `X-Forwarded-Host` + `X-Forwarded-Proto` 同源；
- 登录成功后，SSE 和普通 API 共用同源 cookie。

> 关键限制：这是**共享令牌**，不是多用户账号。所有拿到 token 的人看到的是同一个森林、同一套 DSH session 和同一个工作区。测试完请轮换 token 或停止服务。

## 1. 选模式

### A. 只测试 UI（推荐先做这个）

```sh
MAGICHAND_MODE=demo
```

demo 模式不启动 DSH、不调用模型，只运行程序化任务流程。适合把界面、交互、FLOW 演示给外部测试者。即使 token 泄露，也不会执行工具或消耗模型额度。

### B. 真实 DSH 公网联调

```sh
MAGICHAND_MODE=live
```

只在受信任的小范围内使用，并且至少做下面两件事：

1. 使用独立的测试工作区，例如：
   ```sh
   MAGICHAND_WORKDIR=/srv/magichand-public/workspace
   ```
2. 使用隔离的 DSH home，避免把主 `~/.dsh` 直接暴露：
   ```sh
   MAGICHAND_DSH_HOME=/srv/magichand-public/dsh-home
   ```
   这个 home 需要有自己的 DSH SDK profile 和凭据。可以复制 / 链接凭据文件，但不要提交到 git。测试结束后删除它和对应的 session 日志。

真实 DSH 的工具权限仍由 DSH 自己的 policy / sandbox / approval 决定。不要把个人主目录作为公开测试的工作区。

## 2. 生成 token，启动生产构建

先构建；公网测试不要用 Vite 开发服务器，HMR 和 dev server 不应直接暴露。

```sh
npm run build
openssl rand -hex 24
```

把输出写进 `.env`（`.env` 已被 git 忽略）。例如：

```dotenv
MAGICHAND_MODE=demo
MAGICHAND_GATE_TOKEN=在这里粘贴上面生成的随机值
# 如果隧道会改写 Host / X-Forwarded-Host，再填写公网 origin：
# MAGICHAND_PUBLIC_ORIGINS=https://xxxx.trycloudflare.com
```

建议：

```sh
chmod 600 .env
npm start
```

服务仍只监听 `http://127.0.0.1:4318`。终端日志会显示 `access gate: on`。

也可以不用 `.env`，直接使用环境变量；注意别把 token 留在 shell history 中：

```sh
export MAGICHAND_GATE_TOKEN="$(openssl rand -hex 24)"
MAGICHAND_MODE=demo npm start
```

## 3. 加隧道

项目不会自动启动任何公网隧道。以下工具需要先安装（各自官网有安装方式）。

### Cloudflare Tunnel（临时随机地址）

```sh
cloudflared tunnel --url http://127.0.0.1:4318
```

终端会打印一个 `https://<random>.trycloudflare.com`。打开它：

1. 未授权时看到 “This workspace needs an access token.”；
2. 输入 `MAGICHAND_GATE_TOKEN`；
3. 跳转到 app。之后浏览器会带着登录 cookie 连接 SSE。

Cloudflare quick tunnel 本身通常没有 Cloudflare Access 的身份限制，**应用层的 gate 就是这里的访问边界**。如果以后要长期使用，建议在前面加 Cloudflare Access（需要自己的域名）或其它身份代理。

### ngrok

```sh
ngrok http 4318
```

打开 ngrok 给出的 https 地址，走同样的表单登录。也可以再叠加 ngrok 自带的访问策略 / basic auth。

### Tailscale

- `tailscale serve --bg 4318`：通常只对 tailnet 内设备开放，属于私有远程访问。
- `tailscale funnel 4318`：对公网开放，仍需使用应用的 gate token。

注意：这些命令需要在运行 API 的机器上执行；服务器仍然只 bind loopback。

## 4. Origin 被 403 时

隧道通常会保留或转发：

```text
Host / X-Forwarded-Host
X-Forwarded-Proto
```

应用据此判断“公开 URL 与 API 请求是否同源”。如果隧道把它们都改掉了，POST 可能得到：

```json
{ "error": "This workspace API rejected the browser origin." }
```

这时把浏览器地址栏里的 origin（协议 + 域名，不带路径）写进环境变量并重启 API：

```sh
MAGICHAND_PUBLIC_ORIGINS=https://xxxx.trycloudflare.com
```

多个 origin 用逗号分隔。只写你实际使用的测试域名。

## 5. 登录方式

- 直接打开 `https://<host>/`，在页面输入 token（推荐）。
- 或打开一次性登录地址：
  ```text
  https://<host>/__gate?token=<token>
  ```
  它设置 cookie 后立即 303 跳转到 `/`。token 会短暂出现在 URL / 浏览器历史中，所以更推荐表单登录。
- 脚本调用 API 可以不走 cookie：
  ```sh
  curl -H "Authorization: Bearer $MAGICHAND_GATE_TOKEN" \
    https://<host>/api/health
  ```

## 6. 建议的验证

从另一台机器或不带 cookie 的隐身窗口：

```sh
curl -i https://<host>/                 # 200：登录页（API 仍不可用）
curl -i https://<host>/api/state        # 401：JSON
```

用正确 token 登录后：

```sh
curl -i -H "Authorization: Bearer $TOKEN" https://<host>/api/state
```

应该看到森林状态；如果 Host 是公开域名但没有 gate token，服务会返回 403，而不是悄悄运行。

## 7. 测试结束后

1. Ctrl-C 停掉 tunnel；
2. Ctrl-C 停掉 API；
3. 删除或清空 `.env` 中的 gate token（或直接轮换一个新 token）；
4. 如用过真实 DSH，清理测试工作区、隔离 DSH home 与 `.magichand/state.live.json`；
5. 重启服务后旧的内存 session 全部失效。

session 只保存在进程内存中，重启 API 会要求重新输入 token。token 本身轮换后，旧链接立即失效。

## 8. 不要做的事

- 不要把 API 进程改为 bind `0.0.0.0` 后直接暴露端口；
- 不要把 Vite 的 `5173` 开发服务器直接挂到公网；
- 不要在未设置 `MAGICHAND_GATE_TOKEN` 的情况下使用隧道；
- 不要把真实 DSH 指向个人主目录；
- 不要把 token 发到公开聊天室、截图或 commit；
- 不要让数据库 / 状态目录进入版本控制：`.magichand/` 和 `.env` 已在 `.gitignore` 中。
