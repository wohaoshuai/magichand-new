/**
 * Offline benchmark for the agent-facing draw CRUD guide + CLI.
 *
 * Compares:
 *  - agent context footprint (raw docs/code vs draw/AGENTS.md)
 *  - tool calls + agent-visible payload (naive full-file editing vs draw:crud)
 *  - in-process CRUD execution latency (same create/read/update/delete/archive/validate sequence)
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { runCrudCommand } from './draw-crud'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(SCRIPT_DIR, '..')
const AGENT_DOC = 'draw/AGENTS.md'
const BASELINE_DOCS = [
  'draw/README.md',
  'draw/ARCHITECTURE.md',
  'draw/types.ts',
  'draw/boards.ts',
  'draw/data/default-document.ts',
]

interface ContextMetrics {
  files: string[]
  fileCount: number
  lines: number
  chars: number
  bytes: number
  estimatedTokens: number
}

interface BenchmarkOptions {
  iterations: number
  outDir: string
  writeReport: boolean
}

function readMetrics(relativeFiles: string[]): ContextMetrics {
  let lines = 0
  let chars = 0
  let bytes = 0
  for (const relative of relativeFiles) {
    const absolute = path.resolve(ROOT, relative)
    const content = fs.readFileSync(absolute, 'utf8')
    bytes += Buffer.byteLength(content, 'utf8')
    chars += content.length
    lines += content.split('\n').length
  }
  return {
    files: relativeFiles,
    fileCount: relativeFiles.length,
    lines,
    chars,
    bytes,
    estimatedTokens: Math.ceil(chars / 4),
  }
}

function pctReduction(before: number, after: number): number {
  if (before <= 0) return 0
  return Math.round(((before - after) / before) * 1000) / 10
}

function nowIso(): string {
  return new Date().toISOString()
}

function parseArgs(argv: string[]): BenchmarkOptions {
  let iterations = 25
  let outDir = path.resolve(ROOT, '..', 'reports')
  let writeReport = true
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? ''
    if (arg === '--iterations') {
      const value = Number(argv[++index])
      if (!Number.isFinite(value) || value < 1) throw new Error('--iterations requires a positive number')
      iterations = Math.floor(value)
    } else if (arg === '--out-dir') {
      const value = argv[++index]
      if (!value) throw new Error('--out-dir requires a path')
      outDir = path.resolve(value)
    } else if (arg === '--no-write') {
      writeReport = false
    } else if (arg === '--help') {
      process.stdout.write('Usage: npm run draw:crud:bench -- [--iterations N] [--out-dir DIR] [--no-write]\n')
      process.exit(0)
    } else {
      throw new Error(`unknown argument: ${arg}`)
    }
  }
  return { iterations, outDir, writeReport }
}

/* ----------------------------- optimized suite ----------------------------- */

interface OptimizedRun {
  outputChars: number
  commands: number
  logicalOps: number
  checks: Array<{ name: string; pass: boolean }>
}

async function runOptimizedSuite(file: string): Promise<OptimizedRun> {
  let outputChars = 0
  let commands = 0
  const call = (command: string, options: Record<string, unknown> = {}) => {
    const result = runCrudCommand(command, { file, ...options } as never)
    commands += 1
    outputChars += JSON.stringify(result).length
    return result
  }
  call('create', { title: 'Benchmark Graph', graph: 'flow' })
  // One batch command applies the whole edit sequence in memory and writes once.
  const addedBoardId = 'board-2'
  const ops = [
    { command: 'add-board', id: addedBoardId, title: 'Second Board', graph: 'flow' },
    { command: 'add-graph', id: 'workflow', title: 'Workflow' },
    { command: 'add-node', graph: 'flow', id: 'a', title: 'Research', summary: 'Find data', points: 'one|two', col: '0', row: '0' },
    { command: 'add-node', graph: 'flow', id: 'b', title: 'Draft', summary: 'Write copy', field: ['graph=workflow'], col: '1', row: '0' },
    { command: 'add-node', graph: 'flow', id: 'c', title: 'Publish', summary: 'Ship it', col: '2', row: '0' },
    { command: 'add-edge', graph: 'flow', from: 'a', to: 'b' },
    { command: 'add-edge', graph: 'flow', from: 'b', to: 'c' },
    { command: 'update-node', graph: 'flow', id: 'b', set: ['title=Draft v2', 'summary=Updated summary'], field: ['points=x|y|z'] },
    { command: 'find', query: 'draft' },
    { command: 'get', graph: 'flow', node: 'b' },
    { command: 'delete-node', graph: 'flow', id: 'c' },
    { command: 'archive-board', board: addedBoardId },
    { command: 'restore-board', board: addedBoardId },
    { command: 'delete-graph', board: addedBoardId, id: 'workflow' },
  ]
  const batch = call('batch', { ops: JSON.stringify(ops) })
  const results = batch.results as Array<Record<string, unknown>>
  const validation = call('validate')
  const found = results[8]
  const got = results[9]
  const removedNode = results[10]
  const archived = results[11]
  const restored = results[12]
  const removedGraph = results[13]
  const state = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    boards: Array<{ id: string; archivedAt?: string; graphs: Record<string, { nodes: Array<{ id: string; graph?: string }> }> }>
    activeBoardId: string
  }
  const board = state.boards.find((item) => item.id === addedBoardId)
  const flowNodes = board?.graphs.flow?.nodes ?? []
  // Logical operations = create + 14 batch ops + validate.
  const logicalOps = 1 + ops.length + 1
  return {
    outputChars,
    commands,
    logicalOps,
    checks: [
      { name: 'find returns the updated draft node', pass: found.count === 1 },
      { name: 'get returns the full updated node', pass: (got.node as { title?: string })?.title === 'Draft v2' },
      { name: 'delete-node cascades its incident edge', pass: removedNode.removedEdges === 1 },
      { name: 'archive switches active board away', pass: archived.activeBoardId !== addedBoardId },
      { name: 'restore unarchives the board', pass: (restored.board as { archived?: boolean })?.archived === false },
      { name: 'delete-graph clears node.graph references', pass: removedGraph.clearedRefs === 1 },
      { name: 'validate passes after batch edits', pass: validation.valid === true },
      { name: 'node.graph pointer is cleared', pass: flowNodes.every((node) => !node.graph) },
      { name: 'board is not left archived', pass: board?.archivedAt === undefined },
    ],
  }
}

/* ------------------------------ baseline suite ----------------------------- */

interface BaselineObserved {
  toolCalls: number
  readChars: number
  writeChars: number
  fileOps: number
}

interface BaselineRaw {
  version: number
  activeBoardId: string
  boards: Array<Record<string, unknown>>
}

function baselineSuite(file: string, observed: BaselineObserved): void {
  const read = (): Record<string, unknown> => {
    const text = fs.readFileSync(file, 'utf8')
    observed.toolCalls += 1
    observed.fileOps += 1
    observed.readChars += text.length
    return JSON.parse(text) as Record<string, unknown>
  }
  const write = (raw: unknown): void => {
    const text = `${JSON.stringify(raw, null, 2)}\n`
    fs.writeFileSync(file, text, 'utf8')
    observed.toolCalls += 1
    observed.fileOps += 1
    observed.writeChars += text.length
  }
  const board = (id: string, title: string) => ({
    version: '1.1',
    title,
    subtitle: '',
    startGraph: 'flow',
    phases: [{ id: 'flow', label: '01 · FLOW', title: 'Flow' }],
    graphs: { flow: { title, nodes: [], edges: [] } },
    id,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    revision: 1,
  })
  // 1 create (baseline writes directly; optimized runs `create`)
  const first = board('board-1', 'Benchmark Graph')
  const store: BaselineRaw = { version: 1, activeBoardId: 'board-1', boards: [first] }
  write(store)
  // 2 add-board
  const state2 = read() as unknown as BaselineRaw
  const second = board('board-2', 'Second Board')
  state2.boards.push(second)
  state2.activeBoardId = 'board-2'
  write(state2)
  // 3 add-graph
  const state3 = read() as unknown as BaselineRaw
  const active3 = state3.boards.find((item) => item.id === state3.activeBoardId)!
  ;(active3.graphs as Record<string, unknown>).workflow = { title: 'Workflow', nodes: [], edges: [] }
  write(state3)
  // 4-6 add-node x3
  for (const node of [
    { id: 'a', order: 1, kicker: 'STEP', phase: 'flow', title: 'Research', summary: 'Find data', col: 0, row: 0, points: ['one', 'two'] },
    { id: 'b', order: 2, kicker: 'STEP', phase: 'flow', title: 'Draft', summary: 'Write copy', col: 1, row: 0, graph: 'workflow' },
    { id: 'c', order: 3, kicker: 'STEP', phase: 'flow', title: 'Publish', summary: 'Ship it', col: 2, row: 0 },
  ]) {
    const state = read() as unknown as BaselineRaw
    const active = state.boards.find((item) => item.id === state.activeBoardId)!
    const flow = (active.graphs as Record<string, { nodes: unknown[] }>).flow
    flow.nodes.push(node)
    write(state)
  }
  // 7-8 add-edge x2
  for (const edge of [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]) {
    const state = read() as unknown as BaselineRaw
    const active = state.boards.find((item) => item.id === state.activeBoardId)!
    const flow = (active.graphs as Record<string, { edges: unknown[] }>).flow
    flow.edges.push(edge)
    write(state)
  }
  // 9 update-node b
  {
    const state = read() as unknown as BaselineRaw
    const active = state.boards.find((item) => item.id === state.activeBoardId)!
    const node = ((active.graphs as Record<string, { nodes: Array<Record<string, unknown>> }>).flow.nodes)
      .find((item) => item.id === 'b')!
    node.title = 'Draft v2'
    node.summary = 'Updated summary'
    node.points = ['x', 'y', 'z']
    write(state)
  }
  // 10 find
  {
    const text = fs.readFileSync(file, 'utf8')
    observed.toolCalls += 1
    observed.fileOps += 1
    observed.readChars += text.length
    JSON.parse(text)
  }
  // 11 get node
  {
    const state = read() as unknown as BaselineRaw
    const active = state.boards.find((item) => item.id === state.activeBoardId)!
    const nodes = (active.graphs as Record<string, { nodes: Array<Record<string, unknown>> }>).flow.nodes
    nodes.find((item) => item.id === 'b')
  }
  // 12 delete-node c (cascade)
  {
    const state = read() as unknown as BaselineRaw
    const active = state.boards.find((item) => item.id === state.activeBoardId)!
    const flow = (active.graphs as Record<string, { nodes: unknown[]; edges: Array<{ from: string; to: string }> }>).flow
    flow.nodes = flow.nodes.filter((node) => (node as { id: string }).id !== 'c')
    flow.edges = flow.edges.filter((edge) => edge.from !== 'c' && edge.to !== 'c')
    write(state)
  }
  // 13 archive board-2
  {
    const state = read() as unknown as BaselineRaw
    const target = state.boards.find((item) => item.id === 'board-2')!
    target.archivedAt = nowIso()
    state.activeBoardId = 'board-1'
    write(state)
  }
  // 14 restore board-2
  {
    const state = read() as unknown as BaselineRaw
    const target = state.boards.find((item) => item.id === 'board-2')!
    delete target.archivedAt
    state.activeBoardId = 'board-2'
    write(state)
  }
  // 15 validate
  read()
  // 16 delete-graph workflow
  {
    const state = read() as unknown as BaselineRaw
    const active = state.boards.find((item) => item.id === state.activeBoardId)!
    const graphs = active.graphs as Record<string, { nodes: Array<Record<string, unknown>> }>
    delete graphs.workflow
    for (const graph of Object.values(graphs)) {
      for (const node of graph.nodes) {
        if (node.graph === 'workflow') delete node.graph
      }
    }
    write(state)
  }
  // 17 validate
  read()
}

/* --------------------------------- report --------------------------------- */

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function formatTable(rows: Array<[string, ...string[]]>): string {
  const header = rows[0]
  const separator = header.map((_, index) => (index === 0 ? '---' : '---:'))
  return [header, separator, ...rows.slice(1)].map((row) => `| ${row.join(' | ')} |`).join('\n')
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2))
  const baselineContext = readMetrics(BASELINE_DOCS)
  const agentDocContext = readMetrics([AGENT_DOC])
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'draw-crud-bench-'))
  const baselineObserved: BaselineObserved = { toolCalls: 0, readChars: 0, writeChars: 0, fileOps: 0 }
  const baselineFile = path.join(tempDir, 'baseline.json')
  const optimizedFile = path.join(tempDir, 'optimized.json')
  let optimizedFileMetrics: OptimizedRun = { outputChars: 0, commands: 0, logicalOps: 0, checks: [] }
  const baselineTimes: number[] = []
  const optimizedTimes: number[] = []
  try {
    // Warm up both suites once.
    baselineSuite(path.join(tempDir, 'warm.json'), { toolCalls: 0, readChars: 0, writeChars: 0, fileOps: 0 })
    await runOptimizedSuite(path.join(tempDir, 'warm-opt.json'))

    for (let index = 0; index < options.iterations; index += 1) {
      const baseFile = path.join(tempDir, `run-base-${index}.json`)
      const optFile = path.join(tempDir, `run-opt-${index}.json`)
      const observed: BaselineObserved = { toolCalls: 0, readChars: 0, writeChars: 0, fileOps: 0 }
      const baselineStart = performance.now()
      baselineSuite(baseFile, observed)
      baselineTimes.push(performance.now() - baselineStart)
      if (index === 0) Object.assign(baselineObserved, observed)

      const optimizedStart = performance.now()
      const result = await runOptimizedSuite(optFile)
      optimizedTimes.push(performance.now() - optimizedStart)
      if (index === 0) optimizedFileMetrics = result
    }

    // Final observed metrics on the primary files.
    baselineObserved.toolCalls = 0
    baselineObserved.readChars = 0
    baselineObserved.writeChars = 0
    baselineObserved.fileOps = 0
    baselineSuite(baselineFile, baselineObserved)
    optimizedFileMetrics = await runOptimizedSuite(optimizedFile)

    const baselineContextToolCalls = baselineContext.fileCount + baselineObserved.toolCalls
    const optimizedToolCalls = agentDocContext.fileCount + optimizedFileMetrics.commands
    const baselineVisibleChars = baselineContext.chars + baselineObserved.readChars
    const optimizedVisibleChars = agentDocContext.chars + optimizedFileMetrics.outputChars

    const baselineMedian = median(baselineTimes)
    const optimizedMedian = median(optimizedTimes)
    const speedup = optimizedMedian > 0 ? baselineMedian / optimizedMedian : 0

    const report = {
      generatedAt: nowIso(),
      mode: 'offline',
      repo: ROOT,
      iterations: options.iterations,
      context: {
        baseline: baselineContext,
        agentDoc: agentDocContext,
        reductions: {
          filesPct: pctReduction(baselineContext.fileCount, agentDocContext.fileCount),
          linesPct: pctReduction(baselineContext.lines, agentDocContext.lines),
          charsPct: pctReduction(baselineContext.chars, agentDocContext.chars),
          tokensPct: pctReduction(baselineContext.estimatedTokens, agentDocContext.estimatedTokens),
        },
      },
      agentBudget: {
        taskCount: optimizedFileMetrics.logicalOps,
        optimizedCommands: optimizedFileMetrics.commands,
        baselineToolCalls: baselineContextToolCalls,
        optimizedToolCalls,
        toolCallReductionPct: pctReduction(baselineContextToolCalls, optimizedToolCalls),
        baselineVisibleChars,
        optimizedVisibleChars,
        visibleCharsReductionPct: pctReduction(baselineVisibleChars, optimizedVisibleChars),
        baselineReadChars: baselineObserved.readChars,
        baselineWrittenChars: baselineObserved.writeChars,
        optimizedOutputChars: optimizedFileMetrics.outputChars,
        baselineFileOps: baselineObserved.fileOps,
      },
      latency: {
        iterations: options.iterations,
        baselineMedianMs: round(baselineMedian, 3),
        optimizedMedianMs: round(optimizedMedian, 3),
        baselinePerOpMs: round(baselineMedian / optimizedFileMetrics.logicalOps, 3),
        optimizedPerOpMs: round(optimizedMedian / optimizedFileMetrics.logicalOps, 3),
        speedup: round(speedup, 2),
      },
      checks: optimizedFileMetrics.checks,
    }

    const allPass = report.checks.every((check) => check.pass)
    const generatedDate = report.generatedAt.slice(0, 10)
    let markdownPath = ''
    let jsonPath = ''
    if (options.writeReport) {
      fs.mkdirSync(options.outDir, { recursive: true })
      markdownPath = path.join(options.outDir, `draw-crud-benchmark-${generatedDate}.md`)
      jsonPath = path.join(options.outDir, `draw-crud-benchmark-${generatedDate}.json`)
      const contextTable = formatTable([
        ['指标', '基线（原始文档/代码）', '使用 draw/AGENTS.md', '变化'],
        ['文件数', String(baselineContext.fileCount), String(agentDocContext.fileCount), `-${report.context.reductions.filesPct}%`],
        ['行数', String(baselineContext.lines), String(agentDocContext.lines), `-${report.context.reductions.linesPct}%`],
        ['字符数', String(baselineContext.chars), String(agentDocContext.chars), `-${report.context.reductions.charsPct}%`],
        ['估算 tokens', String(baselineContext.estimatedTokens), String(agentDocContext.estimatedTokens), `-${report.context.reductions.tokensPct}%`],
      ])
      const budgetTable = formatTable([
        ['指标', '基线（手动读写 JSON）', 'draw:crud', '变化'],
        ['Agent 工具调用', String(report.agentBudget.baselineToolCalls), String(report.agentBudget.optimizedToolCalls), `-${report.agentBudget.toolCallReductionPct}%`],
        ['Agent 可见字符（上下文 + 读/输出）', String(report.agentBudget.baselineVisibleChars), String(report.agentBudget.optimizedVisibleChars), `-${report.agentBudget.visibleCharsReductionPct}%`],
        ['文件读写 / 命令数', `${report.agentBudget.baselineFileOps} 文件操作`, `${optimizedFileMetrics.commands} 条命令（batch 单次读写）`, '—'],
        ['输出/读取字符', `${report.agentBudget.baselineReadChars} 读 + ${report.agentBudget.baselineWrittenChars} 写`, String(report.agentBudget.optimizedOutputChars), '—'],
      ])
      const latencyTable = formatTable([
        ['指标', `基线（${options.iterations} 次中位）`, 'draw:crud', '加速比'],
        ['整套 CRUD 耗时 (ms)', String(report.latency.baselineMedianMs), String(report.latency.optimizedMedianMs), `${report.latency.speedup}x`],
        ['每个逻辑操作耗时 (ms)', String(report.latency.baselinePerOpMs), String(report.latency.optimizedPerOpMs), '—'],
      ])
      const checks = report.checks.map((check) => `- ${check.pass ? '✅' : '❌'} ${check.name}`).join('\n')
      const markdown = `# Draw CRUD Agent Benchmark

- 生成时间：${report.generatedAt}
- 模式：offline（文档上下文 + 本地 CRUD 实测，不调用 LLM/API）
- 工作目录：\`${ROOT}\`
- 任务序列：${optimizedFileMetrics.logicalOps} 个逻辑 CRUD 操作（优化路径用 create + batch + validate 共 ${optimizedFileMetrics.commands} 条命令）（create → add-board → add-graph → add-node ×3 → add-edge ×2 → update-node → find → get → delete-node → archive/restore → delete-graph → validate）

## 1. Agent 上下文预算

${contextTable}

基线需要阅读：${BASELINE_DOCS.map((file) => `\`${file}\``).join('、')}。
优化后只需阅读 \`${AGENT_DOC}\`（并直接运行 CLI）。

## 2. Agent 操作预算

${budgetTable}

基线按“每次读文件 → 手动改 JSON → 写文件”计算工具调用和读写字符；优化后先读指南，再用 create + batch + validate 三条命令完成整套操作，只返回 compact JSON。
基线读/写字符包含整个 JSON 文件，优化后输出仅包含变更结果。

## 3. CRUD 执行延迟（离线实测）

${latencyTable}

延迟为同进程重复运行整套操作的中位数；包含 JSON 读/写、写入前字段校验与最终 validate 规范化；batch 只读一次、在内存中应用 14 条操作、最后写一次。CLI 进程启动另计，可用 \`npm run draw:crud -- ... --pretty\` 直接体验。

## 4. 正确性检查

${checks}

## 复跑

\`\`\`sh
npm run draw:crud:bench
# or:
npm run draw:crud:bench -- --iterations 50 --out-dir /path/to/reports
npx vitest run tests/draw-crud.test.ts
\`\`\`

结果：${allPass ? '全部通过' : '存在失败项'}。
`
      fs.writeFileSync(markdownPath, markdown, 'utf8')
      fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    }
    process.stdout.write(`${JSON.stringify({ ok: allPass, report: { markdown: markdownPath, json: jsonPath }, context: report.context.reductions, agentBudget: report.agentBudget, latency: report.latency }, null, 2)}\n`)
    if (!allPass) process.exitCode = 1
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
  process.exitCode = 1
})
