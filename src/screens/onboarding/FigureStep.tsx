import { BodyMap } from '../../components/BodyMap'
import { FIGURE_PAIR } from '../../data/bodyart'
import type { BodyFigure } from '../../db'
import { SelectionIndicator } from './SelectionChrome'
import { ONBOARDING_FIGURE_OPTIONS } from './steps'

function MaleSymbol({ className, selected }: { className?: string; selected: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={className}
      style={{ color: 'var(--figure-male-accent)', opacity: selected ? 1 : 0.88 }}
    >
      <circle cx="10" cy="14" r="5.5" fill="none" stroke="currentColor" strokeWidth="2.3" />
      <path
        d="M14 10L19 5M15 5H19V9"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function FemaleSymbol({ className, selected }: { className?: string; selected: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={className}
      style={{ color: 'var(--figure-female-accent)', opacity: selected ? 1 : 0.88 }}
    >
      <circle cx="12" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="2.3" />
      <path
        d="M12 14.5V21M9 18H15"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function glowStyle(id: BodyFigure, selected: boolean) {
  const alpha = selected ? 26 : 18
  if (id === 'male') {
    return {
      backgroundImage: `radial-gradient(circle at 50% 44%, color-mix(in srgb, var(--figure-male-accent) ${alpha}%, transparent) 0%, transparent 68%)`,
    }
  }
  if (id === 'female') {
    return {
      backgroundImage: `radial-gradient(circle at 50% 44%, color-mix(in srgb, var(--figure-female-accent) ${alpha}%, transparent) 0%, transparent 68%)`,
    }
  }
  const dual = selected ? 22 : 15
  return {
    backgroundImage: `radial-gradient(circle at 30% 44%, color-mix(in srgb, var(--figure-male-accent) ${dual}%, transparent) 0%, transparent 56%), radial-gradient(circle at 70% 44%, color-mix(in srgb, var(--figure-female-accent) ${dual}%, transparent) 0%, transparent 56%)`,
  }
}

export interface FigureStepProps {
  questionId: string
  value: BodyFigure | null
  onSelect: (figure: BodyFigure) => void
}

/** Showcase B: High-contrast 3-column muscle map selector with Competition Emerald selection and cobalt / rose symbols below each figure. */
export function FigureStep({ questionId, value, onSelect }: FigureStepProps) {
  return (
    <>
      <div key="l-figure" role="group" aria-labelledby={questionId} className="step-list mt-5 grid grid-cols-3 gap-2 md:gap-3">
        {ONBOARDING_FIGURE_OPTIONS.map((opt) => {
          const selected = value === opt.id
          const [frontFigure, backFigure] = FIGURE_PAIR[opt.id]
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(opt.id)}
              data-figure-option={opt.id}
              className={`press onb-card flex min-h-12 min-w-0 flex-col items-center rounded-2xl p-1.5 pb-3 text-center ${
                selected ? 'onb-card-selected' : ''
              }`}
            >
              <span
                aria-hidden="true"
                className="figure-well relative flex h-[196px] w-full flex-col items-center justify-between overflow-hidden rounded-[12px] pt-2.5 pb-2 md:h-[234px]"
              >
                <span className="pointer-events-none absolute inset-0" style={glowStyle(opt.id, selected)} />
                {selected && (
                  <span className="pointer-events-none absolute top-2 right-2 z-30">
                    <SelectionIndicator selected size="sm" />
                  </span>
                )}
                {opt.id === 'mixed' ? (
                  <>
                    <span className="relative z-20 grid w-full flex-1 grid-cols-2 items-center justify-items-center gap-0.5 px-1 md:gap-1.5">
                      <BodyMap
                        figure={frontFigure}
                        view="front"
                        highContrast
                        className="aspect-[1/2] h-auto max-h-[104px] w-full max-w-[44px] md:max-h-[136px] md:max-w-[62px]"
                      />
                      <BodyMap
                        figure={backFigure}
                        view="back"
                        highContrast
                        className="aspect-[1/2] h-auto max-h-[104px] w-full max-w-[44px] md:max-h-[136px] md:max-w-[62px]"
                      />
                    </span>
                    <span className="relative z-20 grid h-5 w-full grid-cols-2 place-items-center px-1">
                      <MaleSymbol selected={selected} className="size-[17px]" />
                      <FemaleSymbol selected={selected} className="size-[17px]" />
                    </span>
                  </>
                ) : (
                  <>
                    <span className="relative z-20 flex w-full flex-1 items-center justify-center px-1">
                      <BodyMap
                        figure={frontFigure}
                        view="front"
                        highContrast
                        className="aspect-[1/2] h-auto max-h-[144px] w-full max-w-[72px] md:max-h-[178px] md:max-w-[90px]"
                      />
                    </span>
                    <span className="relative z-20 flex h-5 w-full items-center justify-center">
                      {opt.id === 'male' ? (
                        <MaleSymbol selected={selected} className="size-[18px]" />
                      ) : (
                        <FemaleSymbol selected={selected} className="size-[18px]" />
                      )}
                    </span>
                  </>
                )}
              </span>
              <span className="mt-2.5 flex min-h-[36px] flex-col items-center justify-center px-0.5">
                <span className={`text-[13px] leading-[16px] text-ink ${selected ? 'font-bold' : 'font-semibold'}`}>
                  {opt.label}
                </span>
                {opt.subLabel && <span className="mt-0.5 text-xs leading-4 text-muted">{opt.subLabel}</span>}
              </span>
            </button>
          )
        })}
      </div>
      <p className="mt-4 t-small text-muted">
        Only changes the muscle drawings on your workouts and Body tab. Your plan stays the same, and you can switch anytime.
      </p>
    </>
  )
}
