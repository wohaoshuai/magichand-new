import type { DrawDocument } from '../types'

/**
 * Empty starting document for /draw. Graph content is user data created through
 * the prompt composer and stored in the browser's localStorage; the repository
 * intentionally ships no seeded user graphs or boards.
 */
export const defaultDrawDocument: DrawDocument = {
  version: '1.1',
  title: 'Draw',
  subtitle: '用 prompt 创建和编辑图表',
  description: 'A prompt-created diagram canvas. Boards live in browser storage.',
  startGraph: 'flow',
  phases: [{ id: 'flow', label: '01 · FLOW', title: 'Flow' }],
  graphs: {
    flow: {
      title: 'Draw',
      subtitle: '输入 prompt 让 Agent 创建节点与连线',
      nodes: [],
      edges: [],
    },
  },
}
