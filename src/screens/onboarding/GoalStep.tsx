import { MAIN_GOAL_OPTIONS, MUSCLE_FOCUS_OPTIONS, type GoalIntent, type MuscleFocus } from './steps'

function GoalIcon({ id }: { id: GoalIntent }) {
  if (id === 'muscle') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="2" />
        <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="2" />
        <path d="M12 3.5V6.5M12 17.5V20.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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
    <div key="l-goal" className="step-list mt-5 flex flex-col gap-3">
      <div role="group" aria-labelledby={questionId} className="flex flex-col gap-2.5">
        {MAIN_GOAL_OPTIONS.map((opt) => {
          const selected = goalIntent === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={selected}
              data-goal-intent={opt.id}
              onClick={() => onSelectGoal(opt.id)}
              className={`press flex min-h-[76px] w-full items-start gap-3 rounded-2xl border-[1.5px] px-4 py-3.5 text-left ${
                selected ? 'border-ink bg-ink text-on-ink' : 'satin-card border-line bg-surface hover-surface'
              }`}
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-[10px] border ${
                  selected
                    ? 'border-on-ink/15 bg-on-ink/10 text-on-ink'
                    : 'border-line bg-canvas/75 text-ink'
                }`}
              >
                <GoalIcon id={opt.id} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block t-strong">{opt.name}</span>
                <span className={`mt-0.5 block t-small ${selected ? 'text-on-ink opacity-80' : 'text-muted'}`}>
                  {opt.description}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      {showFocus && (
        <section
          aria-labelledby="onboarding-muscle-focus-title"
          data-testid="onboarding-muscle-focus"
          className="rounded-2xl border border-line bg-surface/60 px-3.5 py-3"
        >
          <div className="mb-2.5 flex items-baseline justify-between gap-2">
            <h4 id="onboarding-muscle-focus-title" className="t-small font-bold text-ink">
              Extra muscle focus
            </h4>
            <span className="t-small text-muted">Optional</span>
          </div>
          <div role="group" aria-labelledby="onboarding-muscle-focus-title" className="grid grid-cols-3 gap-1.5">
            {MUSCLE_FOCUS_OPTIONS.map((opt) => {
              const active = muscleFocus === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectFocus(opt.id)}
                  className={`press min-h-11 rounded-[10px] border px-2 t-small font-semibold ${
                    active
                      ? 'border-ink bg-ink text-on-ink'
                      : 'recessed-well border-line text-muted hover-dim'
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
