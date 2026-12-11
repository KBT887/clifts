/** Read-only fact. Not a button, so 36px tall is fine. */
export function Chip({ children }: { children: string }) {
  return <li className="flex h-9 shrink-0 items-center rounded-full bg-surface-2 px-3.5 t-strong whitespace-nowrap">{children}</li>
}
