# DMCG Archive 节点树拆解

参考对象：`https://dmcg.co/archive?family=product-design`（1440×900 桌面树视图），以及随任务提供的只读样式参考页 `UI Style Reference — DMCG Archive · Node tree.html`。

这份文档记录两件事：

1. 原页面“是什么结构、用什么参数动”；
2. 这些效果如何被降维成不依赖动画库的基础算法，并落到 `src/lib/` 里。

> 数值来源：参考页自带的 capture log 与 motion inventory（由对 live bundle 的 grep 和 rAF 采样得到）。本仓库没有复制 DMCG 的图片或代码，只复用了视觉语法与公开可观察的运动参数。

---

## 1. 画布结构

原页面在桌面断点是一张全视口画布，DOM 可以抽象为：

```text
.node-archive[data-layout=tree]        canvas, 全视口，overflow hidden
├── .node-world                        世界坐标层，初始 translate(56px, 442px)
│   ├── .node-pill (Catalog)           根胶囊，位于 (0, 0)
│   ├── .node-pill (family × 3)        当前家族，Δx = rootWidth + 72, Δy = −58/0/+58
│   ├── .node-pill (family × 3)        其他家族，dim tone
│   ├── .node-links--root              root → family 的三条 cubic
│   ├── .node-links--bloom             每张卡片一条，从当前家族指向卡片
│   ├── .node-float.node-anchor--card  卡片锚点：half-size 负 margin + translate(x, y)
│   │   ├── .node-card
│   │   │   └── .node-card__media      小圆角图版，object-fit: cover
│   │   └── .node-bloom__caption       悬停才出现的毛玻璃标签
│   └── ...
├── .archive-focus                      点击卡片后的聚焦遮罩
└── .veil × 4                           左/右/上/下的页面底色渐变
```

在本仓库里，它变成：

```text
.node-archive                           src/components/ForestCanvas.tsx
├── .world-camera                       1.05s 相机层
│   └── .world-pan                      pointer / wheel 平移层
│       ├── .node-links--root
│       ├── .pill-layer                 root + session pills
│       └── .bloom-layer                一棵树的任务卡 + 连线
│           ├── .task-anchor            任务锚点
│           │   └── .task-card
│           │       ├── .task-card__plate
│           │       │   ├── .task-art（底纹）
│           │       │   └── .task-summary（intent/outcome 摘要 / status）
│           │       └── .task-caption（完整 prompt）
│           └── .task-anchor ...
└── .veil × 4
```

一个 UI session 就是一棵树，也就是一个 DSH session。一个 node 可以是用户提出的一次 task、一条 human note，或 agent 产出的 result（例如一张表）。继续同一个 session 会让新的 node 成为当前 node 的子节点；新树会在森林里增加一个新的 session root。

---

## 2. 几何与视觉参数

### 2.1 节点胶囊

按原页面 recipe：

```css
height: calc(16px + 1.3572em);   /* 14px 字体下约 35px */
padding: 0 calc(.7143em - 1px);  /* 约 9px */
border-radius: 14.73px;
gap: .55em;
font: 500 14px/16px; letter-spacing: .04em;
```

三种色调：

| 状态 | 文本 | 边框 | 计数 |
|---|---|---|---|
| current | ink 100% | ink 62% | ink 42% |
| path | ink 92% | `#e5e5e5` | ink 42% |
| dim | ink 34% | `#e5e5e5` | ink 16% |
| hover | ink 100% | — | ink 45% |

颜色过渡 `.24s`。本仓库另外加入了 `corner-shape: superellipse(2)` 和可访问性 focus outline；不支持 `corner-shape` 的浏览器会退回普通圆角。

### 2.2 卡片与连线

- 卡片圆角：`5.06px`（`--node-radius: calc(11px × .46)`）。
- 卡片底色：ink 7%；本仓库使用低对比纸面色（无程序化几何图版），再叠加 intent/outcome 摘要、状态与活动信息层。
- 悬停：`translateY(-2px)`，阴影 `0 10px 24px -14px #0000008c`，`.42s`。
- 连线：1px、`vector-effect: non-scaling-stroke`、`stroke-linecap` 默认，墨色透明度为：
  - dim 11%
  - path/current 44%
  - bloom 默认 13%
  - warm 46%
  - hot 80%
- 连线颜色变化 `.32s`。
- 边缘遮罩：左右 `3.8889vw`，上下 `6.25vw`，从页面底色到透明。

### 2.3 布局

- 世界初始锚点：`(56, 442)`（1440×900）。
- family pill 的横向位置：`rootWidth + 72`；原图为 168.75。本仓库测量真实 pills，再用这个公式定位。
- family 纵向间距：58px。本仓库为了“新增树时旧树不跳”，把位置固定成 `0, −58, +58, −116, +116, ...`，而不是按当前数量重新居中。
- card cloud 尺寸：受视口与卡片大小影响，由布局算法决定。原图 60 张卡的范围大约覆盖 x 400–1330、y 85–800（1440 视口）。
- 本仓库 demo：三棵树、12 个任务；第一棵树的 5 个任务正好呈参考图式的 bloom。

---

## 3. 原页面的状态机

| 操作 | 原页面行为 |
|---|---|
| 初始加载 | pills 从 x−14、opacity 0 进入；root links 以 `pathLength 0→1` 绘制；bloom 依次弹开 |
| 悬停卡片 | 卡片 `is-hot`、lift、caption 出现；相关 link 变为 warm/hot；z-index 升至 6 |
| 点击胶囊 | 切换当前家族；旧 bloom 以 `.42s` 收起；新 bloom 以 spring 进入；世界相机飞向新位置 |
| 点击卡片 | 画布 `blur(34px)` + `opacity(.4)`；`.archive-focus` 从卡片矩形弹到 `940×559`；Esc / ✕ / 背景关闭 |
| wheel | 平移世界，不滚动页面 |
| 拖动 | 平移世界；清除误触点击 |
| 关闭专注 | 以 `.46s` 回到卡片矩形；卡片尺寸、页面状态恢复 |

本仓库的输入流程把“点击胶囊”扩展为“切换树 / 回到森林索引”：

- 根胶囊 `Forest` → 相机飞到画面中部，只剩 session pills；
- 任意 session pill → 相机回到左侧，世界从该 session 长出一棵任务树；
- 任务输入有新树模式与继承模式，见 `docs/dsh-bridge.md`。

---

## 4. 动画清单（含参数）

| 触发 | 参考参数 | 本仓库实现 |
|---|---|---|
| 初始 pills | x: target−14 → target，.6s ease，delay `.16 + .05·order`；opacity 0→1，.36s | CSS `pill-in`，`.16 + .05·order`，`.6s` |
| root links | pathLength 0→1，.5s ease，delay `.05·i` | CSS `root-link-draw` + `root-link-fade`，通过 `pathLength` 与 dashoffset |
| bloom 进入 | spring `{stiffness:64, damping:15, mass:1}`，delay `.26 + .024·min(rank, 40)` | 同参数；`useSpringValue` 逐帧求值 |
| bloom 退出 | `.42s`，`cubic-bezier(.22,1,.36,1)`；430ms 后卸载 | `.42s` 整层缩放/淡出，500ms 后清理 |
| 卡片悬停 | media lift/shadow `.42s`；grow spring `.170/21`（进入）/ `.300/26`（退出）；grow = `max(1.12, 196/width)`；dx/dy `230/22` / `110/17`；mass = `.6 + min(.7, w·h/24000)` | 卡片 plate CSS + 独立 spring；播放 grow 170/21 / 300/26 |
| 其他卡片避让 | 原页面通过捕获的 hover layout 为 60 张卡分别计算目标，然后 spring 过去 | 本仓库不使用预捕获目标，改为距离衰减场（见算法 5.5） |
| 聚焦打开 | 卡片 rect → 居中图版，`.72s` ease；bar/thumbs 即时；canvas blur 34px / opacity .4，`.65s` | `FocusOverlay` 固定矩形 morph；信息面板与 todo rail 依次出现；canvas 同参数 |
| 聚焦关闭 | `.46s` 回卡片 rect；figure opacity `.15` | 同参数，并同步开始解除画布模糊 |
| 相机 | `flyTo` 1.05s ease | `.world-camera` 1.05s transition |
| 平移 | wheel delta，drag 1:1，带夹取 | 同；wheel 与 drag 均使用 transform |
| 新建任务 | — | 新锚点从父卡片或 session pill 出发，使用 bloom spring；既有节点不位移 |

---

## 5. 基础算法

### 5.1 唯一缓动：cubic-bezier(.22, 1, .36, 1)

`src/lib/motion.ts` 里的 `cubicBezier(x1, y1, x2, y2)` 是完整的 CSS cubic-bezier 求值器：

```text
x(t) = 3(1−t)² t x₁ + 3(1−t)t² x₂ + t³
y(t) = 3(1−t)² t y₁ + 3(1−t)t² y₂ + t³
```

给定时间进度 `p`，先对 `x(t)=p` 求 `t`（先 Newton，再二分兜底），最后返回 `y(t)`。所以 `archiveEase(p)` 就是参考页面里的 `--archive-ease`，不需要记住任何动画库的私有曲线。

本仓库所有“落定”动作（bloom 退出、focus morph、相机、悬停 plate）都用这一个 ease。它前段很快、末尾很稳，适合“弹开后停住”的视觉叙事。

### 5.2 阻尼谐振子：spring 的闭式解

参考页面里 spring 同时以两种方式出现：

- bloom：`{stiffness:64, damping:15, mass:1}`；
- 悬停：grow `170/21`、离开 `300/26`，避让 `230/22`、回位 `110/17`，再乘上卡片面积得到的 mass。

`springAt(config, from, to, velocity, t)` 是 damped harmonic oscillator 的解析解，而不是逐帧 Euler 积分。它支持欠阻尼、临界阻尼、过阻尼和速度不连续的重定向。核心量：

```text
ω₀ = √(k / m)
ζ  = c / (2√(k·m))

欠阻尼：x(t) = e^(−ζω₀t) (A cos ωd t + B sin ωd t)
        ωd = ω₀√(1−ζ²)
        A = x₀
        B = (v₀ + ζω₀x₀) / ωd
```

其中 `x₀ = from − to`、`v₀` 是当前速度。

几个值得记住的结果：

| 配置 | ζ | 理论过冲 |
|---|---|---|
| bloom 64 / 15 / 1 | 0.9375 | 约 0.021% |
| grow 170 / 21 / 1 | 约 0.805 | 约 1.4% |
| push 230 / 22 / 1 | 约 0.725 | 约 3.7% |
| push 110 / 17 / 1 | 约 0.810 | 约 1.3% |
| grow-down 300 / 26 / 1 | 约 0.750 | 约 2.8% |

**bloom 其实不是“弹得很厉害”的 spring，而是几乎临界阻尼的 settle。** 视感主要来自 `.26 + .024·rank` 的错峰，而不是大幅过冲。还原时如果把 damping 降到 10 以下，会明显比原页面“弹”得多。

`useSpringValue` 用这个解析解启动 rAF 动画；目标变化时会从当前值和当前速度继续，所以 hover 中途移向另一张卡不会瞬移。`prefers-reduced-motion` 下直接跳到终值。

### 5.3 距离排序与延迟

bloom 延迟不是数组顺序，而是卡片到来源 pill 中心的距离排名：

```text
delay = 0.26 + 0.024 × min(rank, 40)   // 秒
```

本仓库在 `BloomLayer` 里对每棵树的节点按到 session origin 的距离排序；每张卡片和它的连线各自启动同参数、同 delay 的 spring，因此路径端点与卡片一起生长。

### 5.4 p 驱动的同一套变换

所有 bloom 视觉都只读一个 `p`：

```text
position = origin + (target − origin) · p
scale    = .38 + .62p
opacity  = min(1, 1.6p)
path     = re-bend cubic from source toward target by p
```

连线由 `bloomLinkPath(source, target, p)` 重新计算：中间控制点随 `p` 插值，因此线不是淡入，而是“从来源伸到卡片”。这个结构让开始、退出、重排都不需要额外的关键帧。

### 5.5 悬停避让：从预捕获布局到力场

原页面为了 60 张卡做了预捕获的 hover layout，然后在悬停时把其他卡 spring 到各自的新坐标；参数是 230/22（靠近）和 110/17（离开），mass 按面积计算。

这个仓库没有 60 张图版的目标表，因此把“其他卡该去哪”抽象成方向力场：

```text
d = distance(current slot, hovered slot)
dir = (current slot − hovered slot) / d
push = 30 · (1 − d/620)²          // d < 620
target_delta = dir · push
```

`mass = .6 + min(.7, w·h/24000)`。所有位移都是独立 spring，因此相邻卡片会先被推走，再在鼠标离开时以不同速度回落。被 hover 的卡 grow 到 `max(1.12, 196/width)`；由于本仓库的卡比原图大，最大约为 1.12–1.66，而不是原图 65px 小卡上的 3 倍。

这是本仓库最主要的有意近似：它保留了“grow + 周围卡避让 + 延迟回位”的语法，但不复制原页面 60 张卡的具体目标位置。

### 5.6 FLIP：从卡片矩形到专注面板

FLIP 指 First、Last、Invert、Play：先记录“第一个”矩形，再得到“最后一个”矩形，用 invert 变换或直接插值矩形，最后播放过渡。

`FocusOverlay` 的做法是：

1. 点击时保存 `.task-card__plate` 的 `DOMRect`；
2. `focusTargetRect(viewW, viewH)` 计算最终面板：
   - 1440×900：940×559，left 250，top 158.5；
   - ≤900px：视口内边距 12px 的竖向面板，信息区在底部；
3. 面板用 `position: fixed`，初始 `left/top/width/height` 等于卡片矩形；
4. 下一帧切到最终矩形，CSS 过渡 `.72s` archive ease；
5. 关闭时切回卡片矩形，`.46s`；同时把 figure 的 opacity 收到 `.15`，并在关闭一开始就让画布开始解除模糊。

实际实现时踩到一个和动画无关但会影响坐标的坑：当 `.node-archive` 使用 `overflow: hidden` 时，它仍然是一个可以被 focus/Playwright 滚动的容器。点击边缘卡片时浏览器可能把它滚到一个新位置，随后 `getBoundingClientRect()` 返回的 x 就被“页面内部滚动”吃掉了。修复是把容器改为 `overflow: clip`，这样它不再创建可编程滚动位置。origin 坐标也加到了 `.focus-shell` 的 `data-origin-*` 上，用于回归检查。

### 5.7 相机与平移

- `.world-camera` 只负责参考相机：选中树时 translate 到 `(56, viewportHeight × .491)`；森林索引时飞到约 `41vw` 处，使根胶囊靠近页面中部。
- `.world-pan` 负责用户输入后的平移：wheel 与 drag 直接改变第二层 transform。这样相机飞行和手动平移不会互相抢同一个 transition。
- 选中树时重置 pan，避免上一棵树的平移残留。

### 5.8 稳定的 blob 布局

参考页面的位置由 JS 实时测量/计算。本仓库用固定的 `BLOOM_SLOTS` 数组，节点按创建顺序占用一个 slot：

- 新任务只追加一个新节点，旧节点不会因为算法重算而跳动；
- 新节点从父节点（或 session pill）的坐标 spring 到它的 slot；
- 超过 20 个节点后按确定性外环扩展，避免无限重算；
- 前 11 个 slot 在 `tests/layout.test.ts` 里检查互不重叠。

这是一种产品取舍：为 prompt 任务管理提供可预测的历史位置，比“每次 n 改变都重排全树”更合适。

### 5.9 一条线、一点噪点、四个边

- 所有连线都是 1px，使用 `vector-effect: non-scaling-stroke`，这样卡片缩放时线的物理宽度保持不变。
- 纸张底纹由 SVG `pattern` 的点阵和 `linear-gradient` 叠成，不依赖任何外部图片。
- 四个边缘 veil 用 viewport 单位，使云在任意宽高下自然淡出；它们不拦截 pointer events。

---

## 6. 与原页面的差异

| 项目 | 原页面 | 本仓库 |
|---|---|---|
| 卡片内容 | 真实项目截图 | 低对比纸面色 + intent/outcome 摘要 / 状态 / 活动信息层；表格结果有独立节点 |
| 并行总览 | 原页面无 | 顶栏 Activity 面板汇总跨树运行 / 排队任务与最近结果 |
| 节点数量 | Digital 60 / Logo 24 / Physical 22 | demo 12，用户任务可持续增长 |
| 卡片云 | JS 计算的密集 bloom | 固定 slot 云，优先稳定和可访问性 |
| 悬停避让 | 预捕获的 60 张卡目标 | 距离衰减力场 |
| 连线暖化 | 同一 project 的兄弟卡 | 树的祖先链 + 直接子节点 |
| 专注面板 | 大图 + 缩略图 rail | 相同 morph 语法，面板改为全宽纸面阅读列；prompt/result 用 Markdown，note 分 prompt/response，不再保留插画背景 |
| 悬浮漂移 | 每张卡持续 ±3px 漂移 | 没有持续漂移，避免长时间阅读任务时分散注意 |
| 手机 | 不渲染树，渲染 grid | 不渲染树，渲染任务列表 + 森林索引 |
| 根页面 | 根胶囊 + family pills | 相同，并作为森林索引；输入框换成了任务操作 |

这些差异是为了让它从“档案展示页”变成“任务工作台”，而不是为了视觉省事。

---

## 7. 代码位置

- 运动数学：[`src/lib/motion.ts`](../src/lib/motion.ts)
- 固定云 / 会话位置 / 祖先关系：[`src/lib/layout.ts`](../src/lib/layout.ts)
- spring hook：[`src/hooks/useSpringValue.ts`](../src/hooks/useSpringValue.ts)
- bloom 层：[`src/components/BloomLayer.tsx`](../src/components/BloomLayer.tsx)
- 卡片与悬停：[`src/components/TaskCard.tsx`](../src/components/TaskCard.tsx)
- 发丝贝塞尔连线：[`src/components/BloomLink.tsx`](../src/components/BloomLink.tsx)
- 相机 / 平移 / pills：[`src/components/ForestCanvas.tsx`](../src/components/ForestCanvas.tsx)
- 聚焦 FLIP：[`src/components/FocusOverlay.tsx`](../src/components/FocusOverlay.tsx)
- 输入与继承模式：[`src/components/Composer.tsx`](../src/components/Composer.tsx)
- 样式：[`src/styles.css`](../src/styles.css)

---

## 8. 验证

```sh
npm test
```

目前覆盖 61 个单测：

- cubic-bezier 边界、单调性、近似线性；
- spring 初值、欠阻尼过冲、临界阻尼、重定向速度保留、质量公式；
- bloom 延迟、bloom/root link 公式、focus target rect；
- 会话位置稳定、slot 不重叠、祖先/后代/距离 rank；
- 任务继承拒绝 busy、重启后中断标记；
- 标题派生；
- 任务 preview（运行 activity / 结果 / 错误 / 排队 / 停止）、状态计数和 latest task 排序；
- 密码存储（scrypt、随机盐、文件权限）、首次设置、登录与 cookie、失败限速、修改密码撤销其他会话、会话过期，以及 Origin / Host 策略和非 loopback 拒绝。

浏览器侧手工/脚本验证过：

- 首屏、信息卡片、运行态、完整 prompt 悬停、Activity 面板、聚焦打开/关闭、森林索引、树切换；
- 继承新任务与新建树；新节点从父节点跃出并落到固定 slot；
- wheel / drag 平移；
- 390×844 的 mobile 列表与聚焦面板；
- 在真实 DSH live 模式下完成 prompt、继续同一个 session、显示 `todo/write` 与 tool activity。

这套验证覆盖的是行为与关键几何，不是像素级截图对比。像素级对比需要原页面的私有图片资源与完整 60 张卡布局，本仓库没有声称做到。
