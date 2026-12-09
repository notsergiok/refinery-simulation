// Service buildings use the same projected ground plane and line weights as the process equipment.
export function servicePainters({foundation, block, cylinder, oval, line, pipe, shell, gauge, ladder, plate, valve, steel, teal, alloy, ink}) {
  const ceramic = '#a4a4c5', rail = '#9babc0', darkGlass = '#182d45';
  const cyan = '#76cdd9', violet = '#a6a0d4';
  const plinth = (c,x,y,w,d,h=3) => block(c,x,y,w,d,h,'#7890a8','#3a637b','#2d5168');
  function facade(c,x,y,w,h,top,front,right) {
    // A projecting frame on the near wall, sloping to the right in plan.
    plate(c,[[x,y],[x+w,y+w*.4],[x+w,y+w*.4+h],[x,y+h]],front,ink,.65);
    line(c,[[x,y],[x+w,y+w*.4]],top,1);
    line(c,[[x+w,y+w*.4],[x+w,y+w*.4+h]],right,.85);
  }
  function louver(c,x,y,w,h) {
    facade(c,x,y,w,h,'#a7bdcd','#3a637b','#204258');
    for(let i=2;i<h;i+=3) line(c,[[x+1,y+i],[x+w-1,y+i+(w-2)*.4]],'#7890a8',.72);
  }
  function panes(c,x,y,count,w=5,h=6) {
    for(let i=0;i<count;i++){
      const left=x+i*(w+1.6), top=y+(left-x)*.4;
      const glass=c.createLinearGradient(left,top,left,top+h);
      glass.addColorStop(0,darkGlass);glass.addColorStop(.5,i%3===1?'#345365':'#357887');
      glass.addColorStop(1,i%3===1?'#344158':'#5c92a5');
      facade(c,left,top,w,h,'#8aa5ba',glass,'#263b4f');
      line(c,[[left+.6,top+1],[left+w-.7,top+w*.4+.5]],'#88b5c6',.65);
    }
  }

  function basin(c,x,y,width) {
    const water=c.createLinearGradient(x,y-8,x+width,y+4);
    water.addColorStop(0,'#38667c');water.addColorStop(.46,'#214f64');
    water.addColorStop(.64,'#26566c');water.addColorStop(1,'#153346');
    return water;
  }

  function waterworks(c) {
    foundation(c);
    // Two open filter cells with separate launders. A covered pumping bay sits behind them.
    block(c,13,-10,25,17,20,'#789eac','#4a778d','#2d5168');
    block(c,13,-30,27,19,1.8,'#608b9e','#4a778d','#2d5168');
    panes(c,-5,-30,3,4.2,5);
    for(const [x,y] of [[-21,-1],[11,8]]) {
      block(c,x,y,27,17,9,'#8fa6bb','#4a778d','#2d5168');
      plate(c,[[x-18,y-9],[x-5,y-14.2],[x+17,y-5.8],[x+4,y-.6]],basin(c,x-18,y-6,32),'#27566a');
      for(const k of [0,5,10]) line(c,[[x-11+k,y-9+k*.4],[x-8+k,y-8.5+k*.4],[x-3+k,y-6+k*.4]],'#76a5b1',.7);
      line(c,[[x-7,y-14],[x+13,y-6]],'#c4d7e4',1.2);
    }
    pipe(c,[[-37,-2],[-39,-3],[-39,-13],[-31,-16]],2.8,'#608b9e');
    gauge(c,-35,-16,1.9);
  }
  function clarifier(c) {
    foundation(c);
    cylinder(c,-3,0,29,9,['#4a778d','#8fa6bb','#7890a8','#4a778d'],.36);
    oval(c,-3,-9,26.8,8.9,basin(c,-29,-9,53),'#75a9b5');
    oval(c,-3,-9,22.5,6.6,null,'#508393',.7);
    cylinder(c,-3,-8,2.7,6,teal);
    // Rotating scraper bridge, outer drive wheel and central slewing drive.
    plate(c,[[-28,-15],[-25,-16], [20,-5],[17,-3.6]],'#7890a8');
    for(let i=0;i<6;i++) {
      const x=-26+i*8,y=-15+i*1.9;
      line(c,[[x,y],[x,y-3.1]],rail,.85);
    }
    line(c,[[-26,-18],[15,-8.2]],rail,1);
    oval(c,16,-4,1.5,2.2,'#204258',ink,.65);
    cylinder(c,-3,-13.6,2.3,2,alloy);
    block(c,31,-3,8,7,8,'#7890a8','#4a778d','#3a637b');
    pipe(c,[[-27,-5],[-34,-3],[-38,-5]],3.3);
  }
  function substation(c) {
    foundation(c);
    // Incoming busbars on a braced portal at the far side.
    for(const x of [-25,12]) {
      const y=-9+(x+25)*.36;
      line(c,[[x-3,y],[x-1.5,y-39],[x+1.5,y-39],[x+3,y]],'#4a778d',1.3);
      for(let j=0;j<3;j++) line(c,[[x-2,y-3-j*10],[x+1.7,y-12-j*10]],'#608b9e',.8);
    }
    line(c,[[-29,-49],[16,-32],[-29,-44], [16,-27]],'#8bb2bb',1.1);
    for(const x of [-22,-13,-4]) {
      const y=-47+(x+22)*.39;
      for(let j=0;j<3;j++) oval(c,x,y+j*1.8,2,.75,'#7a7f9b',ink,.4);
      line(c,[[x,y+5],[x+1,y+10],[x+5,y+15]],ink,.8);
    }
    plinth(c,3,-2,32,20);
    block(c,3,-6,25,15,20,'#789eac','#4a778d','#2d5168');
    for(let i=0;i<8;i++){
      const x=-16+i*2.7,y=-21+i*1.08;
      block(c,x,y+11,1.2,4,10,'#a7bdcd','#4a778d','#204258');
    }
    for(const [x,y] of [[-3,-26],[4,-23.4],[11,-21]]) {
      cylinder(c,x,y,1.75,7,alloy);
      for(const j of [2,4,6]) oval(c,x,y-j,2.45,.85,ceramic,ink,.45);
      line(c,[[x,y-7],[x-5,y-13],[x-7,y-13.8]],ink,.9);
    }
    shell(c,11,-27,13,3.8,teal);
  }
  function manifold(c) {
    foundation(c);
    // Independently valved branch lines tie the two cross-headers together.
    pipe(c,[[-43,-10],[-18,-20],[32,-2]],4.6,'#7890a8');
    for(let i=0;i<4;i++) {
      const x=-26+i*15,y=-16+i*5.2;
      plinth(c,x+1,y+9,5,6,2.6);
      pipe(c,[[x,y],[x,y-9],[x+6,y-11],[x+7,y-11],[x+7,y+1],[x-7,y+6.6]],3.7,
        i%2?'#7a7f9b':'#608b9e');
      valve(c,x+2,y-9.8);
    }
    pipe(c,[[-40,-7],[-34,-3],[26,16],[42,10]],4.3);
    gauge(c,34,2,2.6);
  }
  function gasBank(c) {
    foundation(c);
    // Individual compressed-gas bottles have neck valves and a shared charging rail.
    for(const [x,y] of [[-11,-9],[2,-5],[15,-1],[-24,-2],[-11,2],[2,6]]) {
      cylinder(c,x,y,5.25,28,teal);
      oval(c,x,y-28,5.25,3,teal[1],ink);
      cylinder(c,x,y-29,1.7,4.6,alloy);
      line(c,[[x-2,y-34],[x+2,y-33]],rail,1);
      pipe(c,[[x,y-33],[x+1,y-36],[x+5,y-37]],1.2);
    }
    pipe(c,[[-27,-41],[4,-30],[20,-36]],2.2);
    block(c,28,-1,8,10,9,'#8fa6bb','#608b9e','#2d5168');
    gauge(c,27,-16,2.7);
  }
  function laboratory(c) {
    foundation(c);
    // Two storeys of bench windows beneath the laboratory's extract ducts.
    block(c,-4,-1,43,23,27,'#576980','#435670','#2c3a53');
    block(c,-4,-28,45,24,1.7,'#63758b','#495873','#2e4157');
    panes(c,-33,-25,5,5,5.3);
    panes(c,-32,-16,4,5,4.7);
    for(const [x,y] of [[-17,-34],[-6,-30],[6,-26]]){
      cylinder(c,x,y,2.4,8.3,steel);
      oval(c,x,y-8.8,3.4,1.2,'#8fa6bb',ink,.6);
    }
    block(c,23,2,11,12,11,'#789eac','#4a778d','#3a637b');
    facade(c,14,-8,6,8,'#8bb2bb','#2d5168',ink);
    line(c,[[13.4,-9],[20,-6.4]],violet,1.2);
    pipe(c,[[27,-13],[27,-19],[20,-22]],1.8);
  }
  function controlRoom(c) {
    foundation(c);
    block(c,-4,-1,44,25,17,'#52677e','#384c64','#28394f');
    block(c,-4,-16,46,27,10,'#677f95','#33576c','#264155');
    // Continuous corner glazing and pale aluminium mullions identify the operations room.
    const wrap=[[-38,-25], [5,-8.3],[30,-18.5]];
    line(c,wrap,darkGlass,6);
    line(c,wrap,'#3b8294',3.3);
    line(c,wrap.map(([x,y])=>[x,y-1.8]),cyan,.85);
    for(let i=0;i<7;i++){
      const x=-36+i*6,y=-24+(x+36)*.38;
      line(c,[[x,y-2.8],[x,y+2.7]],'#c4d7e4',.75);
    }
    for(let i=0;i<4;i++)line(c,[[7+i*6,-11.8-i*2.4],[7+i*6,-6.5-i*2.4]],'#a7bdcd',.75);
    block(c,-4,-26,49,29,1.8,'#586b84','#435a74','#34485d');
    block(c,-13,-31,12,6,4,'#8fa6bb','#647c96','#4a778d');
    line(c,[[10,-27],[10,-49]],steel[2],1.3);
    for(const j of [0,4]) line(c,[[6,-44-j],[15,-41-j]],'#789eac',.85);
    facade(c,-29,-14.5,7,8,'#7890a8','#204258','#204258');
  }
  function workshop(c) {
    foundation(c);
    block(c,-2,0,46,24,20,'#647c96','#535873','#2c405d');
    // Three saw-tooth roof monitors share the longitudinal truss.
    for(let i=0;i<3;i++) {
      const x=-36+i*15.3,y=-23+i*6.1;
      plate(c,[[x,y],[x+22,y-8.8],[x+37.3,y-2.7],[x+15.3,y+6.1]],'#647c96');
      plate(c,[[x,y],[x+22,y-8.8],[x+22,y-15],[x,y-6.2]],'#4a778d');
      plate(c,[[x,y-6.2],[x+22,y-15],[x+37.3,y-2.7],[x+15.3,y+6.1]],'#626c86');
      line(c,[[x+.5,y-6.1],[x+21.7,y-14.7]],'#aebbcf',.9);
      for(const dx of [5,11]) line(c,[[x+dx,y-3.8+dx*.38],[x+22+dx,y-12.5+dx*.38]],'#525d74',.5);
    }
    louver(c,-30,-16.5,13,13);
    louver(c,-13,-9.6,12,12);
    block(c,23,1,7,10,7,'#7a7f9b','#535873','#2c405d');
    line(c,[[29,-3],[29,-25],[17,-30]],'#7a7f9b',2);
    line(c,[[19,-29],[19,-22],[17,-20]],ink,.85);
  }
  function fireStation(c) {
    foundation(c);
    // Hose drying tower, two bay doors, and a small pump appliance.
    block(c,10,-10,12,12,45,'#78839c','#536078','#39455f');
    for(let i=0;i<3;i++) facade(c,1,-48+i*10.4,5,4,'#9294ac','#2d5168','#2c405d');
    block(c,10,-55,14,14,2,'#647c96','#526783','#2d5168');
    block(c,-4,0,43,22,22,'#5d6e84','#4a506a','#34415a');
    block(c,-4,-21,45,23,2,'#65748a','#9b6567','#674858');
    louver(c,-32,-18.5,12,13);louver(c,-16,-12.1,12,13);
    for(const [x,y] of [[12,3.3],[29,8.7]]) oval(c,x,y,2.5,3.2,'#173449',ink);
    block(c,21,4,20,8,7.8,'#ad7778','#8e5a62','#603c50');
    facade(c,24,-2.5,5,3.7,'#a6c6d0',darkGlass,'#204258');
    line(c,[[8,-6],[23,-.5]],'#bbbed2',1.3);
    block(c,18,-5,13,3,1.5,'#a7bdcd','#608b9e','#3a637b');
    oval(c,26,-4.6,1.5,1.1,'#9cc7e6',ink,.5);
  }
  function roadRack(c) {
    foundation(c);
    // Vehicle island with painted kerbs, tanker tractor and a swivelling arm.
    block(c,-1,0,57,20,2,'#2d5168','#526783','#3a637b');
    for(const x of [-27,-15,-3,9]) {
      const y=-1+(x+27)*.35;line(c,[[x,y+1],[x+5,y+2.8]],'#bbbed2',1.1);
    }
    for(const [x,y] of [[-26,-5],[-21,-3.3],[13,7],[26,10]]) {
      oval(c,x,y,3.1,3.8,'#173449',ink);
      oval(c,x,y,1.3,1.65,'#4a778d',ink,.45);
    }
    shell(c,-29,-16,38,7.3,steel);
    line(c,[[-27,-15],[8,-3.7]],'#7a7f9b',2.2);
    cylinder(c,-10,-16,2.8,2,teal);
    block(c,21,4,13.4,10,9,'#9294ac','#666e89','#535873');
    facade(c,16,-6.7,7,3.8,'#789eac',darkGlass,'#2d5168');
    line(c,[[21,-14],[21,-36]],steel[0],2.7);
    pipe(c,[[22,-11],[22,-33],[16,-36],[-11,-26],[-11,-19]],2.2);
    block(c,17,-34,19,11,2.1,'#789eac','#4a778d','#3a637b');
  }
  function jetty(c) {
    plate(c,[[-50,-3],[-16,-19],[50,-1],[11,16]],basin(c,-50,-1,97),null);
    for(const [x,y] of [[-32,-1],[19,12],[32,5],[-10,1]]) {
      cylinder(c,x,y,2.5,12,alloy);
      line(c,[[x-5,y+1],[x-1,y+2],[x+3,y+1]],'#4a778d',.75);
    }
    block(c,-3,-7,51,21,4,'#7890a8','#526783','#3b516c');
    for(const x of [-25,-15,-5,5,15]){
      const y=-16+(x+25)*.36; line(c,[[x,y],[x-10,y+4]],'#526783',.6);
    }
    for(const [x,y] of [[-31,-12],[10,4]]) {
      cylinder(c,x,y,3,4,['#21334c','#3b516c','#3b516c','#204258']);
      oval(c,x,y-4,3.7,1.4,'#647c96',ink,.6);
    }
    cylinder(c,4,-10,6,9,teal);
    // Two hinged arms extend across the quay face toward a berth.
    pipe(c,[[4,-19],[4,-33],[-6,-45],[-24,-31],[-30,-33]],3.5,'#7a7f9b');
    pipe(c,[[4,-28],[-6,-39],[-23,-26]],1.5,'#4a778d');
    for(const [x,y] of [[4,-33],[-6,-45],[-24,-31]])oval(c,x,y,2.3,2.5,'#7890a8',ink,.6);
    pipe(c,[[4,-19],[16,-15],[25,-18]],3);
    for(const [x,y] of [[-28,-5],[-11,1],[9,8]])oval(c,x,y,2.1,3.3,'#173449',ink,.6);
  }
  function flare(c) {
    foundation(c,.85);
    // Lattice-supported riser, knockout vessel and a pilot flame above the tip.
    for(const [x,y] of [[-14,0],[12,3],[16,-4]]) {
      line(c,[[x,y],[3+(x>0?1:-1),-70]],'#3a637b',1.7);
    }
    for(let i=0;i<5;i++){
      const y=-3-i*12, w=12-i*1.95;
      line(c,[[2-w,y],[2+w-2,y-12],[2-w+2,y-12],[2+w,y]],'#4a778d',.85);
    }
    pipe(c,[[2,1],[2,-71]],2.8,'#526783');
    cylinder(c,2,-69,2.8,5,['#182943','#535873','#414662','#182943']);
    const light=c.createRadialGradient(2,-79,1,2,-79,11);
    light.addColorStop(0,'rgba(249,164,103,.28)');light.addColorStop(1,'rgba(249,164,103,0)');
    oval(c,2,-79,10.5,10.5,light,null);
    plate(c,[[0,-74],[-1.3,-78],[.3,-80],[-.3,-85],[3.3,-81.6],[5.3,-83],[5.5,-79],[4,-76],[3,-74]],'#d38b57','#a46956',.55);
    plate(c,[[1,-74.7],[1.5,-78.8],[3.1,-77.7],[4,-80],[3.7,-76.4],[2.5,-74.5]],'#fbe5b9',null);
    shell(c,-26,-8,17,4.8,teal);
    pipe(c,[[-8,-3],[2,0],[2,-9]],2.2);
  }
  return {waterworks,clarifier,substation,manifold,gasBank,laboratory,controlRoom,workshop,fireStation,roadRack,jetty,flare};
}
