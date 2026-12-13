// Provision a private set from an offline study. The only deployment file
// written is the authenticated ciphertext. Read the login secret from stdin.
import {createHash,createHmac} from 'node:crypto';
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,basename} from 'node:path';
import {unlock} from '../project-vault.mjs';
import {profiles} from '../local-profiles.mjs';
import {sealCollection,unpackCollection} from '../protected-sites.mjs';
import {readSavedWorld} from '../saved-world.mjs';
import {productDestiny} from './product-destiny.mjs';
import {M} from '../scenario-data.mjs';
import {operatingStudy,gateStudy} from './operating-study.mjs';
import {newSite} from '../site-directory.mjs';

const [user,study,output]=process.argv.slice(2);
const filename=profiles[user]?.collection;
if(!filename||!study||!output||process.stdin.isTTY)throw Error('Укажите профиль, папку исследования и папку сборки. Передайте пароль через stdin.');
const session=await unlock(user,readFileSync(0,'utf8').replace(/\r?\n$/,''));
const json=(...path)=>JSON.parse(readFileSync(join(study,...path)));
const utilities=existsSync(join(study,'evidence.json'))?json('evidence.json'):null;
const observations=existsSync(join(study,'observations.json'))?json('observations.json'):{};
const audit=json('audit','report.json'),figures=json('figures','index.json'),sets=[];
for(const entry of json('index.json'))for(const {site:code,parameters} of entry.sites){
  if(!/^[A-Za-z0-9-]+$/.test(code))throw Error('Некорректный код проекта.');
  const group=entry.group,a=audit[group],flow=a.flows.find(r=>r.site===code);
  const content=readFileSync(join(study,'final',code+'.json'));
  const {record,mapping,simulation,summary}=JSON.parse(content);
  if(entry.observations)simulation.note=entry.observations+" "+simulation.note;
  if(mapping.reserveOfftake)simulation.issues.unshift('Для пуска предусмотрено резервное направление на отгрузку. Минимальная заявка на этих ветвях составляет '+Number(((mapping.reserveShare??.02)*100).toFixed(4)).toLocaleString('ru-RU')+' % от расхода, с ограничением по пропускной способности.');
  const profile=parameters.find(p=>p.label==='Профиль')?.value;
  const title=profile?code+' · '+profile:code;
  const id='site-'+createHmac('sha256',Buffer.from(session.key,'base64')).update('collection/site/'+code).digest('hex').slice(0,32);
  const site={...newSite(title.slice(0,80)),id,scenario:id};
  record.scenario=id;
  const images=figures[code].map(({title,file})=>{
    if(basename(file)!==file||!(/\.(png|svg)$/.test(file)))throw Error('Недопустимый тип схемы.');
    const mime=file.endsWith('.svg')?'svg+xml':'png';
    const src='data:image/'+mime+';base64,'+readFileSync(join(study,'figures',file),'base64');
    return {title,src};
  });
  Object.assign(summary,{site:code,group,feed:flow?.feed??null,products:flow?.products??null,gap:flow?.gap??null,
    annualFeed:a.annual?.feed??null,annualProducts:a.annual?.products??null});
  if(existsSync(join(study,'dyn',code+'.json'))){
    const run=json('dyn',code+'.json');
    if(run.day===360&&run.hash===createHash('sha256').update(content).digest('hex')){
      simulation.run=run;
      summary.observed=run.crude;
      summary.estimated=run.approx;
    }
  }
  if(existsSync(join(study,'calibration',code+'.json'))){
    const c=json('calibration',code+'.json');
    if(c.hash!==simulation.run?.hash||!simulation.run||c.site!==code)throw Error('Сверка не соответствует годовому расчёту.');
    simulation.calibration=c;
    if(simulation.repair){
      const baseline=json('baseline',code+'.json');
      if(baseline.hash!==c.baseline||baseline.id!==code||simulation.run.id!==code)
        throw Error('Нельзя сопоставить версии проекта.');
      simulation.operation=operatingStudy(record.world,simulation,baseline);
      summary.operation=simulation.operation.metrics;
      if(utilities){
        const {run}=simulation,{fuel,diesel,startupPurchases}=run;
        const ref=utilities[code];
        if(!ref||ref.group!==group||ref.year!==c.year||!fuel||!diesel||!startupPurchases)
          throw Error('Неполная сверка топливного баланса '+code);
        const destiny=productDestiny(record.world,run,a,c.fuels?.grades);
        if(Math.abs(destiny.total-summary.operation.actual.intermediate)>1e-5)
          throw Error('Разбивка по назначению не совпадает с отгрузкой '+code);
        const {rows,notes,...sales}=destiny;
        const {imported,autonomous}=fuel.scenarios;
        const startH2T=startupPurchases.reduce((s,p)=>s+(p.material===M.hydrogen?p.tonnes:0),0);
        const continuousH2T=fuel.h2.purchasedT-startH2T;
        if(continuousH2T<-.00001||[imported,autonomous].some(x=>!(Math.abs(x.residualMWh)<.001)))
          throw Error('Не сходится расчёт энергоресурсов '+code);
        const review=observations[code]??{};
        Object.assign(simulation,{destiny,utilitySource:ref,review});
        summary.utility={sales,startH2T,screenedT:diesel.sales.reduce((s,r)=>s+(r.screenedT??0),0),continuousH2T:Math.max(0,continuousH2T),
          ownPct:autonomous.ownFuelLossPct,gasPct:imported.ownFuelLossPct,deficit:autonomous.uncoveredMWh,
          pct:ref.pct,depth:ref.depth,group:ref.group,aggregate:ref.groupTotals??{crude:ref.crude,gas:ref.gas,fuel:ref.fuel,loss:ref.loss},
          comparable:!ref.partial&&review.comparable!==false&&Number.isFinite(ref.pct),
          highT:diesel.sales.filter(x=>[M.diesel,M.finishedDiesel].includes(x.material)).reduce((s,r)=>s+r.over10T,0)};
        const policy=record.world.sitePolicy;
        if(['gas','own','chp'].includes(policy?.mode)){
          const {dispatch,gate}=gateStudy(run,policy);
          summary.utility.dispatch={...dispatch,gasGapT:ref.gas===0?fuel.gasReceivedT:null};
          run.gate=gate;
        }
      }
      delete simulation.run.meters;
    }
    const {year,target,scenario,grouped,before,after,groupBefore,groupAfter,roadBefore,road,groupRoadBefore,groupRoad}=c;
    if(c.fuels)summary.fuels={
      grades:c.fuels.grades.map(({product,ecoClass,kt})=>({product,ecoClass,kt})),
      gasoline:simulation.run.classes.gasoline.indicative,diesel:simulation.run.classes.diesel.indicative,
      paired:c.fuels.contracts?{k5:c.fuels.contracts.k5.total,observed:c.fuels.contracts.observed.total}:null
    };
    summary.gasoline={year,target,scenario,grouped,before,after,groupBefore,groupAfter,roadBefore,road,groupRoadBefore,groupRoad};
  }
  if(simulation.repair&&!summary.operation)throw Error('Отсутствует годовая диагностика.');
  sets.push({site,summary,record,detail:{mapping,simulation,images,audit:a,parameters}});
}
const sealed=await sealCollection(session,sets);
const recovered=await unpackCollection(session,sealed);
for(const [i,r] of recovered.entries()){
  if(!readSavedWorld(r.record(),r.site.scenario)||JSON.stringify(r.record())!==JSON.stringify(sets[i].record)
    ||JSON.stringify(await r.detail())!==JSON.stringify(sets[i].detail))throw Error('Ошибка обратной проверки площадки.');
}
mkdirSync(output,{recursive:true});
writeFileSync(join(output,filename),sealed,{mode:0o600});
console.log('Проверено проектов',sets.length,'годовых прогонов',sets.filter(s=>s.detail.simulation.run).length,'размер',sealed.byteLength);
