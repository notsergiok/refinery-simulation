// Extensive quantities support addition across arbitrary time intervals. Indices
// 1..6 store volume (t·m³/kg), sulfur (%·t), RON·volume, CN·volume, °C·t, bar·t.
// A missing measurement remains null. Only partially sampled fields need the
// optional coverage vector. TBP fractions are accumulated by mass when present.
// Optional slot 11 stores olefin percentage × volume only for fully sampled
// intervals. Older saves and mixed coverage remain unknown.
const bases = new WeakMap();
const unknown = [1,null,null,null,null,null,null];
unknown[10]=0; // measured tonnes, present only for incomplete coverage
const finite = value => Number.isFinite(value) ? value : null;

export function assayBasis(q) {
  if (!q) return unknown;
  let basis = bases.get(q);
  if (basis) return basis;
  const volume = Number.isFinite(q.densityKgM3) && q.densityKgM3 > 0 ? 1/q.densityKgM3 : null;
  basis = [1, volume, finite(q.sulfurWtPct),
    volume && Number.isFinite(q.ron) ? q.ron*volume : null,
    volume && Number.isFinite(q.cetane) ? q.cetane*volume : null,
    finite(q.temperatureC), finite(q.pressureBar)];
  if (Array.isArray(q.tbpFractions) && q.tbpFractions.length===6 && q.tbpFractions.every(Number.isFinite)) {
    basis[8]=q.tbpFractions;
    basis[9]=1;
  }
  if (volume==null && basis[2]==null && basis[5]==null && basis[6]==null && !basis[8]) basis[10]=0;
  if(volume&&Number.isFinite(q.olefinsVolPct))basis[11]=q.olefinsVolPct*volume;
  bases.set(q,basis);
  return basis;
}
function weight(a,i) {
  return a[i]==null ? 0 : a[7]?.[i-1] ?? (i===3 || i===4 ? a[1] : a[0]);
}
export function addAssay(a,b,factor=1) {
  if (!b || !(factor>0)) return a;
  if (!a) {
    a=b.slice(0,7);
    for (let i=0;i<7;i++) if (a[i]!=null) a[i]*=factor;
    if (b[7]) a[7]=b[7].map(x=>x*factor);
    if (b[8]) { a[8]=b[8].map(x=>x*factor); a[9]=b[9]*factor; }
    if (b[10]!=null) a[10]=b[10]*factor;
    if (b[11]!=null) a[11]=b[11]*factor;
    return a;
  }
  if (a[11]!=null) a[11]=b[11]==null?null:a[11]+b[11]*factor;
  if (a[10]!=null || b[10]!=null) a[10]=(a[10]??a[0])+(b[10]??b[0])*factor;
  // Capture the previous denominators before adding mass and volume.
  let partial=!!a[7] || !!b[7];
  if (!partial) for (let i=1;i<=6;i++) if ((a[i]==null)!==(b[i]==null)) { partial=true; break; }
  if (partial) {
    if (!a[7]) a[7]=Array.from({length:6},(_,j)=>weight(a,j+1));
    for (let i=1;i<=6;i++) a[7][i-1]+=weight(b,i)*factor;
  }
  for (let i=0;i<=6;i++) if (b[i]!=null) a[i]=(a[i]??0)+b[i]*factor;
  if (b[8]) {
    if (!a[8]) { a[8]=b[8].map(x=>x*factor); a[9]=b[9]*factor; }
    else { for (let i=0;i<6;i++) a[8][i]+=b[8][i]*factor; a[9]+=b[9]*factor; }
  }
  return a;
}
export function readAssay(a) {
  const mean=i=>a && weight(a,i)>0 ? a[i]/weight(a,i) : null;
  const volume=mean(1), sulfurWtPct=mean(2);
  return {measuredTonnes:a?(a[10]??a[0]):0,
    sulfurWtPct,sulfurMgKg:sulfurWtPct!=null?sulfurWtPct*10000:null,
    densityKgM3:volume>0?1/volume:null,ron:mean(3),cetane:mean(4),temperatureC:mean(5),pressureBar:mean(6),
    ...(a?.[11]!=null&&a[1]>0?{olefinsVolPct:a[11]/a[1]}:{}),
    tbpFractions:a?.[9]>0?a[8].map(x=>x/a[9]):null};
}
