import {fuelBalance} from '../fuel-balance.mjs';
import {auditDispatch} from './dispatch-audit.mjs';
import {dieselReview} from './diesel-review.mjs';
import {operatingMeters,physicalTransfers} from './operation-meters.mjs';
// Check one cold start against the stationary plan and the stock ledger.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {copyDesign,calculateStudy} from '../annual-study.mjs';
import {periodReport} from '../game-ledger.mjs';
import {M,MATERIALS} from '../scenario-data.mjs';
import {totals} from '../engine.mjs';
import {prepareDesign} from '../crude-intake.mjs';
import {fuelClassBreakdown} from '../game-fuel-classes.mjs';
import {gasolineReceipts} from '../gasoline-receipts.mjs';
import {gasolineMeters} from './gasoline-meters.mjs';
const [id,input,out,capture]=process.argv.slice(2);
if(!id||!input||!out||!/^[-a-zA-Z0-9]+$/.test(id))throw Error('site id required');
mkdirSync(out,{recursive:true,mode:0o700});
if(capture)mkdirSync(capture,{recursive:true,mode:0o700});
const started=Date.now(),file=readFileSync(input+'/'+id+'.json'),hash=createHash('sha256').update(file).digest('hex');
const {record,simulation:s}=JSON.parse(file);
const w=copyDesign(prepareDesign(record.world));
const rows=arr=>arr.map((v,i)=>({material:i,label:MATERIALS[i],value:v/1000})).filter(x=>x.value>1e-8).sort((x,y)=>y.value-x.value);
for(const {day,measured} of calculateStudy(w)){
 const t=totals(w),r=periodReport(w,'year',0);
 const summary={id,day,hash,elapsed:(Date.now()-started)/1000,measured,approx:!!w.forecastApproximation,
 target:s.targetCrude,plan:s.primary,crude:w.inputByMaterial[M.crude]/1000,deltaPlan:s.primary!=null?w.inputByMaterial[M.crude]/1000-s.primary*day/360:null,
 input:t.input/1000,sold:t.sold/1000,recovered:t.recovered/1000,offsite:t.offsite/1000,loss:(w.offsiteByMaterial[M.loss]+w.soldByMaterial[M.loss])/1000,
 stocks:(t.stored-t.initial)/1000,residualT:t.error,residualLedgerT:r?.balance?.residual,
 maxMaterialResidualT:Math.max(0,...(r?.materials??[]).map(x=>Math.abs(x.residual)))};
 const data={...summary,inputs:rows(w.inputByMaterial),outputs:rows(w.soldByMaterial),discharges:rows(w.offsiteByMaterial)};
 if(day===360){
   if(r.gate) auditDispatch(w,r);
   // Optional private snapshot for rechecking diagnostics without rerunning the year.
   if(capture){
     const {periodLedger,...world}=w;
     writeFileSync(capture+'/'+id+'.json',JSON.stringify({world,report:r,hash}),{mode:0o600});
   }
   data.gate=r.gate;
   data.money=r.money;
   data.fuel=fuelBalance(w,r);
   data.diesel=dieselReview(w,r);
   data.startupPurchases=w.startupPurchases??[];
   data.meters=operatingMeters(w,r);
   data.gasoline=gasolineMeters(w,r);
   data.classes=fuelClassBreakdown(r.sales);
   data.receipts=gasolineReceipts(w,r);
   const keys=['nButane','iButane','c4OlefinCut','c4Raffinate','alkylate','fccNaphtha','sweetFccNaphtha','hydrogen','mtbe'];
   const types=new Map(w.groups.map(g=>[g.id,g.type]));
   data.routes=physicalTransfers(w,r).filter(x=>keys.some(k=>M[k]===x.material))
     .map(x=>({from:types.get(x.fromGroupId),to:types.get(x.toGroupId),material:x.material,tonnes:x.tonnes,quality:x.quality}));
 }
 writeFileSync(out+'/'+id+'.json',JSON.stringify(data,null,2),{mode:0o600});
 if(day===360)console.log(JSON.stringify(summary));
}
