import {combustionSummary,coveredFuelBalance} from './fuel-balance.mjs';
import {displayNumber} from './display-number.mjs';

const estimate=displayNumber({maximumFractionDigits:1});
function estimatedMass(t){
  if(t>=1e6)return estimate.format(t/1e6)+' млн т';
  if(t>=1e3)return estimate.format(t/1e3)+' тыс. т';
  if(t<.05)return '< 0,1 т';
  return estimate.format(t)+' т';
}

export function attachGasBalance(parent,{el,unit}){
  const panel=el('section'),intro=el('p'),sale=el('p'),details=el('details');
  panel.className='ledger-gases';
  panel.append(intro,sale,details);
  parent.append(panel);
  return (world,report,boundary)=>{
    const sold=boundary?.sold.co2??0;
    const exhaust=boundary?.offsite.exhaust??0;
    panel.hidden=!boundary||!(exhaust||sold||boundary.received.air);
    if(panel.hidden)return;
    const fuel=coveredFuelBalance(world,report);
    const burn=combustionSummary(fuel);
    const sources=fuel?.gasSources??[];
    intro.hidden=!(exhaust||burn);
    intro.textContent='В дымовых газах учтены азот воздуха, водяной пар, остаточный кислород и CO₂.';
    sale.hidden=!sold;
    sale.replaceChildren('Концентрированный CO₂ в отгрузке ',el('strong',unit(sold,'т')));
    details.hidden=!sources.length;
    panel.hidden=intro.hidden&&sale.hidden&&details.hidden;
    if(details.hidden)return;

    const summary=el('summary',burn?'CO₂ от сжигания топлива на энергоузле':'Расход воздуха и выход газов по установкам');
    if(burn)summary.append(el('b','≈ '+estimatedMass(burn.co2T)));
    details.replaceChildren(summary);
    if(burn){
      details.append(el('p','На сжигание '+unit(burn.fuelT,'т')+' топлива подано '+unit(burn.airT,'т')+
        ' воздуха. С ним поступило около '+estimatedMass(burn.inertAirT)+' азота и аргона. Масса влажных дымовых газов составила '+
        unit(burn.flueGasT,'т')+'. В неё входит CO₂ от сжигания до улавливания. Другие источники CO₂ в эту оценку не входят.'));
    }
    const grid=el('table'),head=grid.createTHead().insertRow(),body=grid.createTBody();
    for(const label of ['Установка','Воздух, т','Дымовые газы, т']){
      const th=el('th',label);th.scope='col';head.append(th);
    }
    for(const s of [...sources].sort((a,b)=>b.airT-a.airT)){
      const row=body.insertRow(),th=el('th',s.label??s.id);th.scope='row';
      row.append(th,el('td',unit(s.airT)),el('td',unit(s.flueGasT)));
    }
    details.append(grid);
    if(burn?.ipccT){
      const link=el('a','IPCC 2006, т. 2, табл. 1.4');
      link.href='https://www.ipcc-nggip.iges.or.jp/public/2006gl/pdf/2_Volume2/V2_1_Ch1_Introduction.pdf#page=23';
      link.target='_blank';link.rel='noopener noreferrer';
      const source=el('p','Расчёт по теплоте сгорания и коэффициентам ');
      source.append(link,'. Для хвостового газа принят коэффициент заводского газа, для пропана — СУГ.');
      details.append(source);
    }
    if(burn?.elementalT)details.append(el('p','Для дополнительного сжигания CO₂ рассчитан по содержанию углерода в топливе.'));
  };
}
