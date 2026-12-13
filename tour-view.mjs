import {tourCamera} from './tour-camera.mjs';
import {tourScene} from './tour-scene.mjs';

export function openTour(dialog,world,routes,{openDialog,title,initial,utilities,onClose}){
  const find=id=>dialog.querySelector('#tour-'+id);
  const canvas=find('canvas'),menu=find('destination'),note=find('note'),panel=find('detail');
  const view=tourScene(canvas,world,routes,utilities);
  const {options,byId,plots,site}=view;
  const zoom=find('zoom-value'),prev=find('prev'),next=find('next');
  const close=find('close'),labels=find('labels'),utility=find('utility');
  let camera,focusId=null;
  find('title').textContent=title;
  menu.replaceChildren(new Option('Весь завод',''),...plots.map(g=>new Option(g.label+' · '+g.id,g.id)));
  menu.disabled=prev.disabled=next.disabled=!plots.length;
  note.hidden=!!world.nodes.length;
  panel.hidden=true;
  function sync(){
    const group=options.group;
    menu.value=group?.id??'';
    find('ordinal').textContent=group?(plots.indexOf(group)+1)+' / '+plots.length:'Обзор';
    labels.setAttribute('aria-pressed',String(options.labels));
    utility.setAttribute('aria-pressed',String(options.utilities));
    const f=options.focus;
    panel.hidden=!f;
    if(f){
      find('name').textContent=f.title;
      find('source').textContent=f.detail;
      const lane=find('lane');
      lane.hidden=!f.ids;
      if(f.ids)lane.textContent='Эстакада · труба '+(f.ids.indexOf(f.id)+1)+' из '+f.ids.length+'  →';
    }
    camera?.request();
  }
  function go(group){
    options.group=group;
    options.focus=null;
    sync();camera.jump(group?.frame??site);
  }
  function step(dir){
    const i=plots.indexOf(options.group);
    go(plots[((i<0&&dir===-1?0:i)+dir+plots.length)%plots.length]);
  }
  const click=(point,scale)=>{
    options.focus=view.inspect(point,scale);
    if(options.focus?.group)options.group=options.focus.group;
    sync();
  };
  const actions={
    next:()=>step(1),prev:()=>step(-1),fit:()=>go(null),
    'zoom-in':()=>camera.zoom(1.25),'zoom-out':()=>camera.zoom(.8),
    utility:()=>{options.utilities=!options.utilities;options.focus=null;sync();},
    labels:()=>{options.labels=!options.labels;sync();},
    dismiss:()=>{options.focus=null;sync();},
    lane:()=>{
      const {id,ids}=options.focus;
      options.focus=view.pipeInfo(ids[(ids.indexOf(id)+1)%ids.length],ids);
      options.group=options.focus.group;
      sync();
    },
    locate:()=>{focusId=options.focus?.id;close.click();}
  };
  for(const key in actions)find(key).onclick=actions[key];
  menu.onchange=()=>go(byId.get(menu.value));
  options.group=byId.get(initial)??plots.find(g=>g.type==='avt')??plots[0]??null;
  sync();
  dialog.addEventListener('close',()=>{
    camera?.dispose();view.dispose();
    for(const key in actions)find(key).onclick=null;
    menu.onchange=null;menu.replaceChildren();
    onClose(focusId);
  },{once:true});
  openDialog(dialog);
  camera=tourCamera(canvas,site,options.group?.frame??site,(cam,moving)=>{
    zoom.textContent=Math.round(cam.scale*100)+'%';
    view.render(cam,moving);
  },click);
  canvas.focus({preventScroll:true});
}
