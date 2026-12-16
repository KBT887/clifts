import { Button } from '../../components/Button'
import { Sheet } from '../../components/Sheet'
import type { DraftSet, Exercise, SessionSlot, UnitSystem } from '../../db'
import { formatWeightShort } from './lastTime'

export interface SessionLiftsSheetProps {
  open: boolean
  onClose: () => void
  slots: readonly SessionSlot[]
  draftSets: readonly DraftSet[]
  activeSlotIndex: number
  liftById: ReadonlyMap<string, Exercise>
  supersetLabelBySlot: ReadonlyMap<number, string>
  unit: UnitSystem
  onSelect: (slotIndex: number) => void
  onEditLifts: () => void
}

/** Tappable overview of every exercise in the current live session with status badges and quick jump. */
export function SessionLiftsSheet({
  open,
  onClose,
  slots,
  draftSets,
  activeSlotIndex,
  liftById,
  supersetLabelBySlot,
  unit,
  onSelect,
  onEditLifts,
}: SessionLiftsSheetProps) {
  const ordered = [...slots].sort((a, b) => a.slotIndex - b.slotIndex)

  const rows = ordered.map((sl) => {
    const slotSets = draftSets.filter((s) => s.slotIndex === sl.slotIndex)
    const workingSets = slotSets.filter((s) => s.setType !== 'warmup')
    const tracked = workingSets.length > 0 ? workingSets : slotSets
    const doneCount = tracked.filter((s) => s.completed).length
    const totalCount = tracked.length
    const isDone = totalCount > 0 && doneCount === totalCount
    return { sl, slotSets, tracked, doneCount, totalCount, isDone }
  })

  const completedLifts = rows.filter((r) => r.isDone).length

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Session lifts"
      titleAside={
        <span className="t-small text-muted tabular-nums">
          {completedLifts} of {ordered.length} done
        </span>
      }
    >
      <ol className="mt-2 divide-y divide-line border-t border-line" aria-label="Session lifts list">
        {rows.map(({ sl, slotSets, tracked, doneCount, totalCount, isDone }, index) => {
          const ex = liftById.get(sl.exerciseId)
          const name = ex?.name ?? sl.exerciseId
          const ssLabel = supersetLabelBySlot.get(sl.slotIndex)
          const isCurrent = sl.slotIndex === activeSlotIndex
          const nextSet = tracked.find((s) => !s.completed) ?? tracked[0] ?? slotSets[0]
          const setsWord = totalCount === 1 ? 'set' : 'sets'
          const weightText = !isDone && nextSet && nextSet.weight !== null && ex ? formatWeightShort(nextSet.weight, unit, ex) : null
          const summary = isDone
            ? `${doneCount}/${totalCount} ${setsWord} done`
            : weightText
              ? `${doneCount}/${totalCount} ${setsWord} · ${weightText}`
              : `${doneCount}/${totalCount} ${setsWord}`

          return (
            <li key={sl.slotIndex}>
              <button
                type="button"
                aria-current={isCurrent ? 'step' : undefined}
                onClick={() => {
                  onSelect(sl.slotIndex)
                  onClose()
                }}
                className="press hover-surface -mx-2 flex min-h-14 w-[calc(100%+16px)] items-center gap-3 rounded-xl px-2 py-2 text-left"
              >
                <span
                  aria-hidden="true"
                  className={
                    isDone
                      ? 'grid size-7 shrink-0 place-items-center rounded-full bg-progress'
                      : isCurrent
                        ? 'grid size-7 shrink-0 place-items-center rounded-full bg-canvas text-[12px] font-extrabold text-ink shadow-[inset_0_0_0_2.5px_var(--text-ink)] tabular-nums'
                        : 'grid size-7 shrink-0 place-items-center rounded-full bg-canvas text-[12px] font-bold text-muted shadow-[inset_0_0_0_1.5px_var(--line-default)] tabular-nums'
                  }
                >
                  {isDone ? (
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M2.5 7.5L5.5 10.5L11.5 3.5" />
                    </svg>
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    {ssLabel && <span className="lv-ss-badge">{ssLabel}</span>}
                    <span className={`truncate t-strong leading-[20px] ${isDone ? 'text-muted' : 'text-ink'}`}>{name}</span>
                  </span>
                  <span className="mt-0.5 block truncate t-small text-muted tabular-nums">{summary}</span>
                </span>
                {isCurrent && (
                  <span className="shrink-0 t-small font-semibold text-ink">Current</span>
                )}
              </button>
            </li>
          )
        })}
      </ol>

      <div className="sticky bottom-0 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] mt-4 border-t border-line bg-surface px-6 pt-3 pb-[max(24px,env(safe-area-inset-bottom))]">
        <Button
          variant="secondary"
          onClick={() => {
            onClose()
            onEditLifts()
          }}
        >
          Edit lifts
        </Button>
      </div>
    </Sheet>
  )
}
