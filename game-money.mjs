// Keep the low-order part of large cumulative monetary balances. A refinery
// can post sub-rouble charges after billions of roubles have gone through it.
export function postMoney(world,key,amount) {
  if(!amount)return;
  let rounding=world.moneyRounding;
  if(!rounding || typeof rounding!=='object' || Array.isArray(rounding))rounding=world.moneyRounding={};
  const previous=world[key],saved=rounding[key];
  const sameBalance=key!=='cash'||rounding.lastCash===previous;
  const carry=sameBalance && Number.isFinite(saved) && Math.abs(saved)<=Number.EPSILON*Math.max(1,Math.abs(previous))?saved:0;
  const increment=amount-carry;
  const next=previous+increment;
  if(key==='cash' && !world.engineeringMode && next<=0){
    world.cash=0;rounding.cash=0;rounding.lastCash=0;return;
  }
  rounding[key]=(next-previous)-increment;
  world[key]=next;
  if(key==='cash')rounding.lastCash=next;
}

// Cost is still posted to the accounts. Engineering studies use unconstrained financing.
export function availableFunds(world) {
  return world.engineeringMode ? Infinity : world.cash;
}
