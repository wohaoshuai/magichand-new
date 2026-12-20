import { describe, expect, it } from 'vitest'
import { deriveSessionTitle, deriveTaskTitle, isTrivialPrompt, stripMarkdown } from '../shared/title'

describe('derived labels', () => {
  it('keeps the full Chinese task prompt without cutting at a clause boundary', () => {
    expect(deriveTaskTitle('拆解 DMCG Archive 节点树的几何结构，并整理动画参数')).toBe(
      '拆解 DMCG Archive 节点树的几何结构，并整理动画参数',
    )
    expect(deriveTaskTitle('node的title prompt被莫名cutoff了，不需要cut')).toBe(
      'node的title prompt被莫名cutoff了，不需要cut',
    )
    expect(deriveSessionTitle('拆解 DMCG Archive 节点树的几何结构，并整理动画参数')).toBe(
      '拆解 DMCG Archive 节点树的几何结构',
    )
  })

  it('keeps every word of an English task prompt while session labels stay short', () => {
    expect(deriveTaskTitle('Return a compact answer for this UI reference now')).toBe(
      'Return a compact answer for this UI reference now',
    )
    expect(deriveTaskTitle('activity and runtime dropdown should not hide top bar')).toBe(
      'activity and runtime dropdown should not hide top bar',
    )
    expect(deriveSessionTitle('Return a compact answer for this UI reference now')).toBe(
      'Return a compact answer',
    )
  })

  it('does not truncate long task labels', () => {
    expect(deriveTaskTitle('a'.repeat(120))).toBe('a'.repeat(120))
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
