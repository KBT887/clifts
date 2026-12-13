import type { HeightUnit } from '../../lib/height'
import type { Unit } from '../../lib/units'

function ScaleIcon() {
  return (
    <svg viewBox="0 0 20 20" className="size-[18px] text-ink" aria-hidden="true" fill="none">
      <rect x="2.75" y="2.75" width="14.5" height="14.5" rx="3.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.2 10.6a4.2 4.2 0 0 1 7.6 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M10 10.6 11.9 7.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="10" cy="11.2" r="1" fill="currentColor" />
    </svg>
  )
}

function RulerIcon() {
  return (
    <svg viewBox="0 0 20 20" className="size-[18px] text-ink" aria-hidden="true" fill="none">
      <rect x="6.25" y="2.75" width="7.5" height="14.5" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M6.5 6.2H9.6 M6.5 9.2H8.6 M6.5 12.2H9.6 M6.5 15.0H8.6"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  )
}

/** Bottom-edge calibrated scale dial ticks with a Competition Emerald center mark. */
function ScaleTicks() {
  const ticks = Array.from({ length: 25 }, (_, i) => i)
  return (
    <svg
      viewBox="0 0 240 12"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-3 bottom-1.5 h-[10px] w-[calc(100%-24px)]"
    >
      {ticks.map((i) => {
        const x = i * 10
        const isCenter = i === 12
        const isMajor = i % 4 === 0
        return (
          <line
            key={i}
            x1={x}
            x2={x}
            y1={isCenter ? 1 : isMajor ? 5 : 8}
            y2={12}
            stroke={isCenter ? 'var(--emerald-dot)' : isMajor ? 'var(--stat-tick-major)' : 'var(--stat-tick)'}
            strokeWidth={isCenter ? 2.2 : 1.2}
            strokeLinecap="round"
          />
        )
      })}
    </svg>
  )
}

/** Bottom-edge precision ruler graduation ticks. */
function RulerTicks({ count = 25 }: { count?: number }) {
  const max = (count - 1) * 10
  const ticks = Array.from({ length: count }, (_, i) => i)
  return (
    <svg
      viewBox={`0 0 ${max} 12`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-3 bottom-1.5 h-[10px] w-[calc(100%-24px)]"
    >
      {ticks.map((i) => {
        const x = i * 10
        const isMajor = i % 5 === 0
        return (
          <line
            key={i}
            x1={x}
            x2={x}
            y1={isMajor ? 4 : 8}
            y2={12}
            stroke={isMajor ? 'var(--stat-tick-major)' : 'var(--stat-tick)'}
            strokeWidth={1.2}
            strokeLinecap="round"
          />
        )
      })}
    </svg>
  )
}

function UnitPill<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly [T, string][]
  onChange: (next: T) => void
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="recessed-well inline-flex shrink-0 items-center gap-0.5 rounded-[10px] p-0.5"
    >
      {options.map(([opt, text]) => {
        const active = value === opt
        return (
          <button
            key={opt}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt)}
            className={`press min-h-9 min-w-[38px] rounded-[8px] px-2.5 text-[13px] leading-[16px] font-bold ${
              active ? 'bg-ink text-on-ink shadow-xs' : 'text-muted hover-dim'
            }`}
          >
            {text}
          </button>
        )
      })}
    </div>
  )
}

export interface StatsStepProps {
  weightUnit: Unit
  weightText: string
  weightError: string | null
  onChangeWeightUnit: (unit: Unit) => void
  onChangeWeightText: (text: string) => void
  heightUnit: HeightUnit
  cmText: string
  feetText: string
  inchesText: string
  heightError: string | null
  onChangeHeightUnit: (unit: HeightUnit) => void
  onChangeCmText: (text: string) => void
  onChangeFeetText: (text: string) => void
  onChangeInchesText: (text: string) => void
  onSubmit: () => void
}

/** Step 6 (Personalize 2 of 3): Body weight & height cards with independent unit switches. */
export function StatsStep({
  weightUnit,
  weightText,
  weightError,
  onChangeWeightUnit,
  onChangeWeightText,
  heightUnit,
  cmText,
  feetText,
  inchesText,
  heightError,
  onChangeHeightUnit,
  onChangeCmText,
  onChangeFeetText,
  onChangeInchesText,
  onSubmit,
}: StatsStepProps) {
  return (
    <form
      key="l-stats"
      noValidate
      className="step-list mt-5 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
    >
      {/* Body weight satin card */}
      <section className="satin-card rounded-2xl border border-line bg-surface p-3.5" aria-labelledby="stats-weight-heading">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="hw-badge grid size-[34px] shrink-0 place-items-center rounded-[10px]" aria-hidden="true">
              <ScaleIcon />
            </span>
            <div className="min-w-0">
              <h4 id="stats-weight-heading" className="t-strong leading-[19px] text-ink">
                Body weight
              </h4>
              <p className="text-[11.5px] leading-[15px] text-muted">Also sets lifting units · strength ratio</p>
            </div>
          </div>
          <UnitPill
            label="Body weight unit"
            value={weightUnit}
            options={[
              ['lb', 'lb'],
              ['kg', 'kg'],
            ]}
            onChange={onChangeWeightUnit}
          />
        </div>

        <div className="stat-well relative mt-3 flex h-[64px] items-center rounded-xl px-4 pb-2">
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="next"
            aria-label={`Body weight (${weightUnit})`}
            aria-invalid={weightError ? true : undefined}
            aria-describedby={weightError ? 'stats-weight-error' : undefined}
            placeholder={weightUnit === 'lb' ? '182' : '82.5'}
            value={weightText}
            onChange={(e) => onChangeWeightText(e.target.value)}
            className="w-full min-w-0 bg-transparent text-[26px] leading-[30px] font-extrabold tracking-tight text-ink placeholder:text-muted/40 focus:outline-none"
          />
          <span className="ml-2 shrink-0 t-strong text-muted" aria-hidden="true">
            {weightUnit}
          </span>
          <ScaleTicks />
        </div>
        {weightError && (
          <p id="stats-weight-error" role="alert" className="mt-2 t-small text-ink">
            {weightError}
          </p>
        )}
      </section>

      {/* Height satin card */}
      <section className="satin-card rounded-2xl border border-line bg-surface p-3.5" aria-labelledby="stats-height-heading">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="hw-badge grid size-[34px] shrink-0 place-items-center rounded-[10px]" aria-hidden="true">
              <RulerIcon />
            </span>
            <div className="min-w-0">
              <h4 id="stats-height-heading" className="t-strong leading-[19px] text-ink">
                Height
              </h4>
              <p className="text-[11.5px] leading-[15px] text-muted">Body profile only</p>
            </div>
          </div>
          <UnitPill
            label="Height unit"
            value={heightUnit}
            options={[
              ['ft_in', 'ft / in'],
              ['cm', 'cm'],
            ]}
            onChange={onChangeHeightUnit}
          />
        </div>

        {heightUnit === 'cm' ? (
          <div className="stat-well relative mt-3 flex h-[64px] items-center rounded-xl px-4 pb-2">
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              aria-label="Height (cm)"
              aria-invalid={heightError ? true : undefined}
              aria-describedby={heightError ? 'stats-height-error' : undefined}
              placeholder="180"
              value={cmText}
              onChange={(e) => onChangeCmText(e.target.value)}
              className="w-full min-w-0 bg-transparent text-[26px] leading-[30px] font-extrabold tracking-tight text-ink placeholder:text-muted/40 focus:outline-none"
            />
            <span className="ml-2 shrink-0 t-strong text-muted" aria-hidden="true">
              cm
            </span>
            <RulerTicks count={25} />
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <div className="stat-well relative flex h-[64px] items-center rounded-xl px-3.5 pb-2">
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                enterKeyHint="next"
                aria-label="Height feet"
                aria-invalid={heightError ? true : undefined}
                aria-describedby={heightError ? 'stats-height-error' : undefined}
                placeholder="5"
                value={feetText}
                onChange={(e) => onChangeFeetText(e.target.value)}
                className="w-full min-w-0 bg-transparent text-[26px] leading-[30px] font-extrabold tracking-tight text-ink placeholder:text-muted/40 focus:outline-none"
              />
              <span className="ml-1.5 shrink-0 t-strong text-muted" aria-hidden="true">
                ft
              </span>
              <RulerTicks count={13} />
            </div>
            <div className="stat-well relative flex h-[64px] items-center rounded-xl px-3.5 pb-2">
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                enterKeyHint="done"
                aria-label="Height inches"
                aria-invalid={heightError ? true : undefined}
                aria-describedby={heightError ? 'stats-height-error' : undefined}
                placeholder="11"
                value={inchesText}
                onChange={(e) => onChangeInchesText(e.target.value)}
                className="w-full min-w-0 bg-transparent text-[26px] leading-[30px] font-extrabold tracking-tight text-ink placeholder:text-muted/40 focus:outline-none"
              />
              <span className="ml-1.5 shrink-0 t-strong text-muted" aria-hidden="true">
                in
              </span>
              <RulerTicks count={13} />
            </div>
          </div>
        )}
        {heightError && (
          <p id="stats-height-error" role="alert" className="mt-2 t-small text-ink">
            {heightError}
          </p>
        )}
      </section>

      {/* Calm on-device privacy notice */}
      <p className="rounded-2xl border border-line bg-surface px-4 py-3 t-small text-muted">
        <strong className="font-semibold text-ink">Stays on this device.</strong> Body weight unlocks your strength-to-bodyweight ratio on Progress; height stays in your Body profile. Neither changes your workouts.
      </p>
    </form>
  )
}
