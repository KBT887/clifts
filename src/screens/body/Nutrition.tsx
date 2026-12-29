import { useState } from 'react'
import { getSettings, useLive } from '../../db'
import { bodyValueIn, byKind, listBodyEntries } from '../../db/bodyLog'
import { toKg } from '../../lib/units'
import { activity, estimate, foods, plate } from './food'

const field = 'mt-1 block min-h-12 w-full rounded-xl border border-line-strong bg-surface px-2 t-body text-ink'
const source = 'https://www.canada.ca/en/health-canada/services/food-nutrition/healthy-eating/'

function Totals({ values }: { values: ReturnType<typeof plate> }) {
  return (
    <div className="my-3 rounded-xl bg-surface p-4" aria-live="polite" aria-atomic="true">
      <strong className="t-title">{values.kcal} kcal</strong>
      <div className="mt-1 flex flex-wrap gap-x-3 t-small">
        <span>{values.protein} g protein</span><span>{values.carbs} g carbs</span><span>{values.fat} g fat</span>
      </div>
    </div>
  )
}

function Meal() {
  const [choices, setChoices] = useState([0, 0, 0])
  const [portions, setPortions] = useState([1, 2, 1])
  const items = foods.map((group, i) => group[choices[i]])
  return (
    <section className="mt-5 min-w-0">
      <h2 className="t-title">Meal ideas</h2>
      <p className="mt-1 t-small text-muted">Pick a protein and try a pairing. Adjust the cooked portions to suit you.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {['Rice bowl', 'Quinoa salad', 'Stuffed sweet potato'].map((name, i) => (
          <button key={name} className="press min-h-11 rounded-full border border-line-strong px-3 t-small"
            onClick={() => {
              setChoices([choices[0], i, i === 1 ? 1 : 0])
              setPortions([1, i === 2 ? 3 : 2, 1])
            }}>{name}</button>
        ))}
      </div>
      {items.map(([name, grams], i) => (
        <div key={i} className="flex items-center gap-2 border-b border-line py-2">
          <select aria-label={['Protein food', 'Grain or potato', 'Vegetable or fruit'][i]} className={field + ' min-w-0 flex-1'}
            value={choices[i]} onChange={e => setChoices(choices.with(i, Number(e.target.value)))}>
            {foods[i].map(([food], j) => <option key={food} value={j}>{food}</option>)}
          </select>
          <button className="press size-11 t-title disabled:opacity-40" aria-label={'Less ' + name} disabled={portions[i] <= .5}
            onClick={() => setPortions(portions.with(i, portions[i] - .5))}>−</button>
          <span className="w-14 text-center t-small">{grams * portions[i]} g</span>
          <button className="press size-11 t-title disabled:opacity-40" aria-label={'More ' + name} disabled={portions[i] >= 5}
            onClick={() => setPortions(portions.with(i, portions[i] + .5))}>+</button>
        </div>
      ))}
      <h3 className="mt-4 t-strong">{items[0][0]} with {items[1][0].toLowerCase()} and {items[2][0].toLowerCase()}</h3>
      <p className="mt-1 t-small text-muted">{[
        'Layer the toppings over warm rice in a bowl.',
        'Toss the cooked quinoa with bite-sized pieces of your toppings.',
        'Split the potato, fluff the centre with a fork and pile the fillings on top.',
      ][choices[1]]}</p>
      <Totals values={plate(items, portions)} />
      <p className="t-small text-muted">One meal without added oil or sauce, estimated from <a className="underline" target="_blank" rel="noreferrer"
        href={source + 'nutrient-data/nutrient-value-some-common-foods-2008.html'}>Health Canada food tables</a>. Check labels for your ingredients.</p>
    </section>
  )
}

export default function Nutrition() {
  const settings = useLive(() => getSettings())
  const latest = useLive(async () => byKind(await listBodyEntries()).weight.at(-1))
  const [age, setAge] = useState('')
  const [height, setHeight] = useState<string>()
  const [weight, setWeight] = useState<string>()
  const [sex, setSex] = useState('')
  const [level, setLevel] = useState('')
  const unit = settings?.unitSystem ?? 'kg'
  const cm = height ?? settings?.heightCm ?? ''
  const mass = weight ?? (latest ? bodyValueIn(latest, unit) : '')
  const daily = estimate(sex, level === '' ? -1 : Number(level), Number(age), Number(cm), toKg(Number(mass), unit))
  return (
    <div className="pane-2">
      <section className="mt-5 min-w-0">
        <h2 className="t-title">Daily maintenance</h2>
        <p className="mt-1 t-small text-muted">For healthy adults 19 and up, outside pregnancy and breastfeeding. Edits here stay on this screen.</p>
        <div className="mt-3 grid grid-cols-3 gap-2 t-small">
          <label>Age<input className={field} type="number" min="19" max="110" value={age} onChange={e => setAge(e.target.value)} /></label>
          <label>Height (cm)<input className={field} type="number" min="100" max="250" step="any" value={cm} onChange={e => setHeight(e.target.value)} /></label>
          <label>Weight ({unit})<input className={field} type="number" min="0" step="any" value={mass} onChange={e => setWeight(e.target.value)} /></label>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 t-small">
          <label>Sex for equation<select className={field} value={sex} onChange={e => setSex(e.target.value)}>
            <option value="">Choose</option><option value="female">Female</option><option value="male">Male</option>
          </select></label>
          <label>Daily activity<select className={field} value={level} onChange={e => setLevel(e.target.value)}>
            <option value="">Choose</option>{activity.map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select></label>
        </div>
        {daily ? <Totals values={daily} /> : <p role="status" className="my-3 t-small">Enter age 19–110, height 100–250 cm and weight {unit === 'kg' ? '30–300 kg' : '67–661 lb'}. Choose sex and activity to see an estimate.</p>}
        <p className="t-small text-muted"><a className="underline" target="_blank" rel="noreferrer"
          href={source + 'dietary-reference-intakes/tables/equations-estimate-energy-requirement.html'}>Health Canada equations and activity examples</a>. Your needs can vary. The <a className="underline" target="_blank" rel="noreferrer"
          href={source + 'dietary-reference-intakes/tables/reference-values-macronutrients.html'}>example split</a> uses 20% of calories from protein, 50% from carbs and 30% from fat.</p>
      </section>
      <Meal />
    </div>
  )
}
