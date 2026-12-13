// Offline migration of a cold reconstruction. A low LP source setpoint
// represents the former operating point, not a design limit on the meter.
import {currentPortDuties} from '../process-routing.mjs';
import {receivedMaterial} from '../feed-services.mjs';

export function sizeFeedBranches(w){
  if(w.time||w.edges.some(e=>e.cells.some(cell=>cell.some(Boolean))))
    throw Error('Нужен проект до пуска с пустыми трубопроводами.');
  const design={...w,nodes:w.nodes.map(n=>n.process==='source'?{...n,setting:1}:n)};
  const {inlets,outlets}=currentPortDuties(design,null,{includeInventory:false});
  const index=(ports,role)=>new Map(ports.filter(p=>p.role===role).map(p=>[p.node.id+'|'+p.material,p.capacity]));
  const supply=index(outlets,'import'),demand=index(inlets,'process');
  const changes=[];
  for(const e of w.edges){
    if(e.groupId||e.schematic||e.priority!=='branch'||e.materials?.length!==1||e.compartmentLimits||e.headerInletPriority)continue;
    const [m]=e.materials;
    const rate=Math.min(supply.get(e.from+'|'+m),demand.get(e.to+'|'+receivedMaterial(e,m)));
    if(!(rate>e.throughput+1e-9))continue;
    changes.push({id:e.id,previousTph:e.throughput*3600,capacityTph:rate*3600});
    e.throughput=rate;
    e.cellCapacity=rate*e.transit/e.cells.length;
  }
  return changes;
}
