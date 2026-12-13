import {constructionRate,formatConstruction} from './construction.mjs';
import {gameAdvice} from './game-advisor.mjs';
import {connectionOptions} from './engine.mjs';

function element(tag,text){
  const node=document.createElement(tag);
  if(text!=null)node.textContent=text;
  return node;
}
const verbs={hookup:'Проверить обвязку',repair:'Обеспечить отвод',build:'Выбрать для строительства',connect:'Проверить соединение',inspect:'Открыть установку',mode:'Применить режим'};
const callbacks={hookup:'onHookup',repair:'onRepair',build:'onBuild',connect:'onConnect',inspect:'onInspect',mode:'onMode'};
const css=`
.game-advisor{margin:9px 0;padding:9px 11px;border:1px solid var(--line);border-radius:6px;color:var(--text);min-width:0}
.game-advisor summary{cursor:pointer;color:var(--accent,var(--body));font-size:13px;font-weight:600}
.game-advisor p{margin:6px 0;line-height:1.45;font-size:12px;overflow-wrap:anywhere}
.game-advisor .advisor-tools{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-top:8px}
.game-advisor .advisor-row{border-top:1px solid var(--line-soft);padding:9px 0 2px;margin-top:6px}
.game-advisor .advisor-row small,.game-advisor .advisor-note{color:var(--muted);font-size:11px}
.game-advisor .advisor-row h4{margin:3px 0;font-size:13px;color:var(--text)}
.game-advisor button{font:inherit;font-size:11px;border:1px solid var(--line);border-radius:4px;padding:5px 8px;cursor:pointer;background:var(--field);color:var(--text)}
.game-advisor button:focus-visible,.game-advisor summary:focus-visible{outline:2px solid currentColor}
`;
export function mountGameAdvisor(container,world,options={}){
  const box=element('details'),head=element('summary',options.groupId?'Рекомендации по установке':'Рекомендации для площадки');
  box.className='game-advisor';box.setAttribute('data-game-advisor','');
  const bar=element('div');bar.className='advisor-tools';
  const refresh=element('button','Обновить');refresh.type='button';refresh.dataset.advisorRefresh='';
  const status=element('span');status.setAttribute('role','status');status.className='advisor-note';
  bar.append(refresh,status);
  const output=element('div');output.dataset.advisorResults='';
  const note=element('p');note.className='advisor-note';
  const intro=element('p','Здесь видны недостающие связи и варианты переработки доступного сырья. Проверьте предложение перед строительством.');
  if(options.onDiesel){
    const diesel=element('button','Задать выпуск зимнего и арктического ДТ');
    diesel.type='button';diesel.onclick=options.onDiesel;
    intro.append(element('br'),diesel);
  }
  box.append(element('style',css),head,intro,bar,output,note);container.replaceChildren(box);
  let pending=null;
  function routeIsValid(a){
    return connectionOptions(world,a.from,a.to,a.routeKind).includes(a.material);
  }
  function display(){
    pending=null;
    if(!box.open || box.parentNode!==container || !container.isConnected)return;
    try{
      const answer=gameAdvice(world,options.groupId??null,options.measurements?.()??world),frag=document.createDocumentFragment();
      for(const row of answer.rows){
        const article=element('article');article.className='advisor-row';
        const tag=element('small',row.origin+(Number.isFinite(row.cost)?' · '+formatConstruction(row.cost,constructionRate(world)):''));
        article.append(tag,element('h4',row.title),element('p',row.reason));
        const action=row.action,handler=options[callbacks[action.kind]];
        if(handler){
          const button=element('button',verbs[action.kind]);button.type='button';
          button.setAttribute('data-advisor-'+action.kind,action.type??action.groupId??'');
          button.onclick=()=>{
            if(action.kind==='connect'){
              if(!routeIsValid(action)){status.textContent='Доступные порты изменились. Обновите варианты.';return;}
              handler({...action,kind:action.routeKind});
            }else if(action.kind==='build')handler(action.type,action.capacityTph);
            else if(action.kind==='mode')handler(action.groupId,action.mode);
            else handler(action.groupId);
          };
          article.append(button);
        }
        frag.append(article);
      }
      output.replaceChildren(frag);note.textContent=answer.note;
      status.textContent=answer.rows.length?'Вариантов · '+answer.rows.length:'';
    }catch(error){
      output.replaceChildren();note.textContent='';
      status.textContent='Не удалось рассчитать рекомендации. '+error.message;
    }
  }
  function schedule(){
    if(pending!==null)clearTimeout(pending);
    status.textContent='Расчёт вариантов…';
    pending=setTimeout(display,0);
  }
  box.addEventListener('toggle',()=>{if(box.open)schedule();else if(pending!==null){clearTimeout(pending);pending=null;}});
  refresh.onclick=schedule;
  return ()=>{if(pending!==null)clearTimeout(pending);box.remove();};
}
