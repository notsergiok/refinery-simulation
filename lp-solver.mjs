// Two-phase primal simplex for a steady-state refinery flow network.
// Rows store x[basis[i]] = a[i][0] - sum(a[i][j] * x[free[j]]).
// Eliminating a material balance removes one free column permanently. A
// network with many internal links can have very few independent variables.
const RANK=2e-13, PIVOT=1e-13, PRICE=5e-13, FEASIBLE=2e-9;

function readModel({objective,constraints=[],lower=[],upper=[],sense='max',maxIterations}){
  if(!objective||!Number.isSafeInteger(objective.length)||objective.length<0||!Array.isArray(constraints))
    throw new TypeError('Нужны вектор целевой функции и список ограничений.');
  const n=objective.length;
  if(sense!=='max'&&sense!=='min')throw new RangeError('Неизвестное направление оптимизации.');
  const limit=maxIterations??Math.max(2000,30*(n+constraints.length));
  if(!Number.isSafeInteger(limit)||limit<0)throw new RangeError('Некорректный предел итераций.');
  const lo=new Float64Array(n),hi=new Float64Array(n);
  let infeasible=false;
  for(let j=0;j<n;j++){
    const l=lower[j]??0,u=upper[j]??Infinity;
    if(!Number.isFinite(objective[j])||!Number.isFinite(l)||!(Number.isFinite(u)||u===Infinity))
      throw new RangeError('Некорректный коэффициент или граница переменной '+j+'.');
    lo[j]=l;hi[j]=u;
    if(l>u)infeasible=true;
  }
  const rows=[];
  for(const {terms,op,rhs} of constraints){
    if(!['=','<=','>='].includes(op)||!Number.isFinite(rhs)||!(Array.isArray(terms)||terms instanceof Map))
      throw new RangeError('Некорректный знак или правая часть ограничения.');
    const sums=new Map();
    for(const [j,v] of terms){
      if(!(Number.isInteger(j)&&j>=0&&j<n&&Number.isFinite(v)))
        throw new RangeError('Некорректная позиция в матрице ограничений.');
      const sum=(sums.get(j)??0)+v;
      if(!Number.isFinite(sum))throw new RangeError('Переполнение коэффициента ограничения.');
      if(sum===0)sums.delete(j);else sums.set(j,sum);
    }
    const sign=op==='>='?-1:1;
    const a=[];
    let b=sign*rhs;
    for(const [j,v] of sums){
      b-=sign*v*lo[j];
      if(hi[j]!==lo[j])a.push([j,sign*v]);
    }
    if(!Number.isFinite(b))throw new RangeError('Переполнение при подстановке границ переменных.');
    if(a.length)rows.push({a,b,equality:op==='='});
    else if(op==='='?Math.abs(b)>FEASIBLE:b < -FEASIBLE)infeasible=true;
  }
  // A closed outlet can force upstream rates to zero in turn. In shifted
  // coordinates every variable is nonnegative, even for signed bounds.
  let changed=true;
  while(changed&&!infeasible){
    changed=false;
    for(const row of rows){
      const {a,b,equality}=row;
      if(!a.length)continue;
      if(a.some(([j])=>lo[j]===hi[j]))row.a=a.filter(([j])=>lo[j]!==hi[j]);
      if(!row.a.length){
        if(equality?Math.abs(b)>FEASIBLE:b < -FEASIBLE)infeasible=true;
      }else if(b===0&&(row.a.every(([,v])=>v>0)||equality&&row.a.every(([,v])=>v<0))){
        for(const [j] of row.a)hi[j]=lo[j];
        row.a=[];changed=true;
      }
    }
  }
  return {objective,constraints,n,lo,hi,rows:rows.filter(r=>r.a.length),limit,infeasible,direction:sense==='max'?1:-1};
}

// Assemble only independent columns. The upper bound of a scaled variable
// also supplies its order of magnitude. This keeps trace streams significant
// alongside the hundreds of tonnes per hour at the primary train.
function dictionary({objective,n,lo,hi,rows,direction},scaleByRange){
  const scale=new Float64Array(n),column=new Int32Array(n);
  const free=new Int32Array(n+2),eq=[],ineq=[];
  const ranges=Float64Array.from(hi,(u,j)=>u-lo[j]);
  for(const {a,b} of rows)if(b>0&&a.every(([,v])=>v>0)){
    for(const [j,v] of a)ranges[j]=Math.min(ranges[j],b/v);
  }
  let width=0;
  for(let j=0;j<n;j++){
    if(hi[j]===lo[j])continue;
    const range=ranges[j];
    scale[j]=scaleByRange&&Number.isFinite(range)?Math.min(1e12,Math.max(1e-12,range)):1;
    column[j]=++width;
    free[width]=j;
  }
  for(const {a,b,equality} of rows){
    const row=new Float64Array(width+2);
    let norm=0;
    for(const [j,v] of a){
      row[column[j]]=v*scale[j];
      norm=Math.max(norm,Math.abs(row[column[j]]));
    }
    row[0]=b/norm;
    for(const [j] of a)row[column[j]]/=norm;
    (equality?eq:ineq).push(row);
  }
  const cost=new Float64Array(width+2),prices=new Float64Array(n);
  let maximum=0;
  for(let k=1;k<=width;k++){
    const j=free[k];
    if(Number.isFinite(hi[j])){
      const cap=new Float64Array(width+2);
      cap[0]=(hi[j]-lo[j])/scale[j];cap[k]=1;
      ineq.push(cap);
    }
    prices[j]=direction*objective[j]*scale[j];
    cost[k]=-prices[j];
    maximum=Math.max(maximum,Math.abs(cost[k]));
  }
  if(maximum)for(let k=1;k<=width;k++)cost[k]/=maximum;
  const table=eq.concat(ineq),height=table.length;
  table.push(cost);
  const basis=Int32Array.from({length:height},(_,i)=>n+i);
  return {table,width,height,free,basis,scale,equalities:eq.length,cost,prices,maximum};
}

function pivot(d,i,j){
  const {basis,free,table,width}=d;
  const row=table[i],factor=1/row[j];
  for(let k=0;k<=width;k++)row[k]*=factor;
  row[j]=factor;
  for(let p=0;p<table.length;p++){
    const other=table[p],entry=other[j];
    if(p===i||entry===0)continue;
    for(let k=0;k<=width;k++)other[k]-=entry*row[k];
    other[j]=-entry*factor;
  }
  const leaving=basis[i];
  basis[i]=free[j];
  free[j]=leaving;
}
function dropColumn(d,j){
  for(const row of d.table)row[j]=row[d.width];
  d.free[j]=d.free[d.width--];
}

// Complete pivoting on the remaining equality submatrix avoids using a
// trace coefficient as a pivot merely because its line was drawn first.
function balances(d){
  const {table,basis,equalities}=d;
  // Most pipes touch only two balances. Cache the pivot of every row
  // that wasn't changed by the last elimination.
  const maxima=new Int32Array(equalities);
  for(let r=0;r<equalities;r++){
    let best=RANK,i=-1,j=-1;
    for(let p=r;p<equalities;p++){
      const row=table[p];
      let k=maxima[p];
      if(!k){
        let largest=0;
        for(let t=1;t<=d.width;t++){
          const a=Math.abs(row[t]);
          if(a>largest){largest=a;k=t;}
        }
        maxima[p]=k;
      }
      if(k&&Math.abs(row[k])>best){best=Math.abs(row[k]);i=p;j=k;}
    }
    if(i<0){
      // Redundant balances must have matching totals. They constrain no
      // remaining variable, so remove their round-off tails.
      for(let p=r;p<equalities;p++){
        if(Math.abs(table[p][0])>FEASIBLE)return 'infeasible';
        table[p].fill(0);
      }
      break;
    }
    if(d.iterations>=d.limit)return 'limit';
    const t=table[r];table[r]=table[i];table[i]=t;
    const u=basis[r];basis[r]=basis[i];basis[i]=u;
    maxima[i]=maxima[r];
    for(let p=r+1;p<equalities;p++){
      if(table[p][j]!==0)maxima[p]=0;
      else if(maxima[p]===d.width)maxima[p]=j;
    }
    pivot(d,r,j);dropColumn(d,j);d.iterations++;
  }
  return 'optimal';
}

// Reprice very small marginal gains against their own contributing costs.
// A high value on an unrelated train must not hide a trace product outlet.
function reprice(d){
  const {prices,basis,free,width,height,table}=d;
  let best=0,col=-1;
  for(let j=1;j<=width;j++){
    let gain=prices[free[j]]??0;
    let size=Math.abs(gain);
    for(let i=0;i<height;i++)if(basis[i]<prices.length){
      const v=prices[basis[i]]*table[i][j];
      gain-=v;
      size+=Math.abs(v);
    }
    if(gain>best&&gain>d.priceTolerance*size){best=gain;col=j;}
  }
  return col;
}

function simplex(d,objective){
  const {table,free,basis,width,height}=d;
  let stalled=0,bland=false;
  for(;;){
    let col=-1;
    for(let j=1;j<=width;j++){
      if(!Number.isFinite(objective[j]))return 'numerical';
      if(objective[j]>=-d.priceTolerance)continue;
      if(col<0||(bland?free[j]<free[col]:objective[j]<objective[col]))col=j;
    }
    if(col<0&&objective===d.cost)col=reprice(d);
    if(col<0)return 'optimal';
    let row=-1,ratio=Infinity;
    for(let i=0;i<height;i++){
      const a=table[i][col];
      if(a<=d.pivotTolerance)continue;
      const t=Math.max(0,table[i][0])/a;
      if(t<ratio||(t===ratio&&row>=0&&(bland?basis[i]<basis[row]:a>table[row][col]))){
        row=i;ratio=t;
      }
    }
    if(row<0)return 'unbounded';
    if(d.iterations>=d.limit)return 'limit';
    const old=objective[0];
    pivot(d,row,col);d.iterations++;
    // Prefer large pivots on degenerate networks. Switch permanently to
    // Bland's order if a run of zero-gain pivots could cause cycling.
    stalled=objective[0]>old?0:stalled+1;
    if(stalled>24)bland=true;
  }
}

// A single artificial flow added to every row makes the most negative
// basic value zero. Driving that flow down to zero recovers feasibility.
function phaseOne(d){
  const {table,basis,free,height}=d;
  let r=-1;
  for(let i=0;i<height;i++)if(table[i][0]<(r<0?0:table[r][0]))r=i;
  if(r<0)return 'optimal';
  if(d.iterations>=d.limit)return 'limit';
  const artificial=++d.width;
  free[artificial]=-1;
  for(let i=0;i<height;i++)table[i][artificial]=-1;
  d.cost[artificial]=0;
  const objective=new Float64Array(artificial+1);
  objective[artificial]=1;
  table.push(objective);
  pivot(d,r,artificial);d.iterations++;
  const status=simplex(d,objective);
  if(status!=='optimal')return status==='unbounded'?'numerical':status;
  table.pop();
  const row=basis.indexOf(-1);
  if(row>=0){
    const a=table[row];
    if(a[0]>FEASIBLE)return 'infeasible';
    a[0]=0;
    let col=1;
    for(let j=2;j<=d.width;j++)if(Math.abs(a[j])>Math.abs(a[col]))col=j;
    if(Math.abs(a[col])<=d.pivotTolerance)return 'numerical';
    if(d.iterations>=d.limit)return 'limit';
    pivot(d,row,col);d.iterations++;
  }
  dropColumn(d,free.indexOf(-1));
  return 'optimal';
}

// Verify the unscaled primal solution directly against the input equations.
function extract(model,d){
  const {lo,hi,n,objective,constraints,direction}=model;
  const x=Array.from(lo);
  for(let i=0;i<d.height;i++){
    const j=d.basis[i];
    if(j>=n)continue;
    const y=lo[j]+d.table[i][0]*d.scale[j];
    x[j]=Math.max(lo[j],Math.min(hi[j],y));
    if(!(Math.abs(x[j]-y)<=FEASIBLE*(1+Math.abs(y))))return null;
  }
  let value=0,gain=0,size=0;
  for(let j=0;j<n;j++){
    const c=objective[j];
    value+=c*x[j];gain+=c*(x[j]-lo[j]);
    size+=Math.abs(c*(x[j]-lo[j]));
  }
  if(!Number.isFinite(value)||!(Math.abs(gain-direction*d.maximum*d.cost[0])<=FEASIBLE*(1+size)))return null;
  for(const {terms,op,rhs} of constraints){
    let lhs=0,scale=0;
    for(const [j,a] of terms){lhs+=a*x[j];scale+=Math.abs(a*x[j]);}
    const error=op==='='?Math.abs(lhs-rhs):op==='>='?rhs-lhs:lhs-rhs;
    if(!(error<=FEASIBLE*(1+scale)))return null;
  }
  return {solution:x,value};
}

export function solveLP(options){
  const model=readModel(options);
  const pivotTolerance=options.pivotTolerance??PIVOT;
  if(!(Number.isFinite(pivotTolerance)&&pivotTolerance>0&&pivotTolerance<=FEASIBLE))
    throw new RangeError('Некорректный порог выбора опорного элемента.');
  let iterations=0;
  const failure=status=>({status,iterations,value:null,solution:null});
  if(model.infeasible)return failure('infeasible');
  for(const ranged of options.scaleByRange===false?[false]:[true,false]){
    const d=dictionary(model,ranged);
    d.limit=model.limit;
    // For normalized dense, degenerate models, avoid tiny pivots and
    // reduced costs dominated by tableau round-off. Keep the strict
    // tolerances for networks with physically meaningful trace flows.
    d.pivotTolerance=pivotTolerance;
    d.priceTolerance=Math.max(PRICE,pivotTolerance/10);
    d.iterations=iterations;
    let status=balances(d);
    if(status==='optimal')status=phaseOne(d);
    if(status==='optimal')status=simplex(d,d.cost);
    iterations=d.iterations;
    if(status==='optimal'){
      const result=extract(model,d);
      if(result)return {status,iterations,...result};
    }else if(status!=='numerical')return failure(status);
  }
  return failure('numerical');
}
