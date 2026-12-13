// Apply to cold copies only. Unknown gas receipts are not measured zeros.
// A recorded zero or direct LPG firing supports testing on-site furnace fuels.
// Neither is proof that the refinery operates an additional CHP plant.
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

export function dispatchPolicy(evidence){
  return {mode:evidence?.gas===0||evidence?.fuelLpg>0?'own':'gas',pools:true};
}
if(import.meta.main){
  const [source,destination,...sites]=process.argv.slice(2);
  if(!source||!destination||source===destination)throw Error('Нужны исходный и отдельный целевой каталоги');
  const json=(...parts)=>JSON.parse(readFileSync(join(source,...parts)));
  const evidence=json('evidence.json');
  mkdirSync(join(destination,'final'),{recursive:true,mode:0o700});
  for(const site of sites.length?sites:Object.keys(evidence)){
    if(!/^[-a-zA-Z0-9]+$/.test(site)||!evidence[site])throw Error('Неизвестная площадка');
    const file=site+'.json',data=json('final',file),w=data.record.world;
    if(w.time)throw Error('Нужна исходная схема без наработки');
    w.sitePolicy=dispatchPolicy(evidence[site]);
    w.calibrationVersion=6;
    writeFileSync(join(destination,'final',file),JSON.stringify(data),{mode:0o600});
  }
}
