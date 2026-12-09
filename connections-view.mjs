import { GROUP_TYPES, MATERIALS, MATERIAL_PHASES, connectionOptions, connect } from './engine.mjs';

const lineLabels = {gas:'Газопровод', liquid:'Жидкостная линия', heavy:'Линия тяжёлого продукта', solid:'Транспорт твёрдого продукта'};
const format = new Intl.NumberFormat('ru-RU');
const byId = id => document.getElementById(id);
function portNodes(world,group,direction) {
  const keys=GROUP_TYPES[group.type]?.ports?.[direction];
  return world.nodes.filter(node=>node.groupId===group.id && node[direction].length && (!keys || keys.includes(node.key)));
}

function possibleRoutes(world,group,incoming,direct) {
  const local=incoming?'inputs':'outputs', remote=incoming?'outputs':'inputs';
  const ends=direct ? [direct.from] : portNodes(world,group,local);
  const others=direct ? [direct.to] : world.groups.filter(g=>g.id!==group.id&&!g.qualitative).flatMap(g=>portNodes(world,g,remote));
  const options=[];
  for(const a of ends){
    for(const b of others){
      const from=incoming?b:a, to=incoming?a:b;
      const shared=from.outputs.filter(i=>to.inputs.includes(i));
      for(const i of shared){
        const kind=direct?.kind && direct.kind!=='all' ? direct.kind : MATERIAL_PHASES[i];
        const used=world.edges.some(edge=>edge.from===from.id && edge.to===to.id && edge.materials?.includes(i));
        if(!used && connectionOptions(world,from.id,to.id,kind).includes(i))options.push({a,b,from,to,i,kind});
      }
    }
  }
  return options;
}

function populate(select,pairs) {
  const previous=select.value;
  select.replaceChildren(...Array.from(new Map(pairs), ([value,label])=>new Option(label,value)));
  if(Array.from(select.options).some(option=>option.value===previous))select.value=previous;
}

// Keep the editor open for successive feeds. Options are rebuilt only when the
// direction or topology changes; normal simulation ticks don't touch its fields.
export function renderConnections(panel,world,group,editor,onClose,onConnected,onError) {
  const direct=editor.direct;
  let incoming=!direct && editor.direction==='in';
  let options=possibleRoutes(world,group,incoming,direct);
  if(!direct && editor.firstOpen && incoming && !options.length){
    const outbound=possibleRoutes(world,group,false,null);
    if(outbound.length){incoming=false;editor.direction='out';options=outbound;}
  }
  editor.firstOpen=false;
  panel.innerHTML='<button class="crumb" id="close-connections">← К установке</button><h3 id="connection-title"></h3>'+
    (direct?'':'<div class="build-subtabs"><button id="incoming-routes">Входы</button><button id="outgoing-routes">Выходы</button></div>')+
    '<div class="wizard-form"><label>Аппарат установки<select id="local-port"></select></label><label>Среда<select id="pipe-material"></select></label><label id="remote-group-label"><span></span><select id="remote-group"></select></label><label>Аппарат подключения<select id="remote-port"></select></label></div>'+
    '<p class="quiet" id="path-description"></p><div class="wizard-actions"><button class="action" id="connect-route">Соединить</button><button id="finish-connections">Готово</button></div><div id="connected-paths"></div>';
  byId('connection-title').textContent=group.label+' · '+group.id;
  byId('close-connections').onclick=onClose;byId('finish-connections').onclick=onClose;
  if(!direct){
    for(const [id,direction] of [['incoming-routes','in'],['outgoing-routes','out']]){
      const button=byId(id);
      button.classList.toggle('active',editor.direction===direction);
      button.onclick=()=>{editor.direction=direction;renderConnections(panel,world,group,editor,onClose,onConnected,onError);};
    }
  }
  const action=byId('connect-route'),local=byId('local-port'),material=byId('pipe-material'),neighbour=byId('remote-group'),port=byId('remote-port');
  const description=byId('path-description');
  byId('remote-group-label').querySelector('span').textContent=incoming?'Установка-источник':'Установка-получатель';
  const label=node=>node.label+' · '+node.id;
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  if(!direct){
    const byNode=new Map(world.nodes.map(n=>[n.id,n]));
    const lines=world.edges.filter(edge=>!edge.groupId && byNode.get(incoming?edge.to:edge.from)?.groupId===group.id);
    if(lines.length){
      const details=document.createElement('details'), summary=document.createElement('summary');
      details.className='recipe';summary.textContent='Подключённые линии · '+lines.length;details.append(summary);
      for(const line of lines){
        const row=document.createElement('p'), a=byNode.get(line.from), b=byNode.get(line.to);
        const media=(line.materials || []).map(i=>MATERIALS[i]).join(', ');
        row.className='quiet';row.textContent=media+' · '+a.label+' ('+a.id+') → '+b.label+' ('+b.id+')';details.append(row);
      }
      byId('connected-paths').append(details);
    }
  }
  const showEmpty=()=>{
    action.disabled=true;panel.querySelector('.wizard-form').hidden=true;
    description.textContent=direct?'У этой пары аппаратов нет свободной совместимой среды для выбранной линии.':incoming?'Свободных совместимых источников для входов нет. Проверьте уже подключённые линии или выберите «Выходы».':'Свободных совместимых получателей для выходов нет. Выберите другую установку или разместите получателя.';
  };
  if(!options.length){showEmpty();return;}
  let route;
  function showPath() {
    route=options.find(r=>r.a.id===local.value && r.i===Number(material.value) && r.b.id===port.value);
    if(!route){showEmpty();return;}
    const endpoint=node=>(groups.get(node.groupId)?.label || '')+' / '+node.label+' ('+node.id+')';
    const cost=Math.round(10000+Math.hypot(route.from.x-route.to.x,route.from.y-route.to.y)*90);
    description.textContent=endpoint(route.from)+' → '+endpoint(route.to)+'. '+(lineLabels[route.kind] || 'Линия')+' · '+format.format(cost)+' ₽';
    action.title='Проложить линию для среды «'+MATERIALS[route.i]+'»';
  }
  function changeGroup() {
    const matches=options.filter(r=>r.a.id===local.value && r.i===Number(material.value) && r.b.groupId===neighbour.value);
    populate(port,matches.map(r=>[r.b.id,label(r.b)]));showPath();
  }
  function changeMedium() {
    const matches=options.filter(r=>r.a.id===local.value && r.i===Number(material.value));
    populate(neighbour,matches.map(r=>[r.b.groupId,label(groups.get(r.b.groupId))]));changeGroup();
  }
  function changeLocal() {
    populate(material,options.filter(r=>r.a.id===local.value).map(r=>[String(r.i),MATERIALS[r.i]]));changeMedium();
  }
  populate(local,options.map(r=>[r.a.id,label(r.a)]));changeLocal();
  local.onchange=changeLocal;material.onchange=changeMedium;neighbour.onchange=changeGroup;port.onchange=showPath;
  action.onclick=()=>{
    try {
      const edge=connect(world,route.from.id,route.to.id,route.kind,[route.i]);
      edge.label=MATERIALS[route.i];onConnected(edge);
      if(direct)onClose();
      else renderConnections(panel,world,group,editor,onClose,onConnected,onError);
    } catch (error) {onError(error.message);}
  };
}
