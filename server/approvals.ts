/**
 * DSH's approval protocol only supports one-shot grants (`allowed-once`). To
 * offer an "Always allow" choice, Magic Hand remembers a narrow rule per tree
 * and automatically answers matching future approval requests with
 * `allowed-once`.
 */
export function approvalRuleKey(toolName: string, reason: string): string {
  const tool = toolName.trim().toLowerCase() || 'tool'
  const text = reason.trim().replace(/\s+/g, ' ')
  // Sandbox escalations look like:
  // "escalate sandbox to danger-full-access: <task-specific justification>".
  // Match on the target mode only so a new justification still uses the rule.
  const escalation = /^escalate sandbox to ([a-z0-9_-]+)\b/i.exec(text)
  if (escalation) return `${tool}::sandbox:${escalation[1].toLowerCase()}`
  // Other approvals usually start with a stable short cause followed by ":"
  // and call-specific details; keep only that cause.
  const head = text.split(':')[0].trim().toLowerCase().slice(0, 120)
  return `${tool}::${head || 'approval'}`
}
