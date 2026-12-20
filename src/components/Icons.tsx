import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function base({ size = 16, ...props }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.35,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    ...props,
  }
}

export function PlusIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M10 4.2v11.6M4.2 10h11.6" />
    </svg>
  )
}

export function ArrowUpIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M10 15.5v-11M5.6 8.9 10 4.5l4.4 4.4" />
    </svg>
  )
}

export function CloseIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m4.6 4.6 10.8 10.8M15.4 4.6 4.6 15.4" />
    </svg>
  )
}

export function TreeIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="4.2" cy="10" r="2" />
      <circle cx="15.6" cy="4.8" r="1.5" />
      <circle cx="15.6" cy="15.2" r="1.5" />
      <circle cx="10.2" cy="10" r="1.3" />
      <path d="M6.2 10h2.7M11.5 10c1.7 0 1.6-5.2 2.6-5.2M11.5 10c1.7 0 1.6 5.2 2.6 5.2" />
    </svg>
  )
}

export function GridIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="4" y="4" width="4.6" height="4.6" rx=".7" />
      <rect x="11.4" y="4" width="4.6" height="4.6" rx=".7" />
      <rect x="4" y="11.4" width="4.6" height="4.6" rx=".7" />
      <rect x="11.4" y="11.4" width="4.6" height="4.6" rx=".7" />
    </svg>
  )
}

export function CheckIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m4.2 10.4 3.6 3.6 8-8" />
    </svg>
  )
}

export function WarningIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M10 3.6 17 16H3L10 3.6Z" />
      <path d="M10 8.3v3.8M10 14.1v.1" />
    </svg>
  )
}

export function CopyIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="7" y="7" width="9" height="9" rx="1.4" />
      <path d="M13 7V5.4A1.4 1.4 0 0 0 11.6 4H5.4A1.4 1.4 0 0 0 4 5.4v6.2A1.4 1.4 0 0 0 5.4 13H7" />
    </svg>
  )
}

export function RuntimeIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="10" cy="10" r="6.3" />
      <circle cx="10" cy="10" r="2.1" fill="currentColor" stroke="none" />
    </svg>
  )
}
