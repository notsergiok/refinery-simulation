// Screen-sized elevations keep the main pieces of equipment legible on a full
// site plan. The canvas bakes these once per family and reuses the bitmap.
const body='#253d54', edge='#abc7d9', shade='#0e1d30';
const cyan='#77dbf1',mint='#72d9c3',violet='#bcb4fc',amber='#e7a56c';
const families={
  source:'meter',meter:'meter',manifold:'meter',
  column:'column',splitter:'column',extractor:'column',stripper:'column',absorber:'column',
  vacuumTower:'vacuum',reactor:'reactor',dewaxReactor:'reactor',reformer:'reformer',regenerator:'reactor',
  cokerDrum:'drumTower',cokeSilo:'silo',psa:'reformer',separator:'separator',filter:'separator',
  heater:'furnace',furnace:'furnace',cracker:'furnace',boiler:'furnace',
  exchanger:'exchanger',cooler:'cooler',vessel:'vessel',drum:'vessel',desalter:'desalter',
  pump:'pump',compressor:'compressor',turbine:'compressor',
  crudeTank:'tank',productTank:'tank',tank:'tank',heatedTank:'heatedTank',sphere:'sphere',mixer:'mixer',
  market:'rail',rack:'rail',rackLight:'rail',rackLpg:'lpgRail',rackHot:'hotRail',rackSolid:'solidRail',
};
export const miniatureFamily=type=>families[type];

export function drawMiniature(c,kind){
  c.save();c.lineJoin='round';c.lineCap='round';
  function line(points,color,width){
    c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
    c.strokeStyle=color;c.lineWidth=width;c.stroke();
  }
  function face(points,fill,stroke,width=2){
    c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();
    c.fillStyle=fill;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}
  }
  function oval(x,y,rx,ry,fill,stroke,width=2){
    c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);
    if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}
  }
  function tube(path,ink,width=4){line(path,shade,width+3);line(path,ink,width);}
  function metal(x,w,tint){
    const g=c.createLinearGradient(x,0,x+w,0);g.addColorStop(0,'#394f66');g.addColorStop(.21,'#93aaba');
    g.addColorStop(.46,'#5b7488');g.addColorStop(.78,body);g.addColorStop(1,tint);return g;
  }
  function drum(x,top,bottom,r,accent){
    const ry=Math.max(2.5,r*.28);
    c.beginPath();c.moveTo(x-r,top);c.lineTo(x-r,bottom);c.ellipse(x,bottom,r,ry,0,Math.PI,0,true);
    c.lineTo(x+r,top);c.closePath();c.fillStyle=metal(x-r,r*2,'#426078');c.fill();c.strokeStyle=shade;c.lineWidth=3;c.stroke();
    oval(x,top,r,ry,'#668498',accent,2.4);
    line([[x-r,top+1],[x-r,bottom-.8]],edge,1.8);
  }
  function band(x,y,r,ink){c.beginPath();c.ellipse(x,y,r,r*.25,0,0,Math.PI);c.strokeStyle=ink;c.lineWidth=2.2;c.stroke();}
  function cabinet(x,y,w,h,ink){
    face([[x,y-h],[x+w,y-h],[x+w,y],[x,y]],ink,shade,3);
    face([[x,y-h],[x+7,y-h-5],[x+w+7,y-h-5],[x+w,y-h]],'#7892a5',edge,1.5);
    face([[x+w,y-h],[x+w+7,y-h-5],[x+w+7,y-5],[x+w,y]],'#293d54',shade,1.5);
  }
  function tubeBank(x,y,w,h,accent){
    c.beginPath();c.moveTo(x,y-h);c.lineTo(x+w,y-h);c.ellipse(x+w,y,h*.55,h,0,-Math.PI/2,Math.PI/2);c.lineTo(x,y+h);c.ellipse(x,y,h*.55,h,0,Math.PI/2,Math.PI*1.5);c.closePath();
    const g=c.createLinearGradient(0,y-h,0,y+h);g.addColorStop(0,'#91a9bb');g.addColorStop(.35,'#59778c');g.addColorStop(1,'#23384d');
    c.fillStyle=g;c.fill();c.strokeStyle=shade;c.lineWidth=3;c.stroke();oval(x+w,y,h*.49,h*.91,'#344f65',accent,2.2);
    line([[x,y-h+1],[x+w,y-h+1]],edge,1.8);
  }
  // A low plinth isolates the equipment from intersecting process lines.
  face([[-40,-3],[-24,-10],[41,-7],[47,-1],[31,6],[-34,5]],'#0c1c2a','#345068',1.6);
  if(['column','vacuum','reactor','reformer','drumTower','separator','silo'].includes(kind)){
    const small=kind==='separator',column=kind==='column'||kind==='vacuum',top=small?-44:column?-69:-57;
    const rad=kind==='vacuum'?18:column?11:kind==='silo'?19:small?13:15;
    const accent=column?cyan:kind==='silo'||kind==='drumTower'?amber:small?mint:violet;
    if(kind==='reformer')drum(-24,-42,-6,8,violet);
    tube([[-9,top],[-9,top-8],[9,top-8],[21,top-3],[21,-16],[31,-12]],accent,3.5);
    if(kind==='silo'||kind==='drumTower'){
      face([[-18,-18],[14,-18],[4,-4],[-7,-4]],'#6e778b',shade,2.5);
      line([[-19,-20],[-19,1]],edge,3.5);line([[17,-20],[17,1]],edge,3.5);
    }else cabinet(-15,-2,25,5,'#3f5369');
    drum(-3,top,kind==='silo'||kind==='drumTower'?-18:-7,rad,accent);
    if(kind==='vacuum'){drum(-3,top-10,top,8,cyan);}
    for(let y=top+10;y<(kind==='silo'||kind==='drumTower'?-20:-9);y+=column?12:16)band(-3,y,rad,accent);
    if(column){line([[6,top+1],[6,-7]],'#cee2e7',2);line([[-15,-22],[-24,-22],[-24,-8],[-33,-8]],'#91aabd',2.3);}
  }else if(['tank','heatedTank','mixer'].includes(kind)){
    const accent=kind==='heatedTank'?amber:mint;drum(-1,-41,-5,26,accent);
    band(-1,-23,26,accent);oval(-1,-41,6,2.2,'#aac5d0',null);
    line([[16,-41],[16,-6]],'#afc4d1',2.4);
    if(kind==='mixer'){cabinet(-8,-43,13,8,'#675d8d');tube([[-23,-35],[-32,-31],[-32,-10],[-42,-10]],violet,3);}
    if(kind==='heatedTank'){for(const y of [-18,-13])band(-1,y,26,'#cc8657');}
  }else if(kind==='sphere'){
    line([[-17,-4],[-17,-22],[16,-4],[16,-24]],'#83a1ae',3.2);
    const g=c.createRadialGradient(-12,-44,2,0,-31,26);g.addColorStop(0,'#cadae1');g.addColorStop(.46,'#809ba8');g.addColorStop(1,'#284356');
    oval(-1,-31,23,23,g,mint,2.6);band(-1,-32,23,'#69abac');tube([[-2,-54],[-2,-61],[7,-61]],mint,3);
  }else if(kind==='furnace'){
    for(const [x,h] of [[-17,63],[10,70]]){drum(x,-h,-25,4.8,amber);drum(x,-h+5,-h+8,4.9,'#bd926f');}
    cabinet(-27,-3,50,28,'#5e514f');
    for(const x of [-20,-10,0,10]){line([[x,-23],[x,-11]],'#322d36',5);line([[x,-20],[x,-13]],amber,2.6);}
  }else if(['vessel','desalter','exchanger','rail','lpgRail','hotRail','solidRail'].includes(kind)){
    const rail=kind.toLowerCase().includes('rail'),accent=kind==='hotRail'?amber:kind==='lpgRail'||kind==='desalter'?violet:kind==='exchanger'?cyan:mint;
    if(rail){for(const x of [-18,-10,13,21])oval(x,-5,4,4,'#243547',edge,1.7);line([[-37,1],[37,1]],'#7391a3',2);}
    else for(const x of [-20,16])cabinet(x,-3,6,10,'#6c8191');
    if(kind==='solidRail')face([[-30,-30],[24,-30],[19,-11],[-23,-11]],'#827581',edge,2);
    else tubeBank(-23,-21,44,12,accent);
    if(kind==='exchanger')for(const x of [-15,3,15])line([[x,-32],[x-2,-25],[x,-10]],'#96bcc9',2.4);
    else if(kind==='desalter'){for(const x of [-14,8]){line([[x,-34],[x,-42]],violet,3.2);oval(x,-42,3,2.3,edge,null);}}
    else if(rail){tube([[-32,-7],[-32,-41],[-18,-45],[3,-37],[3,-32]],accent,3);}
    else tube([[-4,-33],[-4,-40],[9,-42],[17,-37]],accent,2.8);
  }else if(kind==='pump'||kind==='compressor'){
    tubeBank(-27,-15,23,9,'#97b6c7');for(const x of [-22,-16,-10])line([[x,-22],[x,-10]],'#355669',2);
    oval(11,-18,13,13,'#426379',mint,2.8);oval(11,-18,6,6,'#86a9b8',shade,2);
    tube([[11,-30],[11,-36],[21,-40],[32,-35]],mint,3.3);
    if(kind==='compressor'){for(const x of [-17,-6])drum(x,-34,-23,4,cyan);}
  }else if(kind==='cooler'){
    cabinet(-29,-4,52,15,'#3e586c');
    face([[-30,-20],[-19,-34],[33,-34],[22,-20]],'#334b62',edge,2);
    for(const x of [-12,10]){oval(x,-27,9,5,'#1c2c3e',mint,1.8);line([[x-6,-28],[x+6,-26]],'#82b9b5',2.3);line([[x-2,-24],[x+2,-30]],'#82b9b5',2.3);}
  }else if(kind==='meter'){
    for(const y of [-14,-24]){tube([[-34,y],[-28,y-3],[22,y-3],[30,y]],mint,4);}
    for(const x of [-16,7]){line([[x,-18],[x,-32]],edge,2.7);oval(x,-36,6.3,6.3,'#4c6a7b',mint,2.3);line([[x,-36],[x+2,-39]],'#d9ebef',1.7);}
  }
  c.restore();
}
