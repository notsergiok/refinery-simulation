import {usesFuelDispatch} from './site-policy.mjs';

// The browser and the embedded example must start with the same policy.
// Keep raw engineering studies and historic reports opt-in.
export function withSitePolicy(world){
  const {mode,pools}=world.sitePolicy??{};
  world.sitePolicy={mode:usesFuelDispatch(mode)||mode==='legacy'?mode:'gas',pools:pools!==false};
  return world;
}

export function bindSitePolicy(openDialog,onChange){
  const button=document.getElementById('open-site-policy');
  const dialog=document.getElementById('site-policy-dialog');
  const {mode,pools}=dialog.querySelector('form').elements;
  const apply=dialog.querySelector('[value="apply"]');
  let current;
  function changed(){
    return current.mode!==mode.value || current.pools!==pools.checked;
  }
  button.onclick=()=>{
    mode.value=current.mode;
    pools.checked=current.pools;
    apply.disabled=true;
    dialog.returnValue='cancel';
    openDialog(dialog);
  };
  dialog.addEventListener('change',()=>{apply.disabled=!changed();});
  dialog.addEventListener('close',()=>{
    if(dialog.returnValue==='apply'&&changed())onChange({mode:mode.value,pools:pools.checked});
  });
  return policy=>{
    current=policy;
    const selected=Array.from(mode).find(input=>input.value===policy.mode);
    document.getElementById('site-policy-energy').textContent=selected.closest('label').querySelector('strong').textContent;
    document.getElementById('site-policy-products').textContent=policy.pools?'Смешение перед отгрузкой':'Без дополнительного смешения';
  };
}
