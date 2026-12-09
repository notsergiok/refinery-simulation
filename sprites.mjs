import {servicePainters} from './service-art.mjs';

// Orthographic illustrations in world units. The scene caches each finished sprite.
const ink = '#263436';
const steel = ['#647b7a', '#b6c4b8', '#849a94', '#536b6b'];
const teal = ['#346467', '#8cae9c', '#56877f', '#3d6c6d'];
const bronze = ['#856347', '#ceaf81', '#aa8c66', '#80674f'];

function path(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
}

function plate(ctx, points, color, outline = ink, width = 0.9) {
  path(ctx, points);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function line(ctx, points, color, width = 1) {
  path(ctx, points);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function oval(ctx, x, y, rx, ry, fill, outline, width = 0.9) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

// w and d are projected side lengths in the isometric ground plane.
function block(ctx, x, y, w, d, h, top, front, right) {
  const corner = (a, b, z) => [x + a - b, y + (a + b) * 0.40 - z];
  const n = corner(-w / 2, -d / 2, h);
  const e = corner(w / 2, -d / 2, h);
  const s = corner(w / 2, d / 2, h);
  const west = corner(-w / 2, d / 2, h);
  const down = ([px, py]) => [px, py + h];
  plate(ctx, [west, s, down(s), down(west)], front);
  plate(ctx, [s, e, down(e), down(s)], right);
  plate(ctx, [n, e, s, west], top);
}

function pipe(ctx, points, width = 3.5, color = '#b7b9a2') {
  line(ctx, points, ink, width + 1.6);
  line(ctx, points, color, width);
  line(ctx, points.map(([x, y]) => [x - 0.35, y - 0.55]), '#d4cbb2', 0.65);
}

function cylinder(ctx, x, base, radius, height, palette = steel, squash = 0.33) {
  const roof = base - height;
  const ry = radius * squash;
  const grad = ctx.createLinearGradient(x - radius, 0, x + radius, 0);
  [0, 0.26, 0.62, 1].forEach((stop, i) => grad.addColorStop(stop, palette[i]));
  ctx.beginPath();
  ctx.moveTo(x - radius, roof);
  ctx.lineTo(x - radius, base);
  ctx.ellipse(x, base, radius, ry, 0, Math.PI, 0, true);
  ctx.lineTo(x + radius, roof);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.95;
  ctx.stroke();
  if (radius >= 8 && height >= 14) {
    for (const fraction of [-.6,.6]) {
      const px=x+radius*fraction, curve=ry*Math.sqrt(1-fraction*fraction);
      line(ctx,[[px,roof+curve],[px,base+curve]],'rgba(40,58,56,.24)',.55);
    }
    band(ctx,x,base-.85,radius,'rgba(39,58,54,.48)',1);
  }
  oval(ctx, x, roof, radius, ry, palette[1], ink);
}

function band(ctx, x, y, radius, color, width = 1) {
  ctx.beginPath();
  ctx.ellipse(x, y, radius, radius * 0.33, 0, 0, Math.PI);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function ladder(ctx, x, y1, y2, width = 4) {
  for (let y = y1 + 1; y < y2; y += 3.8) {
    line(ctx, [[x, y], [x + width, y + 0.6]], '#d7bd85', 0.85);
  }
  for (const pos of [x, x + width]) {
    line(ctx, [[pos, y1], [pos, y2]], '#584e3d', 1.6);
    line(ctx, [[pos - 0.35, y1], [pos - 0.35, y2]], '#ddc18e', 0.8);
  }
}

function foundation(ctx, size = 1) {
  ctx.save();
  ctx.scale(size, 1);
  // Shallow beveled pad with expansion joints and embedded base plates.
  plate(ctx, [[-51,-4],[-14,-19],[51,0],[16,16]], '#1a292b', null);
  plate(ctx, [[-52,-5],[-14,-21],[48,-2],[48,1],[9,16],[-52,-2]], '#4e6060');
  plate(ctx, [[-52,-5],[-14,-21],[48,-2],[9,13]], '#78857b');
  line(ctx, [[-51,-5],[9,13],[47,-2]], '#a2a795', 0.8);
  for (const x of [-35, -12, 12]) {
    line(ctx, [[x + 24,-17 + (x + 35) * 0.29],[x - 12,-3 + (x + 35) * 0.29]], '#596c65', 0.65);
  }
  ctx.restore();
}

function column(ctx) {
  foundation(ctx);
  // Auxiliary reflux drum and the elevated return line sit behind the main column.
  cylinder(ctx,-24,-4,7,26,teal);
  band(ctx,-24,-14,7,'#3f6861');
  pipe(ctx,[[-24,-30],[-24,-39],[-18,-42],[-14,-41]],2.8);
  block(ctx,1,-1,22,18,4,'#89998a','#566960','#475957');
  cylinder(ctx,2,-4,13,66,steel);
  oval(ctx,2,-70,13,5,'#c7cdbc',ink);
  cylinder(ctx,2,-70,4.3,4,steel);
  pipe(ctx,[[2,-75],[2,-81],[7,-83],[14,-81],[14,-62],[19,-59]],2.4,'#a9b8a7');
  for (const y of [-60,-52,-42,-34,-23,-13]) {
    band(ctx,2,y,13,'#617672',0.8);
  }
  for (const y of [-56, -28]) {
    // Circular service landings and front railings.
    cylinder(ctx,2,y,16,1.8,teal);
    for (const dx of [-16,-9,3,14,16]) {
      const curve = 4.7 * Math.sqrt(1 - (dx / 16) ** 2);
      line(ctx,[[2+dx,y+curve],[2+dx,y+curve-5]],'#8f865f',1.15);
    }
    band(ctx,2,y-5,16,'#c4ac75',1.2);
  }
  ladder(ctx,8,-70,-5);
  pipe(ctx,[[-10,-48],[-16,-47],[-16,-14],[-22,-12]],2.2);
  cylinder(ctx,27,1,6,10,bronze);
  pipe(ctx,[[26,-10],[24,-14],[17,-16]],2.1);
}

function cracker(ctx) {
  foundation(ctx);
  // Refractory furnace and striped exhaust chimneys.
  for (const [x, y, height] of [[-16,-11,53],[1,-16,48]]) {
    cylinder(ctx,x,y,4.2,height,bronze);
    for (const offset of [2,8]) {
      cylinder(ctx,x,y-height+offset+2,4.3,2.6,steel);
    }
    oval(ctx,x,y-height,4,1.4,'#48534d',ink);
  }
  block(ctx,-1,-2,32,25,26,'#bcac87','#a58965','#776d55');
  for (let i=0; i<5; i++) {
    const x = -24 + i * 5.3;
    const y = -25 + i * 2.12;
    plate(ctx,[[x,y],[x+3.1,y+1.24],[x+3.1,y+10.2],[x,y+9]],'#5a6254');
    line(ctx,[[x+1,y+1.9],[x+1,y+6.6]],'#d6ac6c',0.9);
  }
  line(ctx,[[-29,-21],[4,-8],[27,-17]], '#d6bb86',1.25);
  ladder(ctx,6,-23,-2,3.8);
  cylinder(ctx,27,-4,7,34,teal);
  for (const y of [-30,-19,-9]) band(ctx,27,y,7,'#c5c6a9',1.2);
  pipe(ctx,[[27,-39],[27,-46],[21,-48],[14,-45],[14,-28]],3.2);
  pipe(ctx,[[-31,-1],[-36,-3],[-36,-11],[-28,-14]],3.4);
  pipe(ctx,[[31,-12],[38,-14],[42,-12],[42,-2]],2.6);
  line(ctx,[[-23,-28],[-1,-37],[19,-29]],'#cbbd91',1);
}

function tank(ctx) {
  foundation(ctx);
  cylinder(ctx,-2,-4,26,31,steel);
  for (const y of [-28,-18,-9]) band(ctx,-2,y,26,'#5e7471',0.9);
  band(ctx,-2,-21,26,'#557976',3.1);
  for (const dx of [-20,-5,13,22]) {
    const dy = 8.58 * Math.sqrt(1 - (dx / 26) ** 2);
    line(ctx,[[-2+dx,-35+dy],[-2+dx,-4+dy]],'#71847e',0.6);
  }
  oval(ctx,-2,-35,26,8.6,'#aebdad',ink);
  for (const angle of [0.35,1.1,2.1,3.15,4.1,5.25]) {
    line(ctx,[[-2,-37],[-2+25*Math.cos(angle),-35+8*Math.sin(angle)]],'#899d8e',0.85);
  }
  cylinder(ctx,-2,-36,3.4,2.4,teal);
  cylinder(ctx,7,-38.5,1.6,3,steel);
  // Narrow roof walkway and the handrails at its access ladder.
  plate(ctx,[[10,-31],[15,-32.6],[23,-29.4],[19,-27.8]],'#789088');
  for (const x of [13,20]) line(ctx,[[x,-30],[x,-35]],'#a18d60',1.2);
  line(ctx,[[13,-35],[20,-32.3]],'#c6b48c',1.1);
  ladder(ctx,18,-32,-3,4);
  pipe(ctx,[[21,-8],[32,-4],[38,-7],[44,-5]],3.6);
  oval(ctx,32,-8,2.6,1.3,'#c59e68',ink);
}

function market(ctx) {
  foundation(ctx);
  // Road tanker on a loading island with articulated overhead loading arm.
  for (const [x,y] of [[-27,-14],[20,-12],[-15,-4]]) {
    line(ctx,[[x,y],[x,y-33]],ink,3.8);
    line(ctx,[[x,y],[x,y-33]],'#91a39a',2.4);
  }
  block(ctx,-4,-38,37,17,3,'#7c9690','#506e6b','#425d5c');
  for (let k=0;k<6;k++) {
    const x=-19+k*5;
    const y=-47+k*2;
    line(ctx,[[x,y],[x-11,y+4.4]],'#a5b3a5',0.8);
  }
  pipe(ctx,[[-24,-12],[-24,-29],[-18,-32],[1,-24],[1,-19]],2.5);
  block(ctx,5,1,37,12,4,'#566866','#3c504e','#324644');
  for (const [x,y] of [[-12,-1],[-6,1],[21,7]]) {
    oval(ctx,x,y,3.2,4.1,'#324443',ink);
    oval(ctx,x,y,1.4,2,'#90a095',ink,0.65);
  }
  plate(ctx,[[-17,-10],[-17,-19],[-11,-22],[12,-13],[14,-8],[12,-2],[7,0],[-13,-7]], '#99aca2');
  oval(ctx,11,-7,4.6,6.6,'#77908a',ink);
  for (const x of [-13,-3,6]) {
    const y = -19+(x+13)*0.39;
    line(ctx,[[x,y],[x-2,y+2],[x-2,y+10]],'#617f7b',1.25);
  }
  line(ctx,[[-14,-18],[8,-9.6]],'#d1d1b9',1.3);
  block(ctx,22,4,10,12,9,'#be9e72','#ae8b61','#8f795a');
  plate(ctx,[[18,-9],[24,-7],[26,-3],[18,-5]],'#45656a');
  line(ctx,[[25,0],[31,-2]],'#c7b38c',1.4);
}

function gauge(ctx, x, y, radius = 3.2) {
  line(ctx,[[x,y],[x,y+radius+2]],ink,1.8);
  oval(ctx,x,y,radius,radius,'#dedac1',ink);
  line(ctx,[[x-0.8,y+1],[x+1,y-1.6]],'#805647',0.95);
}

function valve(ctx, x, y) {
  cylinder(ctx,x,y,3.8,4,bronze);
  line(ctx,[[x,y-4],[x,y-9]],'#574f3f',1.8);
  oval(ctx,x,y-9,3.9,1.5,null,'#ba7756',1.5);
}

// Horizontal pressure shell, projected along the long axis. The near head
// and saddle mounts give pressure equipment a different outline from tanks.
function shell(ctx, x, y, length, radius, palette = steel) {
  const endX = x + length;
  const endY = y + length * 0.32;
  const headWidth = radius * 0.49;
  const grad = ctx.createLinearGradient(x,y-radius,x-radius*0.55,y+radius);
  [0,0.22,0.64,1].forEach((stop,i) => grad.addColorStop(stop,palette[i]));
  oval(ctx,x,y,headWidth,radius,palette[0],ink);
  plate(ctx,[[x,y-radius],[endX,endY-radius],[endX,endY+radius],[x,y+radius]],grad);
  oval(ctx,endX,endY,headWidth,radius,palette[2],ink);
  if (radius >= 7) {
    const rx=headWidth*.82, ry=radius*.82;
    oval(ctx,endX,endY,rx,ry,null,palette[0],.65);
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4;
      oval(ctx,endX+rx*Math.cos(a),endY+ry*Math.sin(a),.52,.62,palette[1],null);
    }
  }
  line(ctx,[[x+2,y-radius*.77],[endX-1,endY-radius*.77]],palette[1],1.3);
}

function feet(ctx, x, y, length) {
  for (const t of [0.2,0.8]) {
    const offset = length*t;
    block(ctx,x+offset,y+offset*.32,7,13,6,'#81928a','#62726c','#465c59');
  }
}

function source(ctx) {
  foundation(ctx);
  // Two parallel metering runs between header manifolds at the refinery gate.
  block(ctx,-18,-5,15,12,23,'#9baba0','#738b82','#526969');
  plate(ctx,[[-31,-29],[-17,-24],[-17,-17],[-31,-22]],'#344f53');
  gauge(ctx,-24,-23,2);
  for (const y of [-20,-8]) {
    pipe(ctx,[[-42,y],[-34,y-4],[5,y+7],[19,y+1]],4.8, '#b6a281');
    valve(ctx,-9,y+3);
    oval(ctx,4,y+6,3.8,4.7,'#829a89',ink);
  }
  pipe(ctx,[[-40,-20],[-44,-18],[-44,-7],[-40,-6]],4.8);
  pipe(ctx,[[19,-19],[26,-16],[26,-7],[19,-5]],4.5);
  cylinder(ctx,30,-1,7,23,teal);
  gauge(ctx,30,-28);
}

function pump(ctx) {
  foundation(ctx,0.86);
  block(ctx,-1,-1,45,17,4,'#929d8d','#66766d','#475d59');
  // Electric motor, ribbed cooling jacket, coupling and volute pump body.
  shell(ctx,-26,-19,21,8.4,teal);
  for (let k=1; k<=5; k++) {
    const x=-26+k*3;
    const y=-19+k*.96;
    line(ctx,[[x-1.2,y-6],[x-3,y-2],[x-3,y+4.4]],'#365e5b',1.1);
  }
  block(ctx,-15,-24,8,7,3,'#9cae98','#507f74','#54776e');
  shell(ctx,-3,-12,9,3.5,bronze);
  cylinder(ctx,15,-5,6.6,14,teal);
  oval(ctx,14,-14,9.3,10.6,'#679489',ink);
  oval(ctx,14,-14,5.8,6.8,'#94afa0',ink);
  pipe(ctx,[[16,-14],[24,-10],[34,-14]],3.9);
  pipe(ctx,[[11,-22],[11,-30],[20,-34],[30,-31]],3.8);
  gauge(ctx,20,-38);
}

function exchanger(ctx) {
  foundation(ctx);
  feet(ctx,-28,-4,52);
  // Flanged tube-sheet ends, pass partitions and shell-side nozzles.
  shell(ctx,-28,-21,49,9.8,steel);
  for (const t of [0.09,0.84,0.96]) {
    const x=-28+49*t, y=-21+49*.32*t;
    line(ctx,[[x,y-9.6],[x-2.4,y-8],[x-3.8,y-3],[x-3.6,y+5],[x-1,y+9.4]],'#6c827d',1.7);
  }
  oval(ctx,22,-5.2,4.1,8,'#a8b7ab',ink);
  line(ctx,[[19,-5],[25,-4]],'#73897f',0.85);
  cylinder(ctx,-15,-26,3.2,8,bronze);
  pipe(ctx,[[-15,-34],[-21,-37],[-31,-33]],3.4);
  pipe(ctx,[[12,-14],[12,-22],[21,-25],[28,-23]],3.2);
}

function vessel(ctx) {
  foundation(ctx);
  feet(ctx,-24,-2,46);
  shell(ctx,-24,-22,46,12,teal);
  for (const x of [-18,9]) {
    const y=-22+(x+24)*.32;
    line(ctx,[[x,y-12],[x-3.8,y-9],[x-5,y-3],[x-4,y+7],[x,y+11.5]],'#98aea1',1.2);
  }
  cylinder(ctx,-4,-27,4.2,6,steel);
  pipe(ctx,[[-4,-33],[-4,-41],[4,-44],[12,-41]],2.8);
  pipe(ctx,[[22,-8],[31,-5],[38,-8],[38,-14]],3.7);
  gauge(ctx,8,-33);
}

function separator(ctx) {
  foundation(ctx,0.88);
  block(ctx,-2,-1,20,19,4,'#8e9b90','#667970','#4a605d');
  cylinder(ctx,-3,-6,12.5,39,teal);
  oval(ctx,-3,-45,12.5,4.6,'#bbccbb',ink);
  cylinder(ctx,-3,-46,3,5,steel);
  pipe(ctx,[[-3,-51],[-3,-56],[3,-58],[11,-55]],3.3);
  band(ctx,-3,-31,12.5,'#879c8f',1.4);
  band(ctx,-3,-17,12.5,'#879c8f',1.4);
  gauge(ctx,11,-36);
  ladder(ctx,1,-45,-6);
  pipe(ctx,[[-13,-30],[-24,-33],[-32,-30]],3.8);
  pipe(ctx,[[7,-9],[16,-6],[27,-10]],3.7);
}

function fan(ctx,x,y) {
  oval(ctx,x,y,10.4,5,'#526765','#2f4546');
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(1,0.47);
  for (let i=0;i<5;i++) {
    ctx.rotate(Math.PI*2/5);
    plate(ctx,[[1,-1],[4,-2],[8.6,0.4],[8.5,3],[5,4.6],[2,2]],'#a1b5a7',null);
  }
  ctx.restore();
  oval(ctx,x,y,1.9,1.1,'#c7c9ae',ink,0.55);
  oval(ctx,x,y,9.3,4.45,null,'#829489',0.7);
}

function cooler(ctx) {
  foundation(ctx);
  for (const [x,y] of [[-32,-6],[-8,-16],[9,9],[32,-2]]) {
    line(ctx,[[x,y],[x,y-20]],'#405855',3.3);
    line(ctx,[[x-0.5,y],[x-0.5,y-20]],'#92a393',1);
  }
  line(ctx,[[-32,-26],[9,9],[-6,-19]],'#728a7c',1.5);
  block(ctx,0,-18,42,29,6,'#95a79c','#72877f','#506864');
  for (let x=0;x<8;x++) {
    line(ctx,[[-32+x*5,-20+x*2],[-32+x*5,-24+x*2]],'#354e50',1.3);
  }
  fan(ctx,-12,-29);
  fan(ctx,10,-20);
  pipe(ctx,[[-33,-18],[-40,-15],[-40,-6]],2.8);
  pipe(ctx,[[31,-16],[38,-13],[38,-3]],2.8);
}

function compressor(ctx) {
  foundation(ctx);
  block(ctx,0,-1,40,22,4,'#89998c','#60766d','#455c58');
  shell(ctx,-24,-16,16,8,steel);
  block(ctx,3,-3,19,16,14,'#8da799','#67897c','#41695f');
  for (const [x,y] of [[-3,-19],[13,-13]]) {
    cylinder(ctx,x,y,6,15,teal);
    for (const z of [4,8,12]) band(ctx,x,y-z,6,'#345e59',1.25);
    pipe(ctx,[[x,y-16],[x,y-22],[x+5,y-24],[x+12,y-21]],2.8);
  }
  shell(ctx,16,-7,15,6.7,bronze);
  gauge(ctx,27,-24);
  pipe(ctx,[[23,-12],[23,-20],[32,-24],[40,-21]],3);
}

function sphere(ctx) {
  foundation(ctx);
  // Pressurised LPG sphere, braced legs and a roof access stair.
  for (const [x,y] of [[-17,-5],[-10,1],[9,3],[15,-4]]) {
    line(ctx,[[x,y],[x,y-21]],'#445c58',3.2);
    line(ctx,[[x,y-1],[x,y-20]],'#a1aca0',1.05);
  }
  line(ctx,[[-17,-3],[9,-19],[9,2],[-10,-17]],'#a1aa94',1.1);
  const grad=ctx.createRadialGradient(-12,-44,1,-4,-34,29);
  grad.addColorStop(0,'#e1ddc2');
  grad.addColorStop(.52,'#b8c2ad');
  grad.addColorStop(1,'#658477');
  oval(ctx,-2,-30,22,22,grad,ink,1.15);
  for (const offset of [-9,7]) band(ctx,-2,-30+offset,Math.sqrt(22**2-offset**2),'#869b8a',0.9);
  cylinder(ctx,-2,-52,3.8,3,teal);
  pipe(ctx,[[-3,-55],[-3,-59],[4,-62],[11,-59]],2.7);
  ladder(ctx,15,-43,-6,3.2);
  pipe(ctx,[[-4,-9],[-4,-4],[-14,0],[-23,-3]],3.0);
}

function reactor(ctx) {
  foundation(ctx);
  // Tall fixed-bed pressure vessel with domed ends and an insulated feed loop.
  block(ctx,-1,-1,19,20,4,'#8d9b8e','#66766c','#495e59');
  cylinder(ctx,-5,-5,10,9,teal);
  cylinder(ctx,-5,-13,15,40,bronze);
  oval(ctx,-5,-53,15,5.6,'#c4b38f',ink);
  cylinder(ctx,-5,-55,4,4,steel);
  for (const y of [-46,-31,-17]) band(ctx,-5,y,15,'#796f56',1.15);
  ladder(ctx,2,-52,-8,3.5);
  pipe(ctx,[[-5,-59],[-5,-66],[1,-69],[20,-62],[20,-12],[30,-8]],3.7);
  cylinder(ctx,-26,-3,5,14,teal);
  pipe(ctx,[[-26,-17],[-26,-22],[-19,-25]],2.6);
}

function railRack(ctx, service = 'light') {
  foundation(ctx);
  // Sleepers, separate rails, wheelsets and a loading platform with a swivelling arm.
  for(let x=-38;x<33;x+=6.8){
    const y=(x+38)*.30-15;
    line(ctx,[[x+4.4,y-1.6],[x-8.8,y+5]],'#5f6559',2.2);
  }
  for (const y of [-8,1]) {
    line(ctx,[[-41,y-8],[35,y+15]],'#3c4b49',2);
    line(ctx,[[-41,y-8.5],[35,y+14.5]],'#c4c6b8',0.8);
  }
  for (const x of [-22,-15,14,21]) {
    const y=(x+22)*.30-8;
    oval(ctx,x,y,3.35,4.1,'#314643',ink);
    oval(ctx,x,y,1.4,1.8,'#939c8a',ink,0.6);
  }
  if (service === 'lpg') {
    shell(ctx,-24,-22,48,10.6,['#8b9b95','#d4d7c6','#b0c1b6','#87998e']);
    line(ctx,[[-25,-22],[23,-7]],'#bc795d',2.2);
  } else {
    shell(ctx,-24,-22,48,9.3,service === 'hot' ? bronze : steel);
  }
  cylinder(ctx,1,-24,3.8,3,teal);
  ladder(ctx,0,-25,-7,3.1);
  block(ctx,-22,-12,10,19,3,'#c1ad83','#8b876f','#645f50');
  pipe(ctx,[[-25,-9],[-25,-34],[-19,-37],[1,-30],[1,-27]],2.7);
  line(ctx,[[-30,-17],[-30,-24],[-16,-19],[-16,-12]],'#c1af83',1.4);
  if (service === 'lpg') {
    // Sealed liquid arm, vapour return arm and dome-protected fittings.
    cylinder(ctx,2,-23.6,4.2,3.8,teal);
    pipe(ctx,[[-33,-12],[-33,-39],[-23,-43],[5,-34],[5,-28]],2.2);
    gauge(ctx,-27,-46,2.4);
    valve(ctx,-32,-21);
  }
  if (service === 'hot') {
    for (const x of [-18,-5,9,20]) {
      const y=-22+(x+24)*0.32;
      line(ctx,[[x,y-9.2],[x-3,y-7],[x-4,y],[x-2,y+7.8]],'#73624e',1.2);
    }
    // Insulated steam supply and condensate return along the front of the rack.
    pipe(ctx,[[-39,-3],[-33,-4],[7,9],[17,5],[17,-2]],2.7,'#b59261');
    pipe(ctx,[[-37,-1],[-32,-2],[6,10],[13,7]],1.8);
    valve(ctx,-33,-2);
  }
}


function crudeTank(ctx) {
  tank(ctx);
  // Sunken floating roof, rim seal and a hinged gauging walkway.
  oval(ctx,-2,-35,24.8,7.8,'#889a8e','#5c736b');
  oval(ctx,-2,-34.5,23,6.8,'#9baba0','#738b7f');
  for (const x of [-16,-3,10]) {
    const y = -34.5+(x+3)*0.18;
    cylinder(ctx,x,y,0.9,1.8,steel);
  }
  plate(ctx,[[0,-35],[3,-36],[22,-31],[19,-30]],'#c5b88d');
  line(ctx,[[0,-35],[0,-38],[19,-33],[19,-30]],'#a59874',1.0);
}

function heatedTank(ctx) {
  tank(ctx);
  for (const y of [-24,-21,-18,-15]) {
    band(ctx,-2,y,25.9,'#876d4e',1.4);
    band(ctx,-2,y-0.4,25.9,'#c7ab7b',0.6);
  }
  pipe(ctx,[[-25,-18],[-34,-15],[-34,-7],[-43,-3]],2.6);
  valve(ctx,-34,-13);
}

function mixer(ctx) {
  foundation(ctx);
  cylinder(ctx,-2,-5,18,23,teal);
  for (const y of [-19,-10]) band(ctx,-2,y,18,'#72978a');
  block(ctx,-2,-27,14,9,3,'#c1b590','#827b62','#6c725e');
  cylinder(ctx,-2,-30,4.7,9,bronze);
  cylinder(ctx,-2,-40,6.3,9,teal);
  for (const x of [-6,-3,0,3]) line(ctx,[[x,-47],[x,-41]],'#54786c',0.8);
  ladder(ctx,11,-29,-5,3);
  pipe(ctx,[[-18,-20],[-27,-23],[-36,-19]],3.4);
  pipe(ctx,[[14,-9],[25,-6],[34,-10]],3.4);
}

function filter(ctx) {
  foundation(ctx);
  // A parallel filter bank, each housing fitted with isolating valves.
  for (const [x,y] of [[-18,-7],[2,-1],[22,4]]) {
    cylinder(ctx,x,y,7,28,steel);
    oval(ctx,x,y-28,8,2.7,'#9dafa2',ink);
    cylinder(ctx,x,y-29,2.4,2.9,teal);
    band(ctx,x,y-20,7,'#5d7b70',1.3);
    pipe(ctx,[[x+2,y-12],[x+10,y-9],[x+10,y-1]],2.4);
  }
  pipe(ctx,[[-36,-11],[32,10]],3.1);
}

function desalter(ctx) {
  vessel(ctx);
  // Transformer and high-voltage bushings on the electrostatic vessel.
  block(ctx,-24,-26,13,9,9,'#8e9b86','#627c6d','#496357');
  for (const x of [-21,-13,-5]) {
    const base=-34+(x+21)*0.33;
    cylinder(ctx,x,base,1.5,6,bronze);
    for(const dy of [1,3,5]) oval(ctx,x,base-dy,2.2,0.9,'#b6aea2',ink,0.6);
    line(ctx,[[x,base-6], [x+3,base-8], [x+9,base-5]],'#665e54',0.85);
  }
}

function psa(ctx) {
  foundation(ctx);
  for (const [x,y] of [[-20,-6],[-3,-1],[14,5]]) {
    cylinder(ctx,x,y,7,36,teal);
    oval(ctx,x,y-36,7,2.8,'#bbc7af',ink);
    cylinder(ctx,x,y-37,1.7,2.8,steel);
    band(ctx,x,y-24,7,'#789787',1);
  }
  pipe(ctx,[[-31,-8],[-31,-12],[24,5],[29,3]],3.2);
  pipe(ctx,[[-20,-44],[16,-33],[23,-36]],2.4);
  for (const [x,y] of [[-20,-10],[-3,-5],[14,0]]) valve(ctx,x,y);
}

function electro(ctx) {
  foundation(ctx);
  block(ctx,-2,-2,42,19,4,'#adb5a2','#788778','#536c63');
  for(let i=0;i<8;i++) {
    const x=-19+i*4.8, y=-8+i*1.52;
    block(ctx,x,y,2.3,13,20,'#a8b7a9',i%2?'#547575':'#738a80','#415f61');
  }
  pipe(ctx,[[-28,-24],[-20,-27],[19,-15],[29,-18]],2.7);
  block(ctx,21,-4,10,9,13,'#c6b791','#8c8a6e','#6b7b68');
}

function boiler(ctx) {
  cracker(ctx);
  shell(ctx,-18,-39,30,5.6,steel);
  pipe(ctx,[[-18,-41],[-23,-43],[-29,-41],[-29,-31]],2.8);
}

function streamPort(ctx, outgoing) {
  const rim = outgoing ? '#86a9bc' : '#9db69f';
  oval(ctx,0,-6,12.5,12.5,'#21363b',rim,1.8);
  oval(ctx,0,-6,10.3,10.3,null,'#546d71',0.8);
  const x = outgoing ? 4 : -4;
  line(ctx,[[x-10,-6],[x+5,-6]],rim,2.2);
  plate(ctx,[[x+2,-10],[x+8,-6],[x+2,-2]],rim,null);
}

function cokeSilo(ctx) {
  foundation(ctx);
  // A steep hopper discharges granular coke over a conveyor, clear of the pad.
  for(const x of [-18,16]) line(ctx,[[x,-26],[x,-1]],'#9aa99e',3.3);
  plate(ctx,[[-21,-28],[20,-28],[7,-12],[-4,-11]],'#777b70');
  cylinder(ctx,-1,-27,21,30,['#676e65','#a2aca0','#899387','#5a6e66']);
  band(ctx,-1,-44,21,'#606f68',1.4);
  pipe(ctx,[[-1,-57],[-1,-64],[8,-67],[22,-62]],2.2);
  ladder(ctx,16,-56,-5);
  block(ctx,13,-1,38,5,4,'#586760','#424e49','#778578');
}

function solidLoad(ctx) {
  foundation(ctx);
  // Open hopper car under the coke-loading chute.
  for(const y of [-6,0]) line(ctx,[[-41,y-10],[36,y+14]],'#a1a99a',2);
  for(const [x,y] of [[-21,-4],[-14,-2],[16,8],[23,10]])
    oval(ctx,x,y,3.8,4.2,'#303f40','#89958b');
  block(ctx,1,-1,43,17,13,'#52635d','#708174','#516661');
  plate(ctx,[[-28,-16],[-13,-22],[27,-7],[12,-2]],'#263532');
  for(const [x,y] of [[-15,-16],[-8,-17],[-2,-14],[4,-12],[10,-10]])
    plate(ctx,[[x-5,y+2],[x-3,y-3],[x+2,y-5],[x+6,y]],'#47534d');
  for(const x of [-25,-18])line(ctx,[[x,-5],[x,-42]],'#9baf9c',2);
  block(ctx,-18,-38,30,7,5,'#a8b2a1','#718377','#51655e');
  plate(ctx,[[-8,-36],[3,-32],[-3,-21],[-9,-23]],'#8b9488');
}

function serviceBuilding(ctx) {
  foundation(ctx);
  block(ctx,0,-1,43,27,23,'#a6afa1','#788d84','#546d68');
  block(ctx,-6,-26,15,8,4,'#c0c6b7','#8d9f90','#73887c');
  for(let i=0;i<5;i++) {
    const x=-29+7*i,y=-22+2.8*i;
    plate(ctx,[[x,y],[x+4,y+1.6],[x+4,y+7.5],[x,y+6]],'#334e54');
    line(ctx,[[x+1,y+1],[x+3,y+1.8]],'#aeccca',.8);
  }
  plate(ctx,[[10,-4],[17,-7],[17,2],[10,5]],'#4d6661');
}

// Access platforms, discharge cones and service circuits identify the exterior.
function landing(c,x,y,r) {
  band(c,x,y,r,'#334c4c',2.2);
  for(const k of [-1,-.55,0,.55,1]) {
    const p=y+r*.33*Math.sqrt(1-k*k);
    line(c,[[x+r*k,p-4.1],[x+r*k,p]],'#c5b581',.8);
  }
  band(c,x,y-4.1,r,'#d7c294',.85);
}
function vacuumTower(c) {
  foundation(c);
  cylinder(c,-3,-5,20,42);
  plate(c,[[-23,-47],[-14,-60],[8,-60],[17,-47],[10,-43],[-4,-41],[-16,-43]],'#a4b4aa');
  cylinder(c,-3,-59,11,15);
  for(const y of [-12,-24,-36])band(c,-3,y,20,'#617574',.7);
  landing(c,-3,-47,22);landing(c,-3,-70,13);
  ladder(c,7,-73,-6,3.8);
  pipe(c,[[4,-73],[4,-79],[17,-80],[25,-74],[25,-32],[37,-29]],4.1);
  pipe(c,[[-17,-25],[-29,-21],[-29,-7],[-34,-5]],3);
}
function cokerDrum(c) {
  foundation(c);
  for(const x of [-18,17])block(c,x,0,4,5,21,'#8e9f96','#72857a','#4c635b');
  line(c,[[-18,-20],[17,-1],[-18,-1],[17,-20]],'#82998b',1.5);
  plate(c,[[-20,-26],[17,-24],[5,-12],[-4,-11]],'#a98a6d');
  cylinder(c,-2,-25,19,40,bronze);
  oval(c,-2,-66,18.3,5.5,'#c4aa8a',ink);
  for(const y of [-57,-46,-34])band(c,-2,y,19,'#6e655c',1);
  landing(c,-2,-62,21);ladder(c,11,-66,-17);
  block(c,-1,-10,11,9,3,'#b3a68c','#6a6d5f','#56635c');
  pipe(c,[[0,-67],[0,-75],[11,-78],[28,-72],[28,-27]],3.3);
}
function narrowTower(c,kind) {
  foundation(c);
  const x=-5, r=kind==='splitter'?14:10;
  cylinder(c,x,-4,r,58,kind==='absorber'?teal:steel);
  for(const y of [-16,-29,-42,-53])band(c,x,y,r,'#617572',.8);
  ladder(c,x+r-4,-63,-4,3);
  landing(c,x,-57,r+2);
  if(kind==='stripper' || kind==='splitter') {
    feet(c,7,-3,20);shell(c,6,-14,22,6);
    pipe(c,[[0,-18],[9,-14],[9,-20],[15,-21]],2.6);
  } else {
    cylinder(c,17,-4,6,kind==='extractor'?26:19,teal);
    pipe(c,[[17,-26],[17,-38],[6,-42]],2.8);
  }
  pipe(c,[[x,-63],[x,-70],[8,-73],[19,-68],[19,-54]],2.5);
}
function reformer(c) {
  foundation(c);
  for(const [x,y,h] of [[-21,-9,34],[-4,-4,41],[15,2,47]]) {
    cylinder(c,x,y,9,h,bronze);
    landing(c,x,y-h+5,10);
    pipe(c,[[x,y-h],[x,y-h-5],[x+10,y-h-8]],2.2);
    ladder(c,x+3,y-h,y-2,2.4);
  }
  pipe(c,[[-29,-17],[-17,-21],[18,-9],[30,-15]],3);
}
function turbine(c) {
  foundation(c);
  feet(c,-29,-4,48);shell(c,-30,-18,23,11,steel);shell(c,-6,-12,28,8,teal);
  for(let i=0;i<5;i++){const x=-24+i*4;oval(c,x,-17+i*1.3,2.1,10,null,'#7f918a',.9);}
  pipe(c,[[-21,-28],[-21,-36],[-31,-39],[-36,-36]],5.2);
  pipe(c,[[12,-16],[12,-28],[21,-32],[29,-28]],3.8);
  gauge(c,5,-25,2.1);
}
function conveyor(c) {
  foundation(c);
  for(const x of [-25,-6,13,31]) {
    const y=-18+(x+25)*.21;
    line(c,[[x,y],[x,y+12],[x+13,y+3]],'#789389',1.45);
  }
  plate(c,[[-36,-25],[-28,-28],[38,-14],[31,-10]],'#434f4a');
  line(c,[[-36,-24],[31,-10],[38,-14]],'#bbab80',2);
  for(let x=-32;x<32;x+=6){const y=-24+.21*(x+32);line(c,[[x,y],[x+6,y-2.8]],'#89958b',.85);}
  block(c,29,-5,8,8,6,'#adbaaa','#65857e','#506c65');
}

function dewaxReactor(c) {
  foundation(c);
  cylinder(c,-16,-4,8,33,teal);
  cylinder(c,8,-4,14,55,bronze);
  for(const [x,r,ys] of [[-16,8,[-14,-27]],[8,14,[-17,-32,-46]]])
    for(const y of ys) band(c,x,y,r,'#746c58',.85);
  landing(c,8,-51,16);
  ladder(c,14,-58,-4,3);
  pipe(c,[[-16,-37],[-16,-44],[-8,-47],[0,-44],[0,-36]],2.7);
  pipe(c,[[8,-59],[8,-65],[16,-68],[30,-62],[30,-9]],3.4);
  gauge(c,-24,-27,2);
}
function regenerator(c) {
  foundation(c);
  cylinder(c,-6,-6,19,43,bronze);
  landing(c,-6,-46,21);
  for(const y of [-20,-35]) band(c,-6,y,19,'#7c735f');
  for(const x of [-14,-3]) {
    cylinder(c,x,-49,3.8,11,teal);
    pipe(c,[[x,-60],[x,-66],[x+5,-68]],2.3);
  }
  pipe(c,[[3,-39],[12,-42],[22,-38],[22,-8],[31,-5]],4.1);
  ladder(c,5,-49,-8,3.4);
}
const painters = {
  ...servicePainters({foundation,block,cylinder,oval,line,pipe,shell,gauge,ladder,plate,valve,steel,teal,bronze,ink}),
  vacuumTower, cokerDrum, reformer, dewaxReactor, conveyor,
  source, meter: source, pump, exchanger, vessel, drum: vessel, separator,
  column, stripper: c=>narrowTower(c,'stripper'), splitter: c=>narrowTower(c,'splitter'),
  absorber: c=>narrowTower(c,'absorber'), extractor: c=>narrowTower(c,'extractor'),
  cracker, furnace: cracker, heater: cracker, boiler, cooler,
  compressor, turbine, sphere, reactor, regenerator,
  tank, crudeTank, productTank: tank, heatedTank, mixer, filter, psa, desalter, electro,
  market, cokeSilo, rackSolid:solidLoad, offsite:serviceBuilding, rack: railRack, rackLight: railRack,
  rackLpg: ctx => railRack(ctx,'lpg'), rackHot: ctx => railRack(ctx,'hot'),
  inlet: ctx => streamPort(ctx,false), outlet: ctx => streamPort(ctx,true)
};

// Pick registry artwork by function, including objects in older saved maps.
const serviceFamilies = {W:'waterworks',D:'clarifier',E:'substation',T:'manifold',G:'gasBank',
  S:'absorber',P:'productTank',L:'manifold',Q:'laboratory',A:'controlRoom',R:'workshop',B:'offsite',F:'fireStation'};
const specialServices = {
  W01:'pump',W03:'manifold',W07:'exchanger',W05:'filter',W06:'cooler',W08:'cooler',D03:'stripper',D10:'filter',
  E04:'turbine',E05:'turbine',E06:'controlRoom',E08:'workshop',T03:'heatedTank',T04:'boiler',
  T05:'waterworks',T06:'exchanger',T08:'vessel',G01:'compressor',G02:'compressor',G05:'gasBank',G06:'psa',G07:'manifold',
  S02:'manifold',S05:'cokeSilo',S06:'flare',S07:'compressor',S08:'absorber',S10:'workshop',
  L02:'pump',L04:'rackLight',L05:'rackLight',L06:'roadRack',L07:'rackLpg',L08:'jetty',L09:'rackSolid',L10:'workshop',
  A07:'laboratory',A08:'meter',R07:'vessel',R08:'cokeSilo',B04:'laboratory',
  F01:'tank',F02:'pump',F03:'manifold',F06:'controlRoom',F07:'clarifier',F08:'laboratory',
};
export function equipmentArtKey(node) {
  if(typeof node==='string')return node;
  const type=node.equipmentType || node.type;
  if(node.offsiteId) return specialServices[node.offsiteId] || (type==='offsite' ? serviceFamilies[node.offsiteId[0]] : type) || 'offsite';
  if(node.type==='avt' && node.key==='vac')return 'vacuumTower';
  if(node.drumSlot!=null || /коксовая камера/i.test(node.label || ''))return 'cokerDrum';
  if(node.type==='gasoline' && node.key==='reform')return 'reformer';
  if(node.type==='diesel' && node.key==='dewax')return 'dewaxReactor';
  if(node.type==='waterSupply')return 'waterworks';
  if(node.type==='wastewater')return 'clarifier';
  return type;
}
export function drawEquipment(ctx, object) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  (painters[equipmentArtKey(object)] ?? serviceBuilding)(ctx);
  ctx.restore();
}
