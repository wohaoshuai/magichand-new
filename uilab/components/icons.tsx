import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function base({ size = 14, ...props }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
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
      <path d="M8 3v10M3 8h10" />
    </svg>
  )
}

export function SparkIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M8 1.8 9.6 6l4.2 1.6-4.2 1.6L8 13.4 6.4 9.2 2.2 7.6 6.4 6 8 1.8Z" />
    </svg>
  )
}

export function ChevronIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m4 6 4 4 4-4" />
    </svg>
  )
}

export function CloseIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </svg>
  )
}

export function SunIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="8" cy="8" r="2.7" />
      <path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1" />
    </svg>
  )
}

export function MoonIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M13 9.7A5.5 5.5 0 0 1 6.3 3a5.5 5.5 0 1 0 6.7 6.7Z" />
    </svg>
  )
}

export function CopyIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="5.4" y="5.4" width="7.2" height="7.2" rx="1.4" />
      <path d="M3.4 10.6V4.2c0-.9.7-1.6 1.6-1.6h6.4" />
    </svg>
  )
}

export function TrashIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 4.6h10M6.2 4.6V3.2h3.6v1.4M4.4 4.6l.6 8.2h6l.6-8.2M6.8 7v3.2M9.2 7v3.2" />
    </svg>
  )
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M9.5 3 4.5 8l5 5" />
    </svg>
  )
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m6.5 3 5 5-5 5" />
    </svg>
  )
}

export function SendIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M8 12.5V3.5M4.2 7.3 8 3.5l3.8 3.8" />
    </svg>
  )
}

export function SettingsIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M2.4 4.2h5.2M10.8 4.2h2.8M2.4 11.8h2.8M8.6 11.8h5M2.4 8h7.4M12.2 8h1.4" />
      <circle cx="9.2" cy="4.2" r="1.3" />
      <circle cx="7" cy="11.8" r="1.3" />
      <circle cx="11.2" cy="8" r="1.3" />
    </svg>
  )
}

export function EditIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m11.2 2.6 2.2 2.2-8.1 8.1-2.9.7.7-2.9 8.1-8.1Z" />
      <path d="m9.4 4.4 2.2 2.2" />
    </svg>
  )
}

export function CheckIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m3 8.3 3.1 3.1L13 4.6" />
    </svg>
  )
}

export function InfoIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="8" cy="8" r="5.7" />
      <path d="M8 7.2v3.6M8 4.9h.01" />
    </svg>
  )
}

export function UndoIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M5.6 3.4 2.7 6.3l2.9 2.9M2.9 6.3h6a3.6 3.6 0 0 1 0 7.2H5.6" />
    </svg>
  )
}

export function RedoIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m10.4 3.4 2.9 2.9-2.9 2.9M13.1 6.3h-6a3.6 3.6 0 0 0 0 7.2h3.3" />
    </svg>
  )
}
