import {URALS_ASSAY,URALS_QUALITY_REFERENCE,URALS_SULFUR} from '../urals-assay.mjs';
import {URALS_TBP} from './quality-properties.mjs';
import {assayData} from './assay-data.mjs';

// Keep the engineering state independent of the source metadata. The former
// can be passed directly to makeStream and saved with a particular delivery.
export const crudeAssays = {
  urals:{densityKgM3:URALS_ASSAY.densityAt15C_kgM3,sulfurWtPct:URALS_QUALITY_REFERENCE.sulfurWtPct,
    tbpFractions:URALS_TBP,tbpSulfurWtPct:URALS_SULFUR}
};
export const crudeCatalog = {
  urals:{label:'Urals',origin:'Россия',source:URALS_ASSAY.source,reference:'Stratiev et al. · табл. 1',
    apiGravity:URALS_QUALITY_REFERENCE.apiGravity,pourPointC:-6,viscosity40C:12.6,asphaltenesWtPct:3.6,
    method:'Массовая TBP · S по фракциям из S8',measured:true,
    notes:'Свойства нефти и распределение серы относятся к другим пробам (S8, S9). Плотности фракций оценочные.',
    qualitySource:URALS_QUALITY_REFERENCE.supplement},
};
const methods={
  supplier:{method:'Массовые и объёмные выходы · S по фракциям',notes:'Границы пересчитаны линейно. Лёгкие концы входят в первую фракцию. Сера согласована с целой пробой.'},
  volume:{method:'Объёмные выходы × плотности · S по фракциям',notes:'Точки пересчитаны из °F. Граница 1000 °F принята за 540 °C, плотности при 60 °F приняты за плотности при 15 °C.'},
  mass:{method:'Массовая кривая разгонки',notes:'Линейная интерполяция выходов. Содержание серы и плотность отдельных фракций оценочные.'},
  stratiev:{method:'Массовая TBP · S по фракциям из S8',source:URALS_QUALITY_REFERENCE.supplement,
    notes:'Объединены таблицы по сорту. Совпадение проб не гарантировано. Плотность нефти оценена по SG, плотности фракций расчётные.'},
};
const weighted=(m,x)=>m.reduce((total,q,i)=>total+q*x(i),0);
for(const [id,row] of Object.entries(assayData)){
  const {type,densityKgM3,sulfurWtPct,tbpFractions:m,tbpSulfurWtPct:s,tbpDensityKgM3:d,...metadata}=row;
  crudeCatalog[id]={...metadata,...methods[type],measured:true};
  // Remove rounding error in tabulated yields without assigning it to one cut.
  const total=m.reduce((a,b)=>a+b,0);
  const f=m.map(q=>q/total);
  const sample=crudeAssays[id]={densityKgM3,sulfurWtPct,tbpFractions:f};
  if(s){
    const mean=weighted(f,i=>s[i]);
    sample.tbpSulfurWtPct=s.map(q=>q*sulfurWtPct/mean);
  }
  if(d){
    const scale=densityKgM3*weighted(f,i=>1/d[i]);
    sample.tbpDensityKgM3=d.map(q=>q*scale);
  }
}

const scenario={measured:false,source:null,reference:'Учебный сценарий',origin:'Условная смесь',
  method:'Заданные доли TBP',notes:'Синтетический пример для сравнения режимов.'};
crudeCatalog.light={...scenario,label:'Лёгкая малосернистая'};
crudeCatalog.heavy={...scenario,label:'Тяжёлая сернистая'};
crudeAssays.light={densityKgM3:830,sulfurWtPct:0.6,tbpFractions:[.13,.17,.12,.25,.20,.13]};
crudeAssays.heavy={densityKgM3:920,sulfurWtPct:2.8,tbpFractions:[.045,.075,.08,.19,.31,.30]};

// Eagle Ford Condensate has gravity but no laboratory TBP in our register.
// Interpolate two measured condensates in API space, never label it measured.
const fraction=(55-crudeCatalog.coralCondensate.apiGravity)/
  (crudeCatalog.gorgonCondensate.apiGravity-crudeCatalog.coralCondensate.apiGravity);
crudeCatalog.eagleFordCondensate={...scenario,label:'Eagle Ford Condensate · аналог',origin:'США',
  apiGravity:55,reference:'Реестр сырья · Eagle Ford Condensate, 55 °API',
  method:'Расчётный аналог по Coral и Gorgon',notes:'Кривая TBP интерполирована по °API двух конденсатов. Сера 0,05 % принята для сценария. Для расчёта по отгрузочной партии нужен её паспорт.'};
crudeAssays.eagleFordCondensate={densityKgM3:999.016*141.5/(55+131.5),sulfurWtPct:.05,
  tbpFractions:crudeAssays.coralCondensate.tbpFractions.map((v,i)=>v+(crudeAssays.gorgonCondensate.tbpFractions[i]-v)*fraction)};
// For this scenario distribute sulfur using the same normalized enrichment
// curve as the integrated design, preserving the assumed bulk assay.
const eagle=crudeAssays.eagleFordCondensate;
const sulfurMean=weighted(eagle.tbpFractions,i=>URALS_SULFUR[i]);
eagle.tbpSulfurWtPct=URALS_SULFUR.map(v=>v*eagle.sulfurWtPct/sulfurMean);
