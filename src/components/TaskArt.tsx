import { memo, type CSSProperties } from 'react'
import type { TaskNode } from '../../shared/types'

interface Palette {
  bg: string
  ink: string
  accent: string
  quiet: string
}

const PALETTES: Palette[] = [
  { bg: '#ebe6d9', ink: '#17160f', accent: '#cf603c', quiet: '#9d9580' },
  { bg: '#dce2d5', ink: '#16251b', accent: '#a6c43d', quiet: '#7f8c74' },
  { bg: '#ccd8e5', ink: '#0e2036', accent: '#3c72d9', quiet: '#74879c' },
  { bg: '#181816', ink: '#f2efe5', accent: '#edf45a', quiet: '#8c8c82' },
  { bg: '#eadcdd', ink: '#2f1a1c', accent: '#dc5c64', quiet: '#a58789' },
  { bg: '#dedfe0', ink: '#151719', accent: '#8e9b33', quiet: '#909397' },
  { bg: '#f0ecdf', ink: '#1c1a15', accent: '#e08a36', quiet: '#a69e8b' },
  { bg: '#dde7df', ink: '#11251b', accent: '#2f7e5f', quiet: '#7e9386' },
]

function hashString(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function seeded(seed: number): () => number {
  let state = seed || 1
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function shortLabel(node: TaskNode): string {
  const source = node.title || node.prompt
  const cjk = /[\u3400-\u9fff]/.exec(source)
  if (cjk) {
    const clean = source.replace(/[，。！？；：,.!?;:]/g, ' ')
    return clean.slice(0, 2).toUpperCase()
  }
  const words = source.split(/\s+/)
  return (words[0] ?? 'TASK').replace(/[^a-zA-Z0-9]/g, '').slice(0, 7).toUpperCase() || 'TASK'
}

function ordinal(index: number): string {
  return String(index + 1).padStart(2, '0')
}

interface TaskArtProps {
  node: TaskNode
  index: number
  variant?: 'card' | 'focus'
}

/**
 * Procedural archive plates. No external artwork is required: each task id
 * seeds a restrained paper/marker cover, so the forest works offline and new
 * tasks get a stable, recognisable cover immediately.
 */
export const TaskArt = memo(function TaskArt({ node, index, variant = 'card' }: TaskArtProps) {
  const seed = hashString(node.id)
  const palette = PALETTES[seed % PALETTES.length]
  const random = seeded(seed ^ (index + 11))
  const layout = index % 6
  const rotate = Math.round((random() - 0.5) * 18)
  const style = {
    '--art-bg': palette.bg,
    '--art-ink': palette.ink,
    '--art-accent': palette.accent,
    '--art-quiet': palette.quiet,
    '--art-rotate': `${rotate}deg`,
  } as CSSProperties

  if (variant === 'card') {
    // Card plates only paint the procedurally chosen paper colour; Chrome,
    // mobile and map cards all hide the decorative SVG and labels via CSS.
    // Skipping that hidden subtree keeps large trees thousands of DOM nodes
    // lighter without changing the rendered cover.
    return (
      <div
        className={`task-art task-art--card task-art--layout-${layout}`}
        style={style}
        role="img"
        aria-label={`Task cover for ${node.title}`}
      />
    )
  }

  const label = shortLabel(node)
  const number = ordinal(index)

  return (
    <div
      className={`task-art task-art--${variant} task-art--layout-${layout}`}
      style={style}
      role="img"
      aria-label={`Task cover for ${node.title}`}
    >
      <svg
        className="task-art__shapes"
        viewBox="0 0 320 190"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <pattern id={`dots-${seed}`} width="9" height="9" patternUnits="userSpaceOnUse">
            <circle cx="1.2" cy="1.2" r=".62" fill="var(--art-quiet)" opacity=".55" />
          </pattern>
        </defs>
        <rect width="320" height="190" fill={`url(#dots-${seed})`} opacity=".48" />
        {layout === 0 && (
          <>
            <circle cx="255" cy="54" r="77" fill="none" stroke="var(--art-accent)" strokeWidth="1.1" />
            <circle cx="255" cy="54" r="49" fill="none" stroke="var(--art-ink)" strokeWidth=".8" opacity=".35" />
            <path d="M0 139.5h320M0 145h320" stroke="var(--art-ink)" strokeWidth=".7" opacity=".35" />
            <rect x="222" y="128" width="38" height="9" fill="var(--art-accent)" />
          </>
        )}
        {layout === 1 && (
          <>
            <path d="M28 0v190M42 0v190M56 0v190M70 0v190" stroke="var(--art-ink)" strokeWidth=".8" opacity=".28" />
            <path d="M115 36 278 172" stroke="var(--art-accent)" strokeWidth="1.2" />
            <circle cx="252" cy="78" r="34" fill="var(--art-accent)" opacity=".9" />
            <rect x="204" y="144" width="92" height="1" fill="var(--art-ink)" opacity=".45" />
          </>
        )}
        {layout === 2 && (
          <>
            <rect x="0" y="0" width="320" height="64" fill="var(--art-ink)" opacity=".08" />
            <circle cx="66" cy="128" r="64" fill="var(--art-accent)" opacity=".84" />
            <circle cx="66" cy="128" r="88" fill="none" stroke="var(--art-ink)" strokeWidth=".8" opacity=".35" />
            <path d="M154 150h148M154 156h108" stroke="var(--art-ink)" strokeWidth=".75" opacity=".4" />
          </>
        )}
        {layout === 3 && (
          <>
            <rect x="196" y="28" width="92" height="132" fill="var(--art-ink)" opacity=".08" />
            <path d="M0 60 196 156M0 52 196 148" stroke="var(--art-accent)" strokeWidth="1.1" />
            <circle cx="258" cy="104" r="16" fill="var(--art-accent)" />
            <path d="M196 28v132M196 94h92" stroke="var(--art-ink)" strokeWidth=".7" opacity=".35" />
          </>
        )}
        {layout === 4 && (
          <>
            <circle cx="164" cy="98" r="102" fill="none" stroke="var(--art-ink)" strokeWidth=".8" opacity=".28" />
            <circle cx="164" cy="98" r="72" fill="none" stroke="var(--art-accent)" strokeWidth="1.1" />
            <circle cx="164" cy="98" r="40" fill="var(--art-accent)" opacity=".88" />
            <path d="M0 178h320" stroke="var(--art-ink)" strokeWidth=".7" opacity=".32" />
          </>
        )}
        {layout === 5 && (
          <>
            <path d="M0 0 162 190M162 0 0 190" stroke="var(--art-ink)" strokeWidth=".8" opacity=".3" />
            <path d="M180 26 320 132M188 13 328 119" stroke="var(--art-accent)" strokeWidth="1.15" />
            <rect x="240" y="142" width="48" height="30" fill="var(--art-accent)" opacity=".9" />
            <circle cx="264" cy="157" r="7" fill="var(--art-bg)" />
          </>
        )}
      </svg>
      <div className="task-art__topline">
        <span className="task-art__ordinal">{number}</span>
        <span className="task-art__kind">MH / TASK</span>
      </div>
      <div className="task-art__word">{label}</div>
      <div className="task-art__foot">
        <span>PROMPT FOREST</span>
        <span className="task-art__rule" />
        <span>{node.todos.length ? `${node.todos.filter((todo) => todo.status === 'completed').length}/${node.todos.length}` : 'DSH'}</span>
      </div>
    </div>
  )
}
)
