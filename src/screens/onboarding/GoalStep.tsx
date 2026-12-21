import { SelectionIndicator } from './SelectionChrome'
import { MAIN_GOAL_OPTIONS, MUSCLE_FOCUS_OPTIONS, type GoalIntent, type MuscleFocus } from './steps'

function GoalIcon({ id }: { id: GoalIntent }) {
  if (id === 'muscle') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M6.5 6.5V17.5M17.5 6.5V17.5M4 9V15M20 9V15M6.5 12H17.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    )
  }
  if (id === 'strength') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M3 12H21M6 7.5V16.5M8.8 6V18M15.2 6V18M18 7.5V16.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    )
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 16.5L10 11.5L13.5 15L19 8.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M15 8.5H19V12.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export interface GoalStepProps {
  questionId: string
  goalIntent: GoalIntent | null
  muscleFocus: MuscleFocus
  onSelectGoal: (intent: GoalIntent) => void
  onSelectFocus: (focus: MuscleFocus) => void
}

/**
 * Step 3 of 4 (Your plan): Main training goal (Build muscle & physique, Get stronger, Lose weight & keep muscle)
 * with an inline optional Extra muscle focus strip (Balanced | Upper body | Lower & glutes) when muscle or lean is active.
 */
export function GoalStep({ questionId, goalIntent, muscleFocus, onSelectGoal, onSelectFocus }: GoalStepProps) {
  const showFocus = goalIntent === 'muscle' || goalIntent === 'lean'

  return (
    <div key="l-goal" className="step-list mt-4 flex flex-col gap-2.5">
      <div role="group" aria-labelledby={questionId} className="flex flex-col gap-2">
        {MAIN_GOAL_OPTIONS.map((opt) => {
          const selected = goalIntent === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={selected}
              data-goal-intent={opt.id}
              onClick={() => onSelectGoal(opt.id)}
              className={`press onb-card flex min-h-[76px] w-full items-center gap-3.5 rounded-2xl px-4 py-3 text-left ${
                selected ? 'onb-card-selected' : ''
              }`}
            >
              <span
                aria-hidden="true"
                className={`grid size-10 shrink-0 place-items-center rounded-[12px] ${
                  selected ? 'onb-badge-selected' : 'onb-badge'
                }`}
              >
                <GoalIcon id={opt.id} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block t-strong text-ink">{opt.name}</span>
                <span className="mt-0.5 block t-small text-muted">{opt.description}</span>
              </span>
              <SelectionIndicator selected={selected} />
            </button>
          )
        })}
      </div>

      {showFocus && (
        <section
          aria-labelledby="onboarding-muscle-focus-title"
          data-testid="onboarding-muscle-focus"
          className="satin-card rounded-2xl border border-line bg-surface px-4 py-3.5"
        >
          <div className="mb-2.5 flex items-baseline justify-between gap-2">
            <h4 id="onboarding-muscle-focus-title" className="t-strong text-ink">
              Extra muscle focus
            </h4>
            <span className="t-small text-muted">Optional</span>
          </div>
          <div
            role="group"
            aria-labelledby="onboarding-muscle-focus-title"
            className="recessed-well grid grid-cols-3 gap-1 rounded-xl p-1"
          >
            {MUSCLE_FOCUS_OPTIONS.map((opt) => {
              const active = muscleFocus === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectFocus(opt.id)}
                  className={`press min-h-11 min-w-0 rounded-[9px] px-1.5 py-1.5 text-center t-small font-semibold leading-tight ${
                    active ? 'onb-seg-active' : 'border border-transparent text-muted hover-dim'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </section>
      )}

      {goalIntent === 'lean' && (
        <p data-testid="onboarding-lean-note" className="px-0.5 t-small text-muted">
          C&apos; Lifts handles your lifting and recovery volume — it does not set diet or nutrition targets.
        </p>
      )}
    </div>
  )
}
