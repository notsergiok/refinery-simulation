import {displayNumber} from './display-number.mjs';
import { EXAMPLES } from './balance-examples.mjs'

const number = displayNumber({maximumFractionDigits: 3})
const evidence = {game_assumption:'Сценарное допущение', design:'Проектный баланс', textbook:'Учебный пример', illustrative:'Иллюстративный пример', stoichiometric:'Стехиометрический пример'}
const total = streams => Object.values(streams).reduce((a,b) => a+b, 0)
function item(tag, text) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}

export function renderReferenceBalances(element, cardId) {
  const examples = EXAMPLES.filter(b => b.cards.includes(cardId))
  element.replaceChildren()
  if (!examples.length) return
  const wrapper = item('section')
  wrapper.className = 'reference-balances'
  wrapper.append(item('h3','Расчётные примеры потоков'))
  for (const example of examples) {
    const details = item('details')
    const summary = item('summary',example.id+' · '+example.name)
    details.append(summary,item('p',(evidence[example.kind] || 'Баланс из справочника')+' · '+example.basis.replace('Игровой сценарий, ','базис в ')))
    const table = item('table')
    for (const [heading, streams] of [['Вход',example.inputs],['Выход',example.outputs]]) {
      const row = table.insertRow()
      const th = item('th',heading)
      th.scope = 'col'
      row.append(th,item('th',number.format(total(streams))+' т'))
      for (const [name, mass] of Object.entries(streams)) {
        const stream = table.insertRow()
        stream.append(item('td',name),item('td',number.format(mass)+' т'))
      }
    }
    details.append(table)
    if (example.note) details.append(item('p',example.note))
    wrapper.append(details)
  }
  element.append(wrapper)
}
