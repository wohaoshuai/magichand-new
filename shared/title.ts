const CJK = /[\u3400-\u9fff\uf900-\ufaff]/

const TRIVIAL_PROMPTS = new Set([
  'hi',
  'hello',
  'hey',
  'test',
  'testing',
  'ping',
  'ok',
  'okay',
  'thanks',
  'thank you',
  'continue',
  'go on',
  'next',
  'what did you just do',
  'what were you doing',
  'what are you doing',
  '你好',
  '您好',
  '嗨',
  '哈喽',
  '在吗',
  '测试',
  '继续',
  '然后呢',
  '刚才在做什么',
  '刚刚在做什么',
  '你在做什么',
  '现在呢',
  '接着',
])

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim()
}

/** Titles and card snippets are plain text; Markdown syntax stays in the prompt/result. */
export function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(?<!\w)[*_]([^*_]+)[*_](?!\w)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function clipAtWord(text: string, max: number): string {
  if (text.length <= max) return text
  const slice = text.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  const preferred = lastSpace > max * 0.5 ? slice.slice(0, lastSpace) : slice
  return `${preferred.trimEnd()}…`
}

export function deriveTaskTitle(prompt: string): string {
  const clean = normalize(stripMarkdown(prompt))
  if (!clean) return 'Untitled task'
  if (CJK.test(clean)) {
    const punct = clean.search(/[，。！？；：,.!?;:]/)
    const head = punct > 5 ? clean.slice(0, punct) : clean
    return clipAtWord(head, 44)
  }
  const words = clean.split(' ')
  const head = words.slice(0, 5).join(' ')
  return clipAtWord(head, 44)
}

export function isTrivialPrompt(prompt: string): boolean {
  const clean = normalize(stripMarkdown(prompt))
    .toLowerCase()
    .replace(/[.!?。！？…]+$/g, '')
    .trim()
  if (!clean) return true
  if (clean.length < 4) return true
  return TRIVIAL_PROMPTS.has(clean)
}

export function deriveSessionTitle(prompt: string): string {
  const clean = normalize(stripMarkdown(prompt))
  if (!clean) return 'Untitled session'
  if (CJK.test(clean)) {
    const punct = clean.search(/[，。！？；：,.!?;:]/)
    const head = punct > 4 ? clean.slice(0, punct) : clean
    return clipAtWord(head, 30)
  }
  const words = clean.split(' ')
  const head = words.slice(0, 4).join(' ')
  return clipAtWord(head, 30)
}

export function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean
}
