import type { ReactNode } from 'react'
import type { LiftDemoSource } from '../../data/demos'

export interface DemoFrameProps {
  src: LiftDemoSource
  children?: ReactNode
  className?: string
}

/**
 * Paper-toned 16:9 frame (`#ececec`) with frame-0 poster underneath.
 * `.demo-media` applies `--demo-filter` to the entire frame so background, poster, and video dim together with zero seam.
 */
export function DemoFrame({ src, children, className = '' }: DemoFrameProps) {
  return (
    <div
      data-testid="lift-demo"
      onContextMenu={(e) => e.preventDefault()}
      className={`demo-media relative aspect-video w-full overflow-hidden rounded-[14px] border border-line bg-[#ececec] ${className}`}
    >
      <img src={src.poster} alt="" decoding="async" draggable={false} className="absolute inset-0 size-full object-cover" />
      {children}
    </div>
  )
}
