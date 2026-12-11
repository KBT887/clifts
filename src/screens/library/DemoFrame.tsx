import type { ReactNode } from 'react'
import type { LiftDemoSource } from '../../data/demos'

/** The paper-toned 16:9 frame with the poster underneath. Also the Suspense fallback, so nothing jumps. */
export function DemoFrame({ src, children }: { src: LiftDemoSource; children?: ReactNode }) {
  return (
    <div
      data-testid="lift-demo"
      onContextMenu={(e) => e.preventDefault()}
      className="relative aspect-video w-full overflow-hidden rounded-xl border border-line bg-[#ececec]"
    >
      <img src={src.poster} alt="" decoding="async" draggable={false} className="demo-media absolute inset-0 size-full object-cover" />
      {children}
    </div>
  )
}
