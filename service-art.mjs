// Service buildings use the same projected ground plane and line weights as the process equipment.
export function servicePainters({foundation, block, cylinder, oval, line, pipe, shell, gauge, ladder, plate, valve, steel, teal, bronze, ink}) {
  const dust = '#b2ae98', rail = '#c9ad73', darkGlass = '#34565a';
  const plinth = (c,x,y,w,d,h=3) => block(c,x,y,w,d,h,'#a2ac9e','#71847b','#576c67');
  function facade(c,x,y,w,h,top,front,right) {
    // A projecting frame on the near wall, sloping to the right in plan.
    plate(c,[[x,y],[x+w,y+w*.4],[x+w,y+w*.4+h],[x,y+h]],front,ink,.65);
    line(c,[[x,y],[x+w,y+w*.4]],top,1);
    line(c,[[x+w,y+w*.4],[x+w,y+w*.4+h]],right,.85);
  }
  function louver(c,x,y,w,h) {
    facade(c,x,y,w,h,'#c7cabc','#717f76','#53645c');
    for(let i=2;i<h;i+=3) line(c,[[x+1,y+i],[x+w-1,y+i+(w-2)*.4]],'#aab4a6',.72);
  }
  function panes(c,x,y,count,w=5,h=6) {
    for(let i=0;i<count;i++){
      const left=x+i*(w+1.6), top=y+(left-x)*.4;
      facade(c,left,top,w,h,'#a4bfbc',darkGlass,'#3b5758');
      line(c,[[left+1,top+1.2],[left+w-1,top+w*.4]],'#91b5b3',.65);
    }
  }

  function waterworks(c) {
    foundation(c);
    // Two open filter cells with separate launders. A covered pumping bay sits behind them.
    block(c,13,-10,25,17,20,'#a8b7ab','#80958b','#5b7772');
    block(c,13,-30,27,19,1.8,'#94aaa2','#73948a','#5b7972');
    panes(c,-5,-30,3,4.2,5);
    for(const [x,y] of [[-21,-1],[11,8]]) {
      block(c,x,y,27,17,9,'#b4bbab','#8b9b8e','#5e7770');
      plate(c,[[x-18,y-9],[x-5,y-14.2],[x+17,y-5.8],[x+4,y-.6]],'#5b9e9c','#657d71');
      for(const k of [0,5,10]) line(c,[[x-11+k,y-9+k*.4],[x-3+k,y-6+k*.4]],'#a6cebd',.75);
      line(c,[[x-7,y-14],[x+13,y-6]],'#d2d2b7',1.2);
    }
    pipe(c,[[-37,-2],[-39,-3],[-39,-13],[-31,-16]],2.8,'#859e8c');
    gauge(c,-35,-16,1.9);
  }
  function clarifier(c) {
    foundation(c);
    cylinder(c,-3,0,29,9,['#81928a','#bac2ad','#a4b09f','#83968c'],.36);
    oval(c,-3,-9,26.8,8.9,'#759590','#607971');
    oval(c,-3,-9,22.5,6.6,null,'#9bafa2',.7);
    cylinder(c,-3,-8,2.7,6,teal);
    // Rotating scraper bridge, outer drive wheel and central slewing drive.
    plate(c,[[-28,-15],[-25,-16], [20,-5],[17,-3.6]],'#b2b49d');
    for(let i=0;i<6;i++) {
      const x=-26+i*8,y=-15+i*1.9;
      line(c,[[x,y],[x,y-3.1]],rail,.85);
    }
    line(c,[[-26,-18],[15,-8.2]],rail,1);
    oval(c,16,-4,1.5,2.2,'#445653',ink,.65);
    cylinder(c,-3,-13.6,2.3,2,bronze);
    block(c,31,-3,8,7,8,'#b5b6a0','#82998b','#70867c');
    pipe(c,[[-27,-5],[-34,-3],[-38,-5]],3.3);
  }
  function substation(c) {
    foundation(c);
    // Incoming busbars on a braced portal at the far side.
    for(const x of [-25,12]) {
      const y=-9+(x+25)*.36;
      line(c,[[x-3,y],[x-1.5,y-39],[x+1.5,y-39],[x+3,y]],'#81928a',1.3);
      for(let j=0;j<3;j++) line(c,[[x-2,y-3-j*10],[x+1.7,y-12-j*10]],'#9aa79d',.8);
    }
    line(c,[[-29,-49],[16,-32],[-29,-44], [16,-27]],'#adbaaf',1.1);
    for(const x of [-22,-13,-4]) {
      const y=-47+(x+22)*.39;
      for(let j=0;j<3;j++) oval(c,x,y+j*1.8,2,.75,'#ba9b82',ink,.4);
      line(c,[[x,y+5],[x+1,y+10],[x+5,y+15]],ink,.8);
    }
    plinth(c,3,-2,32,20);
    block(c,3,-6,25,15,20,'#a1aca2','#85968b','#617a72');
    for(let i=0;i<8;i++){
      const x=-16+i*2.7,y=-21+i*1.08;
      block(c,x,y+11,1.2,4,10,'#b8c5b6','#83988b','#47625c');
    }
    for(const [x,y] of [[-3,-26],[4,-23.4],[11,-21]]) {
      cylinder(c,x,y,1.75,7,bronze);
      for(const j of [2,4,6]) oval(c,x,y-j,2.45,.85,dust,ink,.45);
      line(c,[[x,y-7],[x-5,y-13],[x-7,y-13.8]],ink,.9);
    }
    shell(c,11,-27,13,3.8,teal);
  }
  function manifold(c) {
    foundation(c);
    // Independently valved branch lines tie the two cross-headers together.
    pipe(c,[[-43,-10],[-18,-20],[32,-2]],4.6,'#a7b3a5');
    for(let i=0;i<4;i++) {
      const x=-26+i*15,y=-16+i*5.2;
      plinth(c,x+1,y+9,5,6,2.6);
      pipe(c,[[x,y],[x,y-9],[x+6,y-11],[x+7,y-11],[x+7,y+1],[x-7,y+6.6]],3.7,
        i%2?'#b8a47f':'#8fa6a0');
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
      cylinder(c,x,y-29,1.7,4.6,bronze);
      line(c,[[x-2,y-34],[x+2,y-33]],rail,1);
      pipe(c,[[x,y-33],[x+1,y-36],[x+5,y-37]],1.2);
    }
    pipe(c,[[-27,-41],[4,-30],[20,-36]],2.2);
    block(c,28,-1,8,10,9,'#adbaa7','#8d9f92','#60766f');
    gauge(c,27,-16,2.7);
  }
  function laboratory(c) {
    foundation(c);
    // A light two-storey laboratory wing with individual roof extract ducts.
    block(c,-4,-1,43,23,27,'#c1c4ad','#a8b09d','#788b80');
    block(c,-4,-28,45,24,1.7,'#bdc9bc','#829d92','#748e83');
    panes(c,-33,-25,5,5,5.3);
    panes(c,-32,-16,4,5,4.7);
    for(const [x,y] of [[-17,-34],[-6,-30],[6,-26]]){
      cylinder(c,x,y,2.4,8.3,steel);
      oval(c,x,y-8.8,3.4,1.2,'#b7bda9',ink,.6);
    }
    block(c,23,2,11,12,11,'#a3b3a5','#88998b','#667e73');
    facade(c,14,-8,6,8,'#aec1b6','#4f7673',ink);
    pipe(c,[[27,-13],[27,-19],[20,-22]],1.8);
  }
  function controlRoom(c) {
    foundation(c);
    block(c,-4,-1,44,25,17,'#a6b1a2','#778c83','#596f69');
    block(c,-4,-16,46,27,10,'#aabbb0','#668985','#527573');
    // Continuous corner glazing and pale aluminium mullions identify the operations room.
    const wrap=[[-38,-25], [5,-8.3],[30,-18.5]];
    line(c,wrap,darkGlass,6);
    line(c,wrap.map(([x,y])=>[x,y-1.8]),'#9ebaba',.75);
    for(let i=0;i<7;i++){
      const x=-36+i*6,y=-24+(x+36)*.38;
      line(c,[[x,y-2.8],[x,y+2.7]],'#d2d3bb',.75);
    }
    for(let i=0;i<4;i++)line(c,[[7+i*6,-11.8-i*2.4],[7+i*6,-6.5-i*2.4]],'#c5ccb5',.75);
    block(c,-4,-26,49,29,1.8,'#a9b5a8','#8e9e92','#768c83');
    block(c,-13,-31,12,6,4,'#bec3b3','#9ba89b','#7c9285');
    line(c,[[10,-27],[10,-49]],steel[2],1.3);
    for(const j of [0,4]) line(c,[[6,-44-j],[15,-41-j]],'#9eafa5',.85);
    facade(c,-29,-14.5,7,8,'#a5b7a5','#4a6966','#435955');
  }
  function workshop(c) {
    foundation(c);
    block(c,-2,0,46,24,20,'#a1a696','#927e65','#6e6c5a');
    // Three saw-tooth roof monitors share the longitudinal truss.
    for(let i=0;i<3;i++) {
      const x=-36+i*15.3,y=-23+i*6.1;
      plate(c,[[x,y],[x+22,y-8.8],[x+37.3,y-2.7],[x+15.3,y+6.1]],'#9aa59a');
      plate(c,[[x,y],[x+22,y-8.8],[x+22,y-15],[x,y-6.2]],'#7c9a95');
      plate(c,[[x,y-6.2],[x+22,y-15],[x+37.3,y-2.7],[x+15.3,y+6.1]],'#b6b9a2');
    }
    louver(c,-30,-16.5,13,13);
    louver(c,-13,-9.6,12,12);
    block(c,23,1,7,10,7,'#b6a17b','#90795e','#746b57');
    line(c,[[29,-3],[29,-25],[17,-30]],'#c6a262',2);
    line(c,[[19,-29],[19,-22],[17,-20]],ink,.85);
  }
  function fireStation(c) {
    foundation(c);
    // Hose drying tower, two bay doors, and a small pump appliance.
    block(c,10,-10,12,12,45,'#c9b8a0','#aa9680','#8c816d');
    for(let i=0;i<3;i++) facade(c,1,-48+i*10.4,5,4,'#b6aa94','#65766a','#716f60');
    block(c,10,-55,14,14,2,'#9ba493','#7b8d7b','#61756c');
    block(c,-4,0,43,22,22,'#acb19e','#9f8871','#7a7564');
    block(c,-4,-21,45,23,2,'#b8ac93','#a26a51','#825542');
    louver(c,-32,-18.5,12,13);louver(c,-16,-12.1,12,13);
    for(const [x,y] of [[12,3.3],[29,8.7]]) oval(c,x,y,2.5,3.2,'#384a46',ink);
    block(c,21,4,20,8,7.8,'#c28768','#b26952','#965843');
    facade(c,24,-2.5,5,3.7,'#b8c8bc',darkGlass,'#4c635b');
    line(c,[[8,-6],[23,-.5]],'#d9c4a0',1.3);
    block(c,18,-5,13,3,1.5,'#c1c6b7','#8e9f91','#6b7e71');
    oval(c,26,-4.6,1.5,1.1,'#93b7b3',ink,.5);
  }
  function roadRack(c) {
    foundation(c);
    // Vehicle island with painted kerbs, tanker tractor and a swivelling arm.
    block(c,-1,0,57,20,2,'#67716c','#889082','#737e74');
    for(const x of [-27,-15,-3,9]) {
      const y=-1+(x+27)*.35;line(c,[[x,y+1],[x+5,y+2.8]],'#d2c49a',1.1);
    }
    for(const [x,y] of [[-26,-5],[-21,-3.3],[13,7],[26,10]]) {
      oval(c,x,y,3.1,3.8,'#374843',ink);
      oval(c,x,y,1.3,1.65,'#8a9b8c',ink,.45);
    }
    shell(c,-29,-16,38,7.3,steel);
    line(c,[[-27,-15],[8,-3.7]],'#b99366',2.2);
    cylinder(c,-10,-16,2.8,2,teal);
    block(c,21,4,13.4,10,9,'#cab181','#b08f64','#977e58');
    facade(c,16,-6.7,7,3.8,'#a2b8a6',darkGlass,'#56716a');
    line(c,[[21,-14],[21,-36]],steel[0],2.7);
    pipe(c,[[22,-11],[22,-33],[16,-36],[-11,-26],[-11,-19]],2.2);
    block(c,17,-34,19,11,2.1,'#9fb5a7','#758f80','#617e71');
  }
  function jetty(c) {
    plate(c,[[-50,-3],[-16,-19],[50,-1],[11,16]],'#456d72',null);
    for(const [x,y] of [[-32,-1],[19,12],[32,5],[-10,1]]) {
      cylinder(c,x,y,2.5,12,bronze);
      line(c,[[x-5,y+1],[x-1,y+2],[x+3,y+1]],'#739398',.75);
    }
    block(c,-3,-7,51,21,4,'#aea899','#8d8a76','#757d70');
    for(const x of [-25,-15,-5,5,15]){
      const y=-16+(x+25)*.36; line(c,[[x,y],[x-10,y+4]],'#8b8d7a',.6);
    }
    for(const [x,y] of [[-31,-12],[10,4]]) {
      cylinder(c,x,y,3,4,['#505951','#7c8576','#6e796b','#525c53']);
      oval(c,x,y-4,3.7,1.4,'#9da390',ink,.6);
    }
    cylinder(c,4,-10,6,9,teal);
    // Two hinged arms extend across the quay face toward a berth.
    pipe(c,[[4,-19],[4,-33],[-6,-45],[-24,-31],[-30,-33]],3.5,'#b79b69');
    pipe(c,[[4,-28],[-6,-39],[-23,-26]],1.5,'#829c8c');
    for(const [x,y] of [[4,-33],[-6,-45],[-24,-31]])oval(c,x,y,2.3,2.5,'#b8b195',ink,.6);
    pipe(c,[[4,-19],[16,-15],[25,-18]],3);
    for(const [x,y] of [[-28,-5],[-11,1],[9,8]])oval(c,x,y,2.1,3.3,'#334c4c',ink,.6);
  }
  function flare(c) {
    foundation(c,.85);
    // Lattice-supported riser, knockout vessel and a pilot flame above the tip.
    for(const [x,y] of [[-14,0],[12,3],[16,-4]]) {
      line(c,[[x,y],[3+(x>0?1:-1),-70]],'#71847c',1.7);
    }
    for(let i=0;i<5;i++){
      const y=-3-i*12, w=12-i*1.95;
      line(c,[[2-w,y],[2+w-2,y-12],[2-w+2,y-12],[2+w,y]],'#87998c',.85);
    }
    pipe(c,[[2,1],[2,-71]],2.8,'#8f9180');
    cylinder(c,2,-69,2.8,5,['#544e43','#89765c','#72634e','#534e42']);
    plate(c,[[0,-74],[-1.3,-78],[.3,-80],[-.3,-85],[3.3,-81.6],[5.3,-83],[5.5,-79],[4,-76],[3,-74]],'#d99965','#ae7d57',.55);
    plate(c,[[1,-74.7],[1.5,-78.8],[3.1,-77.7],[4,-80],[3.7,-76.4],[2.5,-74.5]],'#edc78d',null);
    shell(c,-26,-8,17,4.8,teal);
    pipe(c,[[-8,-3],[2,0],[2,-9]],2.2);
  }
  return {waterworks,clarifier,substation,manifold,gasBank,laboratory,controlRoom,workshop,fireStation,roadRack,jetty,flare};
}
