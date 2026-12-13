import { BodyMap } from '../../components/BodyMap'
import { FIGURE_PAIR } from '../../data/bodyart'
import type { BodyFigure } from '../../db'
import { ONBOARDING_FIGURE_OPTIONS } from './steps'

function MaleSymbol({ className, selected }: { className?: string; selected: boolean }) {
  return (
    <svg
      viewBox="0 0 100 120"
      aria-hidden="true"
      className={className}
      style={{ color: 'var(--figure-male-accent)', opacity: selected ? 1 : 0.82 }}
    >
      <circle cx="44" cy="70" r="24" fill="none" stroke="currentColor" strokeWidth="10" />
      <path
        d="M61 53 L83 31 M66 31 H83 V48"
        fill="none"
        stroke="currentColor"
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function FemaleSymbol({ className, selected }: { className?: string; selected: boolean }) {
  return (
    <svg
      viewBox="0 0 100 120"
      aria-hidden="true"
      className={className}
      style={{ color: 'var(--figure-female-accent)', opacity: selected ? 1 : 0.82 }}
    >
      <circle cx="50" cy="44" r="24" fill="none" stroke="currentColor" strokeWidth="10" />
      <path
        d="M50 68 V108 M34 90 H66"
        fill="none"
        stroke="currentColor"
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function glowStyle(id: BodyFigure, selected: boolean) {
  const alpha = selected ? 28 : 20
  if (id === 'male') {
    return {
      backgroundImage: `radial-gradient(circle at 50% 54%, color-mix(in srgb, var(--figure-male-accent) ${alpha}%, transparent) 0%, transparent 72%)`,
    }
  }
  if (id === 'female') {
    return {
      backgroundImage: `radial-gradient(circle at 50% 54%, color-mix(in srgb, var(--figure-female-accent) ${alpha}%, transparent) 0%, transparent 72%)`,
    }
  }
  const dual = selected ? 24 : 17
  return {
    backgroundImage: `radial-gradient(circle at 30% 54%, color-mix(in srgb, var(--figure-male-accent) ${dual}%, transparent) 0%, transparent 56%), radial-gradient(circle at 70% 54%, color-mix(in srgb, var(--figure-female-accent) ${dual}%, transparent) 0%, transparent 56%)`,
  }
}

export interface FigureStepProps {
  questionId: string
  value: BodyFigure | null
  onSelect: (figure: BodyFigure) => void
}

/** Showcase B: High-contrast 3-column muscle map selector with cobalt blue / rose pink backdrop symbols. */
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
              className={`press hover-surface flex min-h-12 min-w-0 flex-col items-center rounded-2xl border-[1.5px] bg-surface p-1.5 pb-3 text-center ${
                selected ? 'border-ink' : 'border-line'
              }`}
              style={selected ? { boxShadow: 'inset 0 0 0 1px var(--text-ink)' } : undefined}
            >
              <span
                aria-hidden="true"
                className="figure-well relative flex h-[170px] w-full items-center justify-center overflow-hidden rounded-[11px] md:h-[214px]"
              >
                <span className="pointer-events-none absolute inset-0" style={glowStyle(opt.id, selected)} />
                {opt.id === 'mixed' ? (
                  <span className="relative flex w-full items-center justify-center gap-0.5 px-0.5 md:gap-1.5">
                    <span className="relative flex items-center justify-center">
                      <MaleSymbol
                        selected={selected}
                        className="pointer-events-none absolute top-1/2 left-1/2 z-10 h-[56px] w-[48px] -translate-x-1/2 -translate-y-1/2 md:h-[74px] md:w-[64px]"
                      />
                      <BodyMap
                        figure={frontFigure}
                        view="front"
                        highContrast
                        className="relative z-20 h-[92px] w-[46px] shrink-0 md:h-[132px] md:w-[66px]"
                      />
                    </span>
                    <span className="relative flex items-center justify-center">
                      <FemaleSymbol
                        selected={selected}
                        className="pointer-events-none absolute top-1/2 left-1/2 z-10 h-[56px] w-[48px] -translate-x-1/2 -translate-y-1/2 md:h-[74px] md:w-[64px]"
                      />
                      <BodyMap
                        figure={backFigure}
                        view="back"
                        highContrast
                        className="relative z-20 h-[92px] w-[46px] shrink-0 md:h-[132px] md:w-[66px]"
                      />
                    </span>
                  </span>
                ) : (
                  <span className="relative flex items-center justify-center">
                    {opt.id === 'male' ? (
                      <MaleSymbol
                        selected={selected}
                        className="pointer-events-none absolute top-1/2 left-1/2 z-10 h-[96px] w-[82px] -translate-x-1/2 -translate-y-1/2 md:h-[120px] md:w-[102px]"
                      />
                    ) : (
                      <FemaleSymbol
                        selected={selected}
                        className="pointer-events-none absolute top-1/2 left-1/2 z-10 h-[96px] w-[82px] -translate-x-1/2 -translate-y-1/2 md:h-[120px] md:w-[102px]"
                      />
                    )}
                    <BodyMap
                      figure={frontFigure}
                      view="front"
                      highContrast
                      className="relative z-20 h-[146px] w-[73px] shrink-0 md:h-[186px] md:w-[93px]"
                    />
                  </span>
                )}
              </span>
              <span className="mt-2.5 flex min-h-[34px] flex-col items-center justify-center px-0.5">
                <span className={`text-[13px] leading-[16px] text-ink ${selected ? 'font-bold' : 'font-semibold'}`}>
                  {opt.label}
                </span>
                {opt.subLabel && <span className="mt-0.5 text-[11px] leading-[14px] text-muted">{opt.subLabel}</span>}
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
