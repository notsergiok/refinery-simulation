import { displayNumber } from './display-number.mjs'
import { M } from './scenario-data.mjs'

const number = displayNumber({maximumFractionDigits: 2})
const signed = displayNumber({maximumFractionDigits: 2, signDisplay: 'exceptZero'})

function cumulative(world) {
  const diesel=world.soldByMaterial[M.diesel]+(world.soldByMaterial[M.finishedDiesel]??0)
  return [world.distilledTonnes, world.soldByMaterial[M.gasoline], diesel, world.sold]
}

// Record the last completed model tick just before the operator changes service
// status. Later totals include material that was already in pipes and buffers.
export function beginProductionComparison(world, label) {
  const rates = [0, 0, 0, 0]
  for (const n of world.nodes) {
    if (n.recipe?.distillation) rates[0] += n.rate * n.recipe.inputs[0][1]
    if (n.process !== 'sale') continue
    if (n.inputs.length === 1 && n.inputs[0] === M.gasoline) rates[1] += n.rate
    if (n.inputs.length === 1 && (n.inputs[0] === M.diesel || n.inputs[0] === M.finishedDiesel)) rates[2] += n.rate
    rates[3] += n.rate
  }
  world.productionComparison = {label, time:world.time, totals:cumulative(world), rates,includesFinishedDiesel:true}
}

export function productionComparison(world) {
  const saved = world.productionComparison
  if (!saved) return null
  const seconds = world.time - saved.time
  const totals = cumulative(world)
  // An old observation stored only direct diesel sales as its baseline.
  if(!saved.includesFinishedDiesel)totals[2]=world.soldByMaterial[M.diesel]
  const rows = ['Первичная перегонка', 'Отгрузка бензина', 'Отгрузка ДТ', 'Отгрузка всего'].map((label,i) => {
    const before = saved.rates[i] * 3600
    const after = seconds > 0 ? (totals[i] - saved.totals[i]) * 3600 / seconds : null
    return {label, before, after, delta: after === null ? null : after - before}
  })
  return {label:saved.label, seconds, rows}
}

function element(tag, value) {
  const el = document.createElement(tag)
  el.textContent = value
  return el
}

export function renderProductionComparison(container, world) {
  const comparison = productionComparison(world)
  container.hidden = !comparison
  if (!comparison) return
  const table = document.createElement('table')
  const header = table.createTHead().insertRow()
  for (const title of ['Показатель, т/ч', 'До', 'После', 'Изменение']) header.append(element('th',title))
  const body = table.createTBody()
  for (const row of comparison.rows) {
    const tr = body.insertRow()
    for (const text of [row.label,number.format(row.before),row.after === null ? '—' : number.format(row.after),
      row.delta === null ? '—' : signed.format(row.delta)]) tr.insertCell().textContent = text
  }
  const note = element('p','До переключения взят расход за последний модельный шаг. После — средний за прошедшие '+number.format(comparison.seconds)+' с.')
  note.className = 'quiet'
  container.classList.add('reference-balances')
  container.replaceChildren(element('h3',comparison.label), table, note)
}
