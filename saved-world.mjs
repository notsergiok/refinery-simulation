import {MATERIALS, upgradeCardGroup, validReceiptMapping, transportable} from './engine.mjs';

import {dieselPlan} from './diesel-season.mjs';
import {validEtherShare} from './scenario-recipes.mjs';
import {setProjectPrices} from './project-prices.mjs';
import {checkProductionTargets} from './production-controls.mjs';
import {upgradeProductParks} from './park-upgrade.mjs';
import {upgradeKeroseneDraws} from './kerosene-upgrade.mjs';

export const SAVE_VERSION = 9;
const originalMaterialCount = 26;
const v7MaterialCount = 118, v8MaterialCount = 128;
const nonnegative = value => Number.isFinite(value) && value >= 0;
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9._:-]+$/.test(id);
const validSitePoint = n => (n.siteX === undefined && n.siteY === undefined)
  || (Number.isFinite(n.siteX) && Number.isFinite(n.siteY));
const counters = ['time','remainder','distilledTonnes','cash','nextId','input','sold','recovered','initial','offsite','revenue','purchases','operating','construction'];

// Decode only a newly parsed record. The original browser storage is kept until
// the game saves a complete upgraded world through its normal save path.
export function readSavedWorld(record, scenario){
  if(!record || record.scenario !== scenario || ![4,5,6,7,8,SAVE_VERSION].includes(record.version))return null;
  const legacy = record.version === 4;
  // Historic fixtures may have been re-exported with current-size vectors.
  // Accept a single known width across the complete save before widening it.
  const width=record.world?.inputByMaterial?.length;
  const count=legacy?originalMaterialCount:
    record.version<8 && width===v7MaterialCount?v7MaterialCount:
    record.version<9 && width===v8MaterialCount?v8MaterialCount:MATERIALS.length;
  const stock = a => Array.isArray(a) && a.length === count && a.every(nonnegative);
  const w = record.world;
  if(!w || !Array.isArray(w.nodes) || !Array.isArray(w.groups) || !Array.isArray(w.edges))return null;
  if(w.dieselPlan!==undefined){try{w.dieselPlan=dieselPlan(w.dieselPlan);}catch{delete w.dieselPlan;}}
  const fx=w.capitalFx;
  if(fx&&(!Number.isFinite(fx.rate)||fx.rate<=0||!Number.isInteger(fx.days)||fx.days<1||fx.days>366||
    typeof fx.automatic!=='boolean'||!['bundled','cbr'].includes(fx.source)||
    typeof fx.asOf!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(fx.asOf)))delete w.capitalFx;
  if(w.prices!==undefined){try{setProjectPrices(w,w.prices);}catch{return null;}}
  if(!counters.every(k=>k==='cash' && w.engineeringMode===true ? Number.isFinite(w[k]) : nonnegative(w[k])))return null;
  const ledgers = [w.inputByMaterial,w.offsiteByMaterial,w.soldByMaterial];
  if(!ledgers.every(stock))return null;
  if(!w.groups.every(g=>validId(g.id) && Number.isFinite(g.x) && Number.isFinite(g.y) && g.width>0 && g.height>0))return null;
  const groups = new Set(w.groups.map(g=>g.id));
  const port = a => Array.isArray(a) && a.every(i=>Number.isInteger(i) && i>=0 && i<count);
  for(const n of w.nodes){
    if(!validId(n.id) || (n.groupId && !groups.has(n.groupId)) || !Number.isFinite(n.x) || !Number.isFinite(n.y) || !validSitePoint(n)
       || !port(n.inputs) || !port(n.outputs) || !nonnegative(n.rate) || !nonnegative(n.setting) || n.setting>1)return null;
    if(!stock(n.stock) || (n.finished!=null && !stock(n.finished)) || (n.boundaryByMaterial!=null && !stock(n.boundaryByMaterial)))return null;
    if(n.etherShare!==undefined&&(n.type!=='etherDosing'||n.key!=='mixer'||!validEtherShare(n.etherShare)))return null;
    ledgers.push(n.stock);
    if(n.finished)ledgers.push(n.finished);
    if(n.boundaryByMaterial)ledgers.push(n.boundaryByMaterial);
  }
  const nodes = new Map(w.nodes.map(n=>[n.id,n]));
  for(const e of w.edges){
    if(!validId(e.id) || !nodes.has(e.from) || !nodes.has(e.to) || !Array.isArray(e.cells) || !e.cells.every(stock) ||
        !validReceiptMapping(e,nodes.get(e.from),nodes.get(e.to)))return null;
    if(e.productionTargets!==undefined){try{checkProductionTargets(e,e.productionTargets);}catch{return null;}}
    ledgers.push(...e.cells);
  }
  const ids = [...w.groups,...w.nodes,...w.edges].map(o=>o.id);
  if(new Set(ids).size!==ids.length)return null;

  if(count<MATERIALS.length){
    // Existing material IDs are stable. New feedstocks begin at zero in every
    // ledger, including the finished fraction and the inventories in transit.
    for(const a of ledgers)while(a.length<MATERIALS.length)a.push(0);
    for(const node of w.nodes){
      if(node.groupId || !['tank','market'].includes(node.type))continue;
      for(const field of ['inputs','outputs']){
        const mask=node[field];
        if(mask.length===count && mask.every((id,i)=>i===id)){
          for(let id=count;id<MATERIALS.length;id++)mask.push(id);
        }
      }
    }
  }
  if(legacy){
    for(const g of [...w.groups])if(g.type==='design' && g.cardId)upgradeCardGroup(w,g);
  }
  if(record.version<6)upgradeProductParks(w);
  // Infer old line contents before adding a new grade to either port.
  const endpoints=new Map(w.nodes.map(n=>[n.id,n]));
  for(const e of w.edges)if(!e.schematic && e.materials==null)
    e.materials=transportable(endpoints.get(e.from),endpoints.get(e.to),e.kind);
  if(record.version<7)upgradeKeroseneDraws(w);
  record.version=SAVE_VERSION;
  return record;
}
