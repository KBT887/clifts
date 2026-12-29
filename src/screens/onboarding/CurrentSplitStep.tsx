import {
  DAY_FOCUS_OPTIONS,
  detectAdjacentConflicts,
  presetsForDayCount,
  type DayFocusId,
  type SplitPresetId,
} from '../../lib/splitFineTune'
import { DAY_NAMES } from '../../lib/week'
import { InfoIcon, SelectionIndicator } from './SelectionChrome'
import type { SplitMode } from './steps'

export interface CurrentSplitStepProps {
  questionId: string
  splitMode: SplitMode
  splitId: SplitPresetId
  scheduleDays: readonly number[]
  dayFocuses: readonly DayFocusId[]
  allowSpacingReorder: boolean
  onChangeSplitMode: (mode: SplitMode) => void
  onToggleWeekday: (day: number) => void
  onSelectSplit: (splitId: SplitPresetId) => void
  onChangeDayFocus: (index: number, focus: DayFocusId) => void
  onToggleSpacingReorder: () => void
}

const MODE_CHOICES: readonly { id: SplitMode; label: string }[] = [
  { id: 'keep', label: 'Keep & fine tune mine' },
  { id: 'fresh', label: 'Build fresh for me' },
]

/**
 * Shown only when the user indicates they are already lifting consistently or experienced.
 * Lets them choose their exact gym days, current split, and per-day workout focus without
 * forcing them onto a new weekly template.
 */
export function CurrentSplitStep({
  questionId,
  splitMode,
  splitId,
  scheduleDays,
  dayFocuses,
  allowSpacingReorder,
  onChangeSplitMode,
  onToggleWeekday,
  onSelectSplit,
  onChangeDayFocus,
  onToggleSpacingReorder,
}: CurrentSplitStepProps) {
  const presets = presetsForDayCount(scheduleDays.length)
  const conflicts = detectAdjacentConflicts(scheduleDays, dayFocuses, splitId)

  return (
    <div key="l-currentSplit" className="step-list mt-4 flex flex-col gap-3">
      <div
        role="group"
        aria-labelledby={questionId}
        className="recessed-well grid grid-cols-2 gap-1 rounded-xl p-1"
      >
        {MODE_CHOICES.map((opt) => {
          const active = splitMode === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChangeSplitMode(opt.id)}
              className={`press min-h-11 min-w-0 rounded-[9px] px-2 py-2 text-center t-small font-semibold leading-snug ${
                active ? 'onb-seg-active' : 'border border-transparent text-muted hover-dim'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
      </div>

      {splitMode === 'fresh' ? (
        <div className="onb-info flex items-start gap-2.5 rounded-2xl px-4 py-3.5" data-testid="split-fresh-note">
          <InfoIcon />
          <p className="t-small text-muted">
            We will build a fresh schedule matched to your {scheduleDays.length} training days, main goal, and gym equipment.
          </p>
        </div>
      ) : (
        <>
          <section
            aria-labelledby="split-weekdays-title"
            className="satin-card rounded-2xl border border-line bg-surface px-3.5 py-3"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h4 id="split-weekdays-title" className="t-strong text-ink">
                Your gym days
              </h4>
              <span className="t-small text-muted">{scheduleDays.length} days a week</span>
            </div>
            <div
              role="group"
              aria-labelledby="split-weekdays-title"
              className="mt-2.5 grid grid-cols-4 gap-1.5 min-[420px]:grid-cols-7"
            >
              {DAY_NAMES.map((label, dayIdx) => {
                const selected = scheduleDays.includes(dayIdx)
                const lockedMin = selected && scheduleDays.length <= 2
                const lockedMax = !selected && scheduleDays.length >= 6
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`${label} training day`}
                    data-testid={`split-day-${dayIdx}`}
                    disabled={lockedMin || lockedMax}
                    onClick={() => onToggleWeekday(dayIdx)}
                    className={`press min-h-11 min-w-11 rounded-xl px-1 t-small font-bold transition-colors disabled:opacity-45 ${
                      selected ? 'onb-chip-selected' : 'glass-pill text-muted'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
            <p className="mt-2 text-xs leading-4 text-muted">
              Pick the 2 to 6 days you already lift. We keep these exact days.
            </p>
          </section>

          <section aria-labelledby="split-preset-title">
            <h4 id="split-preset-title" className="mb-2 t-strong text-ink">
              Which split do you follow?
            </h4>
            <div role="group" aria-labelledby="split-preset-title" className="flex flex-col gap-2">
              {presets.map((preset) => {
                const selected = splitId === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selected}
                    data-split-option={preset.id}
                    onClick={() => onSelectSplit(preset.id)}
                    className={`press onb-card flex min-h-[60px] w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left ${
                      selected ? 'onb-card-selected' : ''
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block t-strong text-ink">{preset.name}</span>
                      <span className="mt-0.5 block t-small text-muted">{preset.tagline}</span>
                    </span>
                    <SelectionIndicator selected={selected} />
                  </button>
                )
              })}
            </div>
          </section>

          <section
            aria-labelledby="split-day-focus-title"
            className="satin-card rounded-2xl border border-line bg-surface px-3.5 py-3"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h4 id="split-day-focus-title" className="t-strong text-ink">
                What you train each day
              </h4>
              <span className="t-small text-muted">Tap any day to adjust</span>
            </div>
            <ul className="mt-2 divide-y divide-line border-t border-line">
              {scheduleDays.map((weekday, idx) => {
                const focus = dayFocuses[idx] ?? 'full_body'
                const label = DAY_NAMES[weekday] ?? ''
                return (
                  <li key={weekday} className="flex items-center justify-between gap-3 py-2 first:pt-2.5 last:pb-0.5">
                    <span className="glass-pill inline-flex h-8 min-w-[46px] items-center justify-center rounded-lg px-2 text-[12px] font-bold text-ink">
                      {label}
                    </span>
                    <select
                      aria-label={`Workout focus for ${label}`}
                      data-testid={`day-focus-${weekday}`}
                      value={focus}
                      onChange={(e) => onChangeDayFocus(idx, e.target.value as DayFocusId)}
                      className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 t-small font-semibold text-ink"
                    >
                      {DAY_FOCUS_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </li>
                )
              })}
            </ul>
          </section>

          {conflicts.primaryDescription && (
            <div className="onb-info flex flex-col gap-2.5 rounded-2xl px-3.5 py-3" data-testid="split-overlap-notice">
              <div className="flex items-start gap-2.5">
                <InfoIcon />
                <p className="t-small text-muted">
                  <strong className="font-semibold text-ink">Overlap spotted: </strong>
                  {conflicts.primaryDescription}. We can space these apart on your same gym days.
                </p>
              </div>
              <button
                type="button"
                aria-pressed={allowSpacingReorder}
                onClick={onToggleSpacingReorder}
                className={`press min-h-11 w-full rounded-xl px-3 py-2 t-small font-semibold ${
                  allowSpacingReorder ? 'onb-chip-selected' : 'glass-pill text-ink'
                }`}
              >
                {allowSpacingReorder ? 'Spacing overlapping days across your schedule' : 'Space out overlapping days for me'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
