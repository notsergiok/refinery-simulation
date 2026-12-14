import {displayNumber} from './display-number.mjs';
import {constructionRate,formatConstruction} from './construction.mjs';
import {formatDaily} from './capacity-units.mjs';
import {availableFunds} from './game-money.mjs';
import {feedServiceReason,intakeMaterial,receivedMaterial} from './feed-services.mjs';
import {availableRouteGroups,planProcessRoutes,applyProcessRoutes,applyAdvisedRoute,planBackupFeeds,connectBackupFeed,DISPATCH_RESERVE_SHARE} from './process-routing.mjs';
import { GROUP_TYPES, MATERIALS, MATERIAL_PHASES, connectionOptions, connect, redirectMaterial, removeEdge, lineCost, portMaterials } from './engine.mjs';

const lineLabels = {gas:'Газопровод', liquid:'Жидкостная линия', heavy:'Линия тяжёлого продукта', solid:'Транспорт твёрдого продукта'};
const format = displayNumber();
const byId = id => document.getElementById(id);
export function autoRouteMessage(result,world) {
  if(result.status==='offline')return 'Для автоподключения включите расчётную установку.';
  const missing=result.missingInputs?.length ? ' Без подачи: '+result.missingInputs.map(i=>MATERIALS[i]).join(', ')+'.' : '';
  if(result.status==='none')return 'Новых линий нет. Проверьте подачу сырья и реагентов источнику, наличие совместимого получателя и действующие соединения.'+missing;
  if(result.status==='budget')return 'Для подключения всех линий требуется '+formatConstruction(result.cost,constructionRate(world))+'.';
  const changes=result.diversions?.length ? ' Часть прежней отгрузки пойдёт в переработку. Для отгрузки зарезервировано '+Math.round(DISPATCH_RESERVE_SHARE*100)+' % расчётной поставки.' : '';
  return (result.added?'Подключено линий':'Новых линий')+' — '+result.routes.length+' · '+formatConstruction(result.cost,constructionRate(world))+'.'+changes+missing;
}

function portNodes(world,group,direction) {
  const keys=GROUP_TYPES[group.type]?.ports?.[direction];
  return world.nodes.filter(node=>node.groupId===group.id && node[direction].length && (!keys || keys.includes(node.key)));
}

export function possibleRoutes(world,group,incoming,direct) {
  if(direct)incoming=false;
  const local=incoming?'inputs':'outputs', remote=incoming?'outputs':'inputs';
  const ends=direct ? [direct.from] : portNodes(world,group,local);
  const others=direct ? [direct.to] : world.groups.filter(g=>g.id!==group.id&&!g.qualitative).flatMap(g=>portNodes(world,g,remote));
  const options=[];
  const available=availableRouteGroups(world);
  const active=new Set(world.nodes.filter(n=>n.process!=='design' && n.setting>0 && n.online!==false && (!n.groupId||available.has(n.groupId))).map(n=>n.id));
  for(const a of ends){
    for(const b of others){
      const from=incoming?b:a, to=incoming?a:b;
      if(!active.has(from.id) || !active.has(to.id))continue;
      const inputPorts=from.groupId===to.groupId?to.inputs:portMaterials(to,'inputs');
      const offered=from.groupId===to.groupId?from.outputs:portMaterials(from,'outputs');
      for(const i of offered){
        const inputMaterial=intakeMaterial(to,i,inputPorts);
        if(inputMaterial==null)continue;
        if(direct?.material!=null && direct.material!==i)continue;
        const kind=direct?.kind && direct.kind!=='all' ? direct.kind : MATERIAL_PHASES[i];
        const used=world.edges.some(edge=>edge.from===from.id && edge.to===to.id && edge.materials?.includes(i));
        if(!used && connectionOptions(world,from.id,to.id,kind).includes(i))options.push({a,b,from,to,i,inputMaterial,kind});
      }
    }
  }
  // Keep legitimate parallel and reserve lines selectable, but list open
  // ports before branches and exact grades before substitutions.
  const used=new Set();
  for(const e of world.edges)if(!e.groupId)for(const m of e.materials??[]){
    used.add('out:'+e.from+':'+m);used.add('in:'+e.to+':'+receivedMaterial(e,m));
  }
  const rank=r=>4*used.has('in:'+r.to.id+':'+r.inputMaterial)+
    2*used.has('out:'+r.from.id+':'+r.i)+Number(r.inputMaterial!==r.i);
  return options.sort((a,b)=>rank(a)-rank(b));
}

// Bulk wiring is available for distinct, unambiguous streams between the same
// two blocks. Any new branch or choice of interchangeable ports stays manual.
export function unambiguousRoutes(world, options, remoteId) {
  const byMaterial = new Map();
  for(const route of options.filter(r=>r.b.groupId===remoteId)){
    const routes=byMaterial.get(route.i) || [];
    routes.push(route);byMaterial.set(route.i,routes);
  }
  return [...byMaterial.values()].filter(routes=>routes.length===1).map(([route])=>route)
    .filter(route=>!options.some(r=>r!==route && r.b.groupId===remoteId && r.to===route.to && r.inputMaterial===route.inputMaterial))
    .filter(route=>!world.edges.some(e=>!e.groupId &&
      ((e.from===route.from.id && e.materials.includes(route.i)) ||
       (e.to===route.to.id && e.materials.some(m=>receivedMaterial(e,m)===route.inputMaterial)))));
}

function populate(select,pairs) {
  const previous=select.value;
  select.replaceChildren(...Array.from(new Map(pairs), ([value,label])=>new Option(label,value)));
  if(Array.from(select.options).some(option=>option.value===previous))select.value=previous;
}

// Keep the editor open for successive feeds. Options are rebuilt only when the
// direction or topology changes; normal simulation ticks don't touch its fields.
export function renderConnections(panel,world,group,editor,onClose,onConnected,onError,beforeChange=()=>{},mountAdvisor=()=>{}) {
  const redraw=()=>renderConnections(panel,world,group,editor,onClose,onConnected,onError,beforeChange,mountAdvisor);
  const direct=editor.direct;
  let incoming=!direct && editor.direction==='in';
  let options=possibleRoutes(world,group,incoming,direct);
  if(!direct && editor.firstOpen && incoming && !options.length){
    const outbound=possibleRoutes(world,group,false,null);
    if(outbound.length){incoming=false;editor.direction='out';options=outbound;}
  }
  editor.firstOpen=false;
  const previousLine=world.edges.find(e=>e.id===editor.replaceEdgeId);
  if(previousLine && !incoming)
    options=options.filter(r=>r.from.id===previousLine.from && previousLine.materials.includes(r.i) && r.to.id!==previousLine.to);
  panel.innerHTML='<button class="crumb" id="close-connections">← К установке</button><h3 id="connection-title"></h3>'+
    (direct || previousLine?'':'<div class="wizard-actions"><button class="action" id="auto-connect-process">Автоподключение</button></div><p id="auto-connect-description" class="quiet"></p>')+
    (direct?'':'<div class="build-subtabs"><button id="incoming-routes">Входы</button><button id="outgoing-routes">Выходы</button></div>')+
    '<div class="wizard-form"><label>Аппарат установки<select id="local-port"></select></label><label>Среда<select id="pipe-material"></select></label><label id="remote-group-label"><span></span><select id="remote-group"></select></label><label>Аппарат подключения<select id="remote-port"></select></label></div>'+
    '<div id="backup-supply"></div><label id="receipt-choice" hidden>Режим подачи<select id="receipt-priority"><option value="normal">Совместная подача</option><option value="surplus">Резерв при недостатке основной подачи</option></select></label><div id="port-status"></div><p class="quiet" id="path-description"></p><div class="wizard-actions"><button class="action" id="connect-route">Соединить</button><button id="finish-connections">Готово</button></div><div id="connection-batch"></div><div id="connected-paths"></div>';
  mountAdvisor(panel,group);
  byId('connection-title').textContent=group.label+' · '+group.id;
  byId('close-connections').onclick=onClose;byId('finish-connections').onclick=onClose;
  if(!direct && !previousLine){
    const button=byId('auto-connect-process'),status=byId('auto-connect-description');
    const proposed=planProcessRoutes(world,group);
    button.disabled=proposed.status!=='ready';
    status.textContent=autoRouteMessage(proposed,world);
    button.onclick=()=>{
      try{
        const fresh=planProcessRoutes(world,group);
        if(fresh.status!=='ready'){onError(autoRouteMessage(fresh,world));redraw();return;}
        beforeChange();
        const result=applyProcessRoutes(world,group);
        onConnected({label:autoRouteMessage(result,world)},'Автоподключение');
        redraw();
      }catch(error){onError(error.message);}
    };
  }
  if(incoming && !previousLine){
    const choices=planBackupFeeds(world,group);
    if(choices.length){
      const section=document.createElement('details'),head=document.createElement('summary');
      head.textContent='Подключить резервного поставщика';section.className='recipe';section.append(head);
      const select=document.createElement('select');select.setAttribute('aria-label','Поставщик резервной подачи и получатель');
      for(const [i,r] of choices.entries()){
        const producer=world.groups.find(g=>g.id===r.from.groupId);
        select.add(new Option(MATERIALS[r.material]+' · '+producer.label+' ('+producer.id+') → '+r.to.label+' · до '+formatDaily(r.rate*3600),String(i)));
      }
      const button=document.createElement('button');
      const refresh=()=>{const r=choices[Number(select.value)];button.textContent='Проложить резервную линию · '+formatConstruction(r.cost,constructionRate(world));button.disabled=availableFunds(world)<r.cost;};
      select.onchange=refresh;refresh();
      button.onclick=()=>{
        const r=choices[Number(select.value)];
        try{beforeChange();const edge=connectBackupFeed(world,group.id,r.from.id,r.to.id,r.material);edge.label=MATERIALS[r.material];onConnected(edge,'Подключён резерв');redraw();}
        catch(error){onError(error.message);}
      };
      section.append(select,button);byId('backup-supply').append(section);
    }
  }
  if(!direct){
    for(const [id,direction] of [['incoming-routes','in'],['outgoing-routes','out']]){
      const button=byId(id);
      button.classList.toggle('active',editor.direction===direction);
      button.onclick=()=>{editor.direction=direction;editor.replaceEdgeId=null;redraw();};
    }
  }
  const action=byId('connect-route'),local=byId('local-port'),material=byId('pipe-material'),neighbour=byId('remote-group'),port=byId('remote-port');
  const description=byId('path-description');
  if(direct?.receiptPriority==='surplus')byId('receipt-priority').value='surplus';
  byId('remote-group-label').querySelector('span').textContent=incoming?'Установка-источник':'Установка-получатель';
  const label=node=>node.label+' · '+node.id;
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  if(!direct){
    const byNode=new Map(world.nodes.map(n=>[n.id,n]));
    const lines=world.edges.filter(edge=>!edge.groupId && byNode.get(incoming?edge.to:edge.from)?.groupId===group.id);
    if(previousLine){
      const cancel=document.createElement('button');
      cancel.textContent='Отменить перенаправление';
      cancel.onclick=()=>{editor.replaceEdgeId=null;redraw();};
      byId('port-status').append(cancel);
    }
    const direction=incoming?'inputs':'outputs';
    const ports=portNodes(world,group,direction);
    const open=ports.flatMap(n=>portMaterials(n,direction)
      .filter(i=>!lines.some(e=>e[incoming?'to':'from']===n.id && e.materials.some(m=>(incoming?receivedMaterial(e,m):m)===i)))
      .map(i=>n.label+' · '+MATERIALS[i]));
    if(open.length){
      const details=document.createElement('details'), summary=document.createElement('summary');
      summary.textContent=(incoming?'Неподключённые входы':'Неподключённые выходы')+' · '+open.length;
      details.className='recipe'; details.append(summary);
      for(const entry of open){
        const row=document.createElement('p');row.className='quiet';row.textContent=entry;details.append(row);
      }
      byId('port-status').append(details);
    }
    if(lines.length){
      const details=document.createElement('details'), summary=document.createElement('summary');
      details.className='recipe';summary.textContent='Подключённые линии · '+lines.length;details.append(summary);
      details.open=Boolean(editor.showConnected || previousLine);
      details.ontoggle=()=>{editor.showConnected=details.open;};
      for(const line of lines){
        const row=document.createElement('p'), a=byNode.get(line.from), b=byNode.get(line.to);
        const media=line.materials.map(i=>{const input=receivedMaterial(line,i);return input===i?MATERIALS[i]:MATERIALS[i]+' → '+MATERIALS[input];}).join(', ');
        row.className='quiet';row.textContent=line.id+' · '+media+' · '+groups.get(a.groupId).label+' ('+a.groupId+') / '+a.label+' ('+a.id+') → '+
          groups.get(b.groupId).label+' ('+b.groupId+') / '+b.label+' ('+b.id+')'+(line.headerInletPriority==='surplus'?' · Резервная подача':'')+
          (line.priority==='surplus'?' · Отвод второй очереди':line.priority==='metered'?' · Дозируемый отбор':'');
        details.append(row);
        const controls=document.createElement('div');controls.className='wizard-actions';
        if(!incoming && !previousLine){
          const replace=document.createElement('button');replace.textContent='Перенаправить';replace.dataset.reroute=line.id;
          replace.onclick=()=>{editor.replaceEdgeId=line.id;editor.showConnected=false;redraw();};
          controls.append(replace);
        }
        const disconnect=document.createElement('button');disconnect.textContent='Отключить';disconnect.dataset.disconnect=line.id;
        disconnect.onclick=()=>{
          const inventory=line.cells.reduce((m,cell)=>m+cell.reduce((t,v)=>t+v,0),0);
          if(!window.confirm('Снять линию '+line.id+'? Запас '+format.format(inventory)+' т будет выведен при демонтаже.'))return;
          try {
            beforeChange();const removed=removeEdge(world,line.id);
            removed.label=media;editor.replaceEdgeId=null;onConnected(removed,'Отключено');redraw();
          } catch(error) {onError(error.message);}
        };
        controls.append(disconnect);details.append(controls);
      }
      byId('connected-paths').append(details);
    }
  }
  const showEmpty=()=>{
    action.disabled=true;panel.querySelector('.wizard-form').hidden=true;
    description.textContent=previousLine?'Для этой среды пока нет другого совместимого получателя. Постройте приёмную установку или вернитесь к текущему подключению.':direct?'У этой пары аппаратов нет свободной совместимой среды для выбранной линии.':incoming?'Свободных совместимых источников для входов нет. Проверьте уже подключённые линии или выберите «Выходы».':'Свободных совместимых получателей для выходов нет. Выберите другую установку или разместите получателя.';
  };
  if(!options.length){showEmpty();return;}
  let route;
  function showBatch() {
    const box=byId('connection-batch');
    box.replaceChildren();
    if(direct||previousLine)return;
    const batch=unambiguousRoutes(world,options,neighbour.value);
    if(batch.length<2)return;
    const details=document.createElement('details'), summary=document.createElement('summary');
    const total=batch.reduce((sum,r)=>sum+lineCost(r.from,r.to,world),0);
    details.className='recipe';
    summary.textContent='Однозначные линии с этим блоком · '+batch.length;
    details.append(summary);
    for(const r of batch){
      const row=document.createElement('p');row.className='quiet';
      row.textContent=MATERIALS[r.i]+' · '+r.from.label+' → '+r.to.label+(r.i===r.inputMaterial?'':' · приём как «'+MATERIALS[r.inputMaterial]+'»');details.append(row);
    }
    const button=document.createElement('button');button.id='connect-batch';
    button.textContent='Соединить '+batch.length+' потоков за '+formatConstruction(total,constructionRate(world));
    button.onclick=()=>{
      try{
        beforeChange();
        if(availableFunds(world)<total)throw new Error('Для всех выбранных линий требуется '+formatConstruction(total,constructionRate(world))+'.');
        const added=batch.map(r=>{
          const e=connect(world,r.from.id,r.to.id,r.kind,[r.i]);e.label=MATERIALS[r.i];return e;
        });
        onConnected({label:added.map(e=>e.label).join(', ')},'Подключены линии');
        redraw();
      }catch(error){onError(error.message);}
    };
    details.append(button);box.append(details);
  }
  function showPath() {
    route=options.find(r=>r.a.id===local.value && r.i===Number(material.value) && r.b.id===port.value);
    if(!route){showEmpty();return;}
    const endpoint=node=>(groups.get(node.groupId)?.label || '')+' / '+node.label+' ('+node.id+')';
    const cost=lineCost(route.from,route.to,world);
    description.textContent=(previousLine?'Замена линии '+previousLine.id+'. ':'')+endpoint(route.from)+' → '+endpoint(route.to)+'. '+(lineLabels[route.kind] || 'Линия')+' · '+formatConstruction(cost,constructionRate(world));
    if(previousLine) action.textContent='Перенаправить поток';
    else if(direct?.planned && direct.planned!=='backup')
      description.textContent+=' Подача и приоритет рассчитываются по доступному сырью и потребности получателя.';
    else if(!direct?.planned && world.edges.some(edge=>!edge.groupId && edge.from===route.from.id && edge.materials.includes(route.i)))
      description.textContent+=' У источника уже есть получатель. Новая линия разделит поток между выходами.';
    if(route.inputMaterial!==route.i)description.textContent+=' Приём как «'+MATERIALS[route.inputMaterial]+'». '+feedServiceReason(route.to,route.i,route.inputMaterial);
    const feeders=world.edges.filter(e=>!e.groupId && e.to===route.to.id && e.materials?.some(m=>receivedMaterial(e,m)===route.inputMaterial));
    const metered=feeders.every(e=>e.materials.length===1);
    byId('receipt-choice').hidden=Boolean(previousLine || direct?.planned) || !feeders.length || !metered;
    if(direct?.planned==='backup')description.textContent+=' Резервная ветвь сработает при недостатке основной подачи.';
    if(feeders.length && !previousLine)description.textContent+=metered?
      ' К этому входу уже подведена независимая линия. Совместные подачи делят приём, резерв покрывает его свободную часть.':
      ' На этот вход также подаётся многокомпонентный поток. Новая линия добавит выбранный сорт.';
    action.title='Проложить линию для среды «'+MATERIALS[route.i]+'»';
    showBatch();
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
    populate(material,options.filter(r=>r.a.id===local.value).map(r=>[String(r.i),MATERIALS[r.i]+(incoming && r.inputMaterial!==r.i?' → '+MATERIALS[r.inputMaterial]:'')]));changeMedium();
  }
  populate(local,options.map(r=>[r.a.id,label(r.a)]));changeLocal();
  local.onchange=changeLocal;material.onchange=changeMedium;neighbour.onchange=changeGroup;port.onchange=showPath;
  action.onclick=()=>{
    try {
      if(previousLine){
        const stored=previousLine.cells.reduce((m,cell)=>m+cell[route.i],0);
        if(stored>0 && !window.confirm('Перенаправить поток «'+MATERIALS[route.i]+'»? Остаток в старой линии ('+format.format(stored)+' т) будет выведен при демонтаже.'))return;
      }
      beforeChange();
      const edge=previousLine?redirectMaterial(world,previousLine.id,route.i,route.to.id,route.kind):
        direct?.planned?applyAdvisedRoute(world,group.id,route,direct.planned):
        connect(world,route.from.id,route.to.id,route.kind,[route.i],byId('receipt-choice').hidden?{}:{receiptPriority:byId('receipt-priority').value});
      edge.label=MATERIALS[route.i];editor.replaceEdgeId=null;
      onConnected(edge,previousLine?'Перенаправлено':'Подключено');
      if(direct)onClose();
      else redraw();
    } catch (error) {onError(error.message);}
  };
}
