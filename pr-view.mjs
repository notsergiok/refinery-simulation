// Controls for the single map action. The application owns the calculation,
// the editable world and its undo snapshot.
export function createPrView({run,cancel,undo,focus}){
  const get=id=>document.getElementById('pr-'+id);
  const button=get('run'),panel=get('status'),report=get('report');
  const details=get('details'),list=details.querySelector('ul');
  const minimize=get('minimize'),reopen=get('reopen'),stop=get('cancel'),back=get('undo');

  let timer;
  function dismissLater(){
    clearTimeout(timer);
    if(panel.hidden||minimize.hidden||details.open||panel.contains(document.activeElement))return;
    timer=setTimeout(()=>compact(true),8000);
  }
  panel.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')clearTimeout(timer);});
  panel.addEventListener('pointerleave',dismissLater);
  panel.addEventListener('focusin',()=>clearTimeout(timer));
  panel.addEventListener('focusout',()=>queueMicrotask(dismissLater));
  details.ontoggle=dismissLater;
  function compact(value){
    clearTimeout(timer);
    panel.hidden=value||panel.dataset.state==='idle';
    report.hidden=value;
    reopen.hidden=!value;
    panel.querySelector('.pr-report-actions').hidden=!value&&stop.hidden&&back.hidden;
    panel.scrollTop=0;
    report.scrollTop=0;
  }

  function show(state,title,summary,canUndo=false){
    const running=state==='busy';
    panel.dataset.state=state;
    panel.hidden=state==='idle';
    button.disabled=running;
    button.setAttribute('aria-busy',String(running));
    minimize.hidden=running;
    stop.hidden=!running;
    back.hidden=!canUndo;
    compact(false);
    get('title').textContent=title;
    get('summary').textContent=summary;
    details.open=false;
    details.hidden=true;
    list.replaceChildren();
  }

  button.onclick=()=>run();
  stop.onclick=()=>cancel();
  back.onclick=()=>undo();
  minimize.onclick=()=>{compact(true);reopen.focus();};
  reopen.onclick=()=>{compact(false);minimize.focus();};
  panel.addEventListener('keydown',event=>{
    if(event.code==='Space')event.stopPropagation();
    if(event.key==='Escape'&&!report.hidden&&!minimize.hidden){
      event.stopPropagation();
      minimize.click();
    }
  });

  return {
    busy(message){show('busy','Пусть работает!',message);},
    result({state='success',title,summary='',details:rows=[],canUndo=false}){
      show(state,title,summary,canUndo);
      details.hidden=!rows.length;
      dismissLater();
      for(const row of rows){
        const li=document.createElement('li');
        if(typeof row==='string')li.textContent=row;
        else {
          if(row.label){
            const linked=row.groupId&&focus;
            const heading=document.createElement(linked?'button':'b');
            heading.textContent=row.label;
            if(linked){
              heading.type='button';
              heading.dataset.prFocus=row.groupId;
              heading.title='Показать на схеме';
              heading.onclick=()=>{compact(true);focus(row.groupId);};
            }
            li.append(heading);
          }
          if(row.detail)li.append(document.createTextNode(row.detail));
        }
        list.append(li);
      }
    },
    reset(){show('idle','','');}
  };
}
