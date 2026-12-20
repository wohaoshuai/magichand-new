import { describe, expect, it } from 'vitest'
import { deriveSessionTitle, deriveTaskTitle, isTrivialPrompt, stripMarkdown } from '../shared/title'

describe('derived labels', () => {
  it('keeps Chinese titles short and drops an early clause boundary', () => {
    expect(deriveTaskTitle('拆解 DMCG Archive 节点树的几何结构')).toBe(
      '拆解 DMCG Archive 节点树的几何结构',
    )
    expect(deriveSessionTitle('拆解 DMCG Archive 节点树的几何结构，并整理动画参数')).toBe(
      '拆解 DMCG Archive 节点树的几何结构',
    )
  })

  it('uses the first five words for English tasks', () => {
    expect(deriveTaskTitle('Return a compact answer for this UI reference now')).toBe(
      'Return a compact answer for'
    )
    expect(deriveSessionTitle('Return a compact answer for this UI reference now')).toBe(
      'Return a compact answer',
    )
  })

  it('truncates very long labels', () => {
    expect(deriveTaskTitle('a'.repeat(120))).toHaveLength(45)
    expect(deriveTaskTitle('   ')).toBe('Untitled task')
    expect(deriveSessionTitle('')).toBe('Untitled session')
  })

  it('keeps Markdown syntax out of plain labels but keeps words intact', () => {
    expect(stripMarkdown('**ABC** and `code` and [a link](https://example.com)')).toBe(
      'ABC and code and a link',
    )
    expect(deriveTaskTitle('**ABC** is the important part')).toBe('ABC is the important part')
    expect(isTrivialPrompt('**hi**')).toBe(true)
  })
})
