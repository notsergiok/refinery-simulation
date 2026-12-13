// On the same basis as the stationary plan, use the first reaction extent
// of each installation (both parallel coke drums). Adding all reaction feeds
// would count feedstock repeatedly through each stage of an integrated unit.
import {physicalNetwork} from '../production-network-assay.mjs';
import {M} from '../scenario-data.mjs';

// Battery-limit allocations appear in the ledger but have no physical
// pipe or equipment port to trace in the reconstructed installation graph.
export function physicalTransfers(world,report){
  const lines=new Set(world.edges.map(e=>e.id));
  return report.streams.filter(s=>s.direction==='incoming'&&s.fromGroupId!==s.toGroupId&&s.tonnes>0&&lines.has(s.edgeId));
}

export function operatingMeters(world,report,hours=8640){
  const net=physicalNetwork(world);
  const groups=new Map();
  for(const {owner:n,group,nodes} of net.operations){
    if(!group)continue;
    const id=group.id;
    if(groups.has(id)&&n.drumSlot==null)continue;
    if(!groups.has(id)){
      const charge=nodes.flatMap(p=>p.recipe.inputs);
      const main=charge.find(([,share])=>Math.abs(share-1)<1e-8)??charge[0];
      groups.set(id,{id,type:group.type,primary:main?.[0]??null,
        tonnes:0,capacityT:(group.sizing?.capacityTph??n.nominalRate*3600)*hours});
    }
    groups.get(id).tonnes+=n.reactionExtent??0;
  }
  const transfers=physicalTransfers(world,report).map(s=>({id:s.edgeId,m:s.material,t:s.tonnes}));
  const receipt=(rows,m)=>rows.filter(x=>x.material===m).reduce((a,b)=>a+b.tonnes,0);
  const stockChange=report.balance.closing-report.balance.opening;
  const {received,sold,offsite}=report.balance;
  const crude=receipt(report.streams.filter(x=>x.direction==='received'),M.crude);
  const sales=report.sales.reduce((a,b)=>a+b.tonnes,0);
  const mismatchT=Math.max(Math.abs(crude-world.inputByMaterial[M.crude]),Math.abs(received-world.input),
    Math.abs(sold-world.sold),Math.abs(sold-sales),Math.abs(offsite-world.offsite),Math.abs(received-sold-offsite-stockChange));
  if(!Number.isFinite(mismatchT)||mismatchT>.01)throw Error('Расхождение годового журнала с физическими счётчиками, т — '+mismatchT);
  return {groups:[...groups.values()],transfers,mismatchT};
}
