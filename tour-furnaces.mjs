// The furnace duty selects a representative layout. Identical heaters in
// parallel trains intentionally use the same geometry and cached sprite.
import {shell,drawMachine} from './tour-machines.mjs';
import {drawHeat,heatOutlets} from './tour-heat.mjs';

const steel='#8eaec7',frame='#46647d',ice='#bad2df',ink='#14273a',amber='#ffc469';
const platform=['#718699','#3d566b','#24384d'];
const rim=(x,y,z,r)=>Array.from({length:13},(_,i)=>{
  const a=i*Math.PI/12-.35;
  return [x+r*Math.cos(a),y+r*Math.sin(a),z];
});
function ladder(p,x,y,lo,hi){
  for(let z=lo;z<hi;z+=4)p.line([[x-4,y,z],[x+4,y,z]],ice,1);
  for(const a of [x-4,x+4])p.line([[a,y,lo],[a,y,hi],[a,y-3,hi]],amber,1.2);
}
function stack(p,[x,y,h],z,r){
  const deck=h-38;
  p.cyl(x,y,z,r+2,deck-z,steel);
  for(let k=z+14;k<deck;k+=14)p.line(rim(x,y,k,r+2),frame,1);
  p.cyl(x,y,deck,r+8,2,frame);
  p.cyl(x,y,deck+2,r,h-deck-2,'#adbdc8');
  for(let k=h-30;k<h;k+=15)p.line(rim(x,y,k,r),'#5d7683',1);
  p.rail(rim(x,y,deck+2,r+8),6);
  ladder(p,x,y+r+5,z,deck+7);
  p.cyl(x,y,h-3,r+1,3,frame);
  p.disk(x,y,h,r-1,ink,ice,1);
  p.lamp(x+r,y,h,'#ff4836',10);
}
function walkway(p,x,y,z,w){
  p.box(x,y,z-2,w,10,2,platform);
  p.rail([[x-w/2,y+5,z],[x+w/2,y+5,z]],7);
  for(let a=x-w/2+3;a<x+w/2;a+=22)p.line([[a,y-4,z-11],[a,y+3,z-2]],steel,1.8);
}
function peephole(p,x,y,z){
  p.line([[x-2,y,z],[x+2,y,z]],ink,6);
  p.line([[x-1.6,y,z],[x+1.6,y,z]],'#ff813d',3);
  p.lamp(x,y,z,'#ff852b',10);
}

// Raised cylindrical radiant chamber, cone transition and rectangular
// convection section. A separate line descends from each header.
function crude(p){
  p.cyl(0,0,0,42,5,frame);
  for(let i=0;i<9;i++){
    const a=i*2*Math.PI/9;
    p.cyl(30*Math.cos(a),30*Math.sin(a),5,3,21,steel);
  }
  p.pipe([[-65,10,9],[-42,10,9],[-42,10,17],[15,10,17]],steel,6);
  for(const x of [-18,0,18])p.lamp(x,24,17,'#ff781c',17);
  let bottom=25;
  for(const z of [32,85,136]){
    p.cyl(0,0,bottom,34,z-bottom,'#90aabe');
    for(let k=bottom+9;k<z;k+=10)p.line(rim(0,0,k,34),'#445e766e',1);
    p.cyl(0,0,z,43,3,frame);
    if(z===136)for(let i=0;i<6;i++)p.cyl(0,0,z+3+i*2,34-i*2,2.1,steel);
    bottom=z+3;
  }
  for(let i=0;i<8;i++){
    const a=i*Math.PI/8;
    peephole(p,34*Math.cos(a),34*Math.sin(a),48);
    const X=34*Math.cos(a+.18),Y=34*Math.sin(a+.18);
    p.line([[X,Y,36],[X,Y,82]],frame,1.3);
    p.line([[X,Y,89],[X,Y,132]],frame,1.3);
  }
  p.box(0,0,151,87,64,3,platform);
  p.box(0,0,154,65,40,27,frame);
  for(let z=158;z<182;z+=5)p.box(0,0,z,67,42,2,steel);
  p.box(0,0,181,71,49,3,platform);
  for(let x=-33;x<=33;x+=5)p.line([[x,-24,184],[x,24,184]],'#91adbd',1);
  p.rail([[-35,24,184],[35,24,184],[35,-24,184]],6);
  stack(p,[0,0,262],184,11);
  p.rail([[-43,32,154],[43,32,154],[43,-32,154]]);
  for(const z of [35,88,139])p.rail(rim(0,0,z,43),7);
  for(const x of [-45,-51]){
    p.pipe([[-32,12,170],[x,12,170],[x,12,19],[x,50,19]],ice,4);
    for(let z=38;z<165;z+=31)p.cyl(x,12,z,3,2,frame);
  }
  ladder(p,8,44,4,153);
  for(const z of [41,94,145])p.lamp(-28,33,z,amber,14);
}

// Box heaters. Coker coils run in separate cells under a common breeching.
// The vacuum unit instead has an elevated pair of narrow flues.
function cabin(p,coker){
  const h=coker?83:111;
  p.box(0,0,0,130,84,5,frame);
  p.box(0,-6,5,108,39,17,ink);
  for(let x=-50;x<=50;x+=25){
    p.box(x,25,5,5,5,18,steel);
    if(x<50)p.lamp(x+12,24,16,'#ff882f',17);
  }
  p.box(0,0,22,120,72,4,platform);
  p.box(0,0,26,104,56,h-26,coker?'#6c8290':'#668aaa');
  for(let z=31;z<h;z+=15)p.box(0,0,z,106,58,2,frame);
  for(let x=-52;x<=52;x+=13){
    p.box(x,29,26,2,3,h-26,steel);
    if(x<52){
      peephole(p,x+6,30,42);
      if(!coker)peephole(p,x+6,30,81);
    }
  }
  for(let z=33;z<h-5;z+=9)p.pipe([[52,-23,z],[56,-23,z],[56,23,z],[52,23,z]],steel,3);
  p.box(0,0,h,122,74,3,platform);
  for(const x of [-26,26]){
    p.poly([[x-24,28,h+3],[x+24,28,h+3],[x+18,14,h+21],[x-18,14,h+21]],steel);
    p.poly([[x+24,28,h+3],[x+24,-28,h+3],[x+18,-14,h+21],[x+18,14,h+21]],frame);
    for(let a=-18;a<=18;a+=9)p.line([[x+a,28,h+3],[x+a*.75,14,h+21]],frame,1.5);
    p.box(x,0,h+21,36,28,28,frame);
    for(let z=h+24;z<=h+49;z+=6)p.box(x,0,z,38,30,2,steel);
    if(!coker)stack(p,[x,0,250],h+49,9);
  }
  if(coker){
    p.box(0,0,h+49,91,30,10,steel);
    stack(p,[0,0,218],h+59,12);
    for(const x of [-38,-15,15,38]){
      p.pipe([[x,14,115],[x,46,115],[x,51,110],[x,51,20],[x,48,16],[x,25,16]],ice,5);
      for(const z of [33,73,98])p.cyl(x,51,z,3.6,3,frame);
    }
    for(const x of [-24,25])p.pipe([[x,27,72],[x,59,72],[x,59,27],[x+28,59,27]],'#c5985d',4);
  }else{
    walkway(p,0,34,64,120);
    for(const x of [-59,59]){
      p.box(x,36,4,4,4,110,steel);
      p.box(x,-36,4,4,4,110,steel);
      for(const z of [5,58])for(const side of [-35,35])p.line([[x,side,z],[x,-side,z+52]],steel,2);
    }
  }
  for(const z of [26,h+3]){
    p.rail([[-60,37,z],[60,37,z],[60,-37,z]]);
    p.lamp(58,36,z+8,amber,16);p.lamp(-58,36,z+8,amber,14);
  }
  ladder(p,coker?0:-44,39,5,h+11);
}

// An open-sided canopy shelters the suspension and inlet pipework.
function hydrogen(p){
  p.box(0,0,0,132,91,5,'#30455b');
  stack(p,[49,-21,227],5,9);
  p.box(28,-19,29,43,20,19,steel);
  p.box(-14,0,5,93,56,19,ink);
  p.box(-14,0,24,90,56,101,'#477691');
  for(let x=-58;x<32;x+=11)p.box(x,29,25,1.6,2,98,steel);
  for(const z of [26,60,94]){
    for(let x=-46;x<31;x+=22)peephole(p,x,30,z+14);
    walkway(p,-14,35,z,103);
  }
  p.box(-14,0,125,104,76,3,platform);
  for(let y=-19;y<=21;y+=13){
    for(let x=-50;x<30;x+=8)p.pipe([[x,y,128],[x,y,147],[x+3,y,152]],ice,2.7);
    p.pipe([[-58,y,152],[33,y,152]],steel,6);
  }
  for(const x of [-63,-14,35]){
    p.box(x,40,4,4,4,167,frame);
    p.box(x,-35,128,4,4,43,steel);
    if(x===35)for(let z=4;z<126;z+=30){
      p.line([[x,40,z],[x,-34,z+30]],steel,2);
      p.line([[x,-34,z],[x,40,z+30]],steel,2);
    }
  }
  p.rail([[-65,38,128],[36,38,128],[36,-38,128]]);
  for(const x of [-35,13]){
    p.line([[x-23,40,129],[x+23,40,169]],frame,2);
    p.line([[x+23,40,129],[x-23,40,169]],frame,2);
  }
  p.box(-14,-1,170,112,84,4,'#376283');
  for(let x=-68;x<41;x+=6)p.line([[x,-42,174],[x,40,174]],'#67869f',1.2);
  ladder(p,-56,43,4,135);
  p.pipe([[22,27,18],[22,47,18],[62,47,18],[62,29,18]],ice,7);
  p.lamp(-63,42,130,amber,17);p.lamp(35,40,163,amber,17);
}

// Repeating radiant cells, upper steam drum and paired transfer-line
// exchangers. The CCR bank has external, insulated interheater headers.
function bank(p,pyro){
  const h=pyro?120:83,n=pyro?2:3,step=126/n;
  p.box(0,0,0,138,95,5,frame);
  for(let i=0;i<n;i++){
    const x=(i-(n-1)/2)*step,w=step-6;
    p.box(x,-6,5,w-8,47,15,ink);
    p.box(x,-6,19,w+3,68,4,platform);
    p.box(x,-6,23,w,57,h-23,pyro?'#778ea7':'#607e96');
    for(let z=31;z<h;z+=16)p.box(x,-6,z,w+2,59,2,frame);
    for(const a of [-1,0,1]){
      p.box(x+a*(w-3)/2,23,23,2.5,3,h-23,steel);
      p.lamp(x+a*w*.3,21,17,'#ff922f',13);
    }
    for(const a of [-1,1]){
      peephole(p,x+a*w/4,24,40);
      if(pyro)peephole(p,x+a*w/4,24,91);
    }
    p.box(x,-6,h,w+3,66,4,platform);
    p.box(x,-10,h+4,w-8,38,27,steel);
    for(let z=h+8;z<h+31;z+=6)p.box(x,-10,z,w-6,40,2,frame);
    if(pyro){
      stack(p,[x,-19,233],h+31,8);
      for(const a of [-15,15]){
        const X=x+a;
        p.pipe([[X,23,h-29],[X,35,h-20],[X,35,h+13]],ice,5);
        p.cyl(X,34,h+9,7,50,'#a1b9cc');
        for(const z of [h+12,h+47,h+56])p.cyl(X,34,z,8.5,2,frame);
        p.pipe([[X,34,h+59],[X,34,h+68],[X,26,h+74],[X,19,h+74]],steel,5);
      }
    }else{
      stack(p,[x,-11,184],h+31,7);
      for(const y of [36,44])p.pipe([[x-9,10,101],[x-9,y-5,101],[x-4,y,101],[x+5,y,101],[x+10,y,96],[x+10,y,32]],ice,5);
    }
  }
  if(pyro)shell(p,0,14,h+74,119,10,undefined,true,4);
  const top=pyro?164:120;
  for(const x of [-66,66]){
    p.box(x,41,4,4,4,top,frame);
    p.box(x,-38,4,4,4,top,frame);
    if(x>0)for(let z=4;z<top-38;z+=40){
      p.line([[x,41,z],[x,-38,z+40]],steel,2);
      p.line([[x,-38,z],[x,41,z+40]],steel,2);
    }
  }
  for(const z of [h-44,top]){
    walkway(p,0,43,z,137);
    p.lamp(65,47,z+8,amber,14);p.lamp(-66,47,z+8,amber,14);
  }
  if(!pyro)for(const z of [24,33])p.pipe([[-70,17,z],[-70,47,z],[-64,53,z],[64,53,z],[70,47,z],[70,16,z]],ice,5.8);
  ladder(p,-58,49,5,top+6);
}

// Claus: horizontal refractory-lined reaction chamber and short,
// wide catalytic vessels. Only the separate tail-gas oxidizer has a stack.
function recovery(p,type){
  const reaction=type==='clausChamber',tail=type==='clausOxidizer',conversion=type==='clausBeds';
  const n=conversion?2:1,r=conversion?19:reaction?24:16;
  p.box(0,0,0,138,92,4,frame);
  if(tail)stack(p,[46,-11,187],4,11);
  const z=r+17;
  const condenser=type==='sulfurCondenser';
  for(const a of [-1,1]){
    const X=(tail?-17:5)+a*26-4;
    if(condenser||conversion)continue;
    p.pipe([[X,-44,z+r+22],[X,-47,z+r+18],[X,-47,12],[X+a*26,-47,12]],ice,8);
  }
  if(conversion)for(const X of [-53,56])p.box(X,-37,4,3,3,74,frame);
  for(let i=0;i<n;i++){
    const y=(i-(n-1)*.5)*44,x=tail?-17:5,length=tail?76:102;
    for(const X of [x-31,x+31])p.box(X,y,4,8,r*1.65,25,steel);
    shell(p,x,y,z,length,r,undefined,conversion,conversion?3:6);
    if(reaction){
      for(let k=0;k<17;k++){
        const a=k*.19-.35;
        p.line([[-44,y+r*Math.cos(a),z+r*Math.sin(a)],[34,y+r*Math.cos(a),z+r*Math.sin(a)]],'#1d395259',1);
      }
      shell(p,-52,y,z,14,16,undefined,false,1);
      p.pipe([[-60,y,z],[-69,y,z],[-69,25,z],[-69,25,9]],'#b97948',8);
      peephole(p,-28,r,z);
    }
    for(const a of [-26,26]){
      const X=x+a;
      p.cyl(X,y,z+r-4,6,9,frame);
      if(conversion){
        p.pipe([[X,y,z+r+5],[X,y,z+r+12],[X,0,z+r+17],[X,0,z+r+29]],ice,7);
      }else if(condenser){
        p.pipe([[X,y,z+r+5],[X,y,z+r+20]],ice,8);
      }else p.pipe([[X,y,z+r+5],[X,y,z+r+17],[X-4,y,z+r+22],[X-4,-44,z+r+22]],ice,8);
    }
    p.pipe([[x+length/2,y,z],[tail?46:66,y,z],[tail?46:66,tail?-11:38,z]],steel,tail?18:7);
    if(!tail)p.pipe([[66,38,z],[66,43,z-4],[66,43,8]],steel,7);
  }
  if(condenser){
    shell(p,4,0,74,79,10,undefined,true,4);
    for(let x=-41;x<=39;x+=10)p.pipe([[x,13,24],[x,21,24],[x,21,13],[x,34,13]],'#dea746',3);
    p.pipe([[-49,34,13],[45,34,13],[45,46,13]],'#b08a40',6);
    p.pipe([[4,0,84],[4,0,96],[4,-39,96],[4,-39,9]],ice,5);
  }
  if(!conversion){
    for(const x of [-55,49])p.box(x,35,4,3,3,30,steel);
    walkway(p,-3,35,34,117);
    ladder(p,48,42,5,42);
  }else{
    p.box(0,0,76,121,79,3,platform);
    p.pipe([[-21,0,79],[-21,0,95],[25,0,95],[31,0,89],[31,0,79]],ice,10);
    for(const X of [-21,31])p.cyl(X,0,80,7,4,frame);
    p.rail([[-60,-40,79],[60,-40,79],[60,40,79],[-60,40,79],[-60,-40,79]],8);
    for(const x of [-55,50])p.box(x,44,4,3,3,74,steel);
    for(const y of [-37,37])p.line([[56,y,5],[56,-y,76]],frame,2.4);
    ladder(p,47,47,5,85);
    p.lamp(-58,39,86,amber,16);
    walkway(p,-3,48,30,116);
  }
  p.lamp(-42,42,40,amber,18);
}
function steamHeader(p){
  p.box(0,0,0,128,76,5,frame);
  for(const x of [-47,47]){
    p.box(x,-7,4,6,38,51,steel);
    p.line([[x,-26,8],[x,17,49]],frame,4);
    p.line([[x,17,8],[x,-26,49]],frame,4);
  }
  shell(p,0,-8,57,110,14,undefined,true,5);
  for(let x=-37;x<=40;x+=14){
    p.pipe([[x,4,56],[x,23,56],[x,28,51],[x,28,16],[x,33,12],[x,41,12]],ice,5);
    p.cyl(x,28,34,4,7,'#477a93');
    p.disk(x,28,44,5,null,'#ec7040',1.7);
  }
  walkway(p,0,31,25,118);
  ladder(p,49,37,4,33);
  p.lamp(-54,38,33,amber,12);
}

// A turbine combustor is part of a horizontal machine, not a fired heater.
// Show the external ring of cans and the service lines on the casing.
function combustor(p){
  p.box(0,0,0,126,87,5,frame);
  for(const x of [-41,40])p.box(x,0,4,11,47,31,steel);
  shell(p,-28,0,41,46,17,undefined,false,3);
  shell(p,19,0,41,50,25,undefined,false,3);
  shell(p,46,0,41,10,29);
  for(let i=0;i<=7;i++){
    const a=i*Math.PI/7-.35;
    const y=24*Math.cos(a),z=41+24*Math.sin(a);
    shell(p,-14,y,z,31,5,undefined,false,2);
    p.pipe([[-30,y,z],[-34,y,z],[-37,y*.65,41+(z-41)*.65]],'#ba824c',2.7);
  }
  p.pipe([[-42,0,58],[-42,0,74],[24,0,74],[24,0,66]],ice,4);
  p.pipe([[-55,6,50],[-55,34,50],[12,34,50],[12,23,50]],steel,4);
  p.rail([[-61,42,5],[61,42,5]],11);
  p.lamp(-40,24,25,amber,14);
}
function preReformer(p){
  p.cyl(0,0,0,31,6,frame);
  p.cyl(0,0,6,19,17,ink);
  p.cyl(0,0,23,23,79,'#799db6');
  for(const z of [26,60,94]){
    p.line(rim(0,0,z,23),frame,2);
    p.line(rim(0,0,z+2,23),ice,1);
  }
  p.cyl(0,0,102,31,2,frame);
  p.cyl(0,0,104,20,6,steel);
  p.cyl(0,0,110,12,4,steel);
  p.rail(rim(0,0,104,31));
  p.pipe([[0,0,114],[0,0,128],[35,0,128],[39,0,124],[39,0,22],[58,0,22]],ice,7);
  p.pipe([[0,0,18],[0,41,18],[-46,41,18]],steel,6);
  ladder(p,-13,31,5,110);
  p.lamp(22,20,110,amber,17);
}

const model=(type,painter,height,outlets)=>({type,painter,height,large:true,outlets});
const heaters={
  atmospheric:model('crudeHeater',crude,262,[[0,0,262]]),
  vacuum:model('vacuumHeater',p=>cabin(p,false),250,[[-26,0,250],[26,0,250]]),
  coker:model('cokingHeater',p=>cabin(p,true),218,[[0,0,218]]),
  hydrogen:model('steamReformer',hydrogen,227,[[49,-21,227]]),
  ethylene:model('steamCrackerFurnaces',p=>bank(p,true),233,[[-31.5,-19,233],[31.5,-19,233]]),
  reheat:model('reformerHeaters',p=>bank(p,false),184,[[-42,-11,184],[0,-11,184],[42,-11,184]]),
  chamber:model('clausChamber',recovery,87),
  beds:model('clausBeds',recovery,100),
  condenser:model('sulfurCondenser',recovery,99),
  oxidizer:model('clausOxidizer',recovery,187,[[46,-11,187]]),
  utility:model('boiler',drawHeat,195,heatOutlets.boiler),
  collector:model('steamHeader',steamHeader,76),
  fuel:model('meter',drawMachine,81),
  preReformer:model('preReformer',preReformer,128),
  combustor:model('turbineCombustor',combustor,78),
  charge:model('heater',drawHeat,220,heatOutlets.heater)
};
const cardHeating={
  '1.02':'atmospheric','1.03':'vacuum','2.09':'hydrogen','4.07':'coker',
  '2.01':'charge','2.03':'charge','2.04':'charge','2.05':'charge',
  '3.01':'reheat','3.02':'reheat'
};
export function furnaceArt(node,group,baseType){
  const type=node.type||group?.type,key=node.key;
  const card=group?.cardId??node.cardId??type?.split(':')[1];
  if(type==='train:claus')return ({feed:heaters.chamber,unit:heaters.beds,out:heaters.condenser})[key]??null;
  if(card==='2.12')return ({f:heaters.chamber,r:heaters.beds,s:heaters.condenser,i:heaters.oxidizer})[key]??null;
  if(type==='train:utilities'&&key==='feed')return heaters.fuel;
  if(card==='5.05'&&key==='c')return heaters.combustor;
  if(type==='train:smr'&&key==='feed')return heaters.preReformer;
  if(type==='train:utilities'&&key==='out')return heaters.collector;
  if(type==='train:smr'&&key==='unit')return heaters.hydrogen;
  if(baseType!=='heater'&&baseType!=='furnace')return null;
  if(key==='vacHeater')return heaters.vacuum;
  if(['avt','at','elouAt','column'].includes(type))return heaters.atmospheric;
  if(['coker','train:coker','train:needle'].includes(type))return heaters.coker;
  if(type==='train:steamCracker')return heaters.ethylene;
  if(type==='train:utilities')return heaters.utility;
  return heaters[cardHeating[card]]??null;
}
