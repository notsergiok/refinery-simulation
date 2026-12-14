import {displayNumber} from './display-number.mjs';
import { inspectProductPark } from './game-product-park.mjs';
import { setProductParkStrategy } from './engine.mjs';
import { escapeText } from './inspector-notes.mjs';

const f=displayNumber({maximumFractionDigits:2});
export function parkControls(world,group) {
  if(!['tank','finishedDieselPark'].includes(group.type) || !world.nodes.some(n=>n.groupId===group.id && n.key==='dieselA'))return '';
  const strategy=group.dieselStrategy??'separate';
  return '<section class="model-section"><label for="park-strategy" class="model-field">Маршрут дизельных партий<select id="park-strategy">'+
    '<option value="separate" '+(strategy==='separate'?'selected':'')+'>Раздельная отгрузка</option>'+
    '<option value="blend" '+(strategy==='blend'?'selected':'')+'>Смешение до спецификации</option></select></label>'+
    '<p class="quiet">Дорожный канал · сера до 10 мг/кг, цетановое число от 51. Прочие партии доступны промышленным покупателям.</p>'+
    '<div id="park-readout"></div></section>';
}
export function changeParkStrategy(world,group,strategy) {
  return setProductParkStrategy(world,group.id,strategy);
}
export function parkReadout(world,group,readQuality) {
  const park=inspectProductPark(world,group.id,readQuality);
  if(!park)return '';
  let html=park.tanks.map(t=>'<div class="park-tank"><h4>'+escapeText(t.label)+'</h4><strong>'+f.format(t.tonnes)+' / '+f.format(t.capacity)+' т</strong>'+
    '<div class="fill-gauge"><i style="width:'+Math.min(100,t.tonnes/t.capacity*100)+'%"></i></div>'+
    (t.quality && t.quote?'<p>'+f.format(t.quality.sulfurWtPct*10000)+' мг/кг S · '+escapeText(t.quote.channel)+' · '+f.format(t.quote.pricePerTonne)+' ₽/т</p>':'<p>Пустая ёмкость</p>')+'</div>').join('');
  if(park.strategy==='blend'){
    const b=park.blend;
    html+='<p class="quiet">'+(b.stream?
      'По текущим запасам возможна смесь из '+f.format(b.a)+' т А и '+f.format(b.b)+' т Б · '+f.format(b.stream.sulfurWtPct*10000)+' мг/кг серы.':
      'Для дозирования нужны две партии с подходящим запасом по сере и цетановому числу.')+'</p>';
  }
  return html;
}
