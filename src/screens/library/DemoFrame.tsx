import type { ReactNode } from 'react'
import type { LiftDemoSource } from '../../data/demos'

export interface DemoFrameProps {
  src: LiftDemoSource
  children?: ReactNode
  className?: string
  frameClassName?: string
}

/**
 * Paper-toned 16:9 frame (`#ececec`) with frame-0 poster underneath.
 * Anatomy clips use an obsidian stage (`fg-demo-frame`) and can override aspect via `frameClassName`.
 */
export function DemoFrame({ src, children, className = '', frameClassName = '' }: DemoFrameProps) {
  const isAnatomy = src.coach === 'anatomy'
  return (
    <div
      data-testid="lift-demo"
      data-coach={src.coach}
      onContextMenu={(e) => e.preventDefault()}
      className={`${
        isAnatomy
          ? `fg-demo-frame border border-line ${frameClassName}`
          : 'demo-media border border-line bg-[#ececec]'
      } relative aspect-video w-full overflow-hidden rounded-[14px] ${className}`}
    >
      <img
        src={src.poster}
        alt=""
        decoding="async"
        draggable={false}
        className={`absolute inset-0 size-full ${isAnatomy ? 'object-contain' : 'object-cover'}`}
      />
      {children}
    </div>
  )
}
