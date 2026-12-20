import { describe, expect, it } from 'vitest'
import { approvalRuleKey } from '../server/approvals'

describe('always-allow approval rules', () => {
  it('matches sandbox escalations by tool and target mode, not justification', () => {
    const first = approvalRuleKey(
      'bash',
      'escalate sandbox to danger-full-access: Inspect backend repo state',
    )
    const second = approvalRuleKey(
      'bash',
      'escalate sandbox to danger-full-access: Commit and push the fix',
    )
    expect(first).toBe('bash::sandbox:danger-full-access')
    expect(second).toBe(first)
    expect(approvalRuleKey('write', 'escalate sandbox to danger-full-access: x')).not.toBe(first)
    expect(
      approvalRuleKey('bash', 'escalate sandbox to workspace-write: x'),
    ).not.toBe(first)
  })

  it('keeps generic approval rules scoped to the tool and stable reason prefix', () => {
    expect(approvalRuleKey('bash', 'tool "bash" requires approval: turn 2')).toBe(
      'bash::tool "bash" requires approval',
    )
    expect(approvalRuleKey('write', '')).toBe('write::approval')
  })
})
