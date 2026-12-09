// Explicit hourly deliveries. Separate physical trains and pipes may be
// inspected in the returned scheme before passing it to solveFlowsheet.
export function exampleSite({ assay = 'urals', hdsMode = 'normal', hydrogenTph = 8, utilities } = {}) {
  const qualities = {
    urals: {}, light: { densityKgM3: 830, sulfurWtPct: 0.6, tbpFractions: [.13,.17,.12,.25,.20,.13] },
    heavy: { densityKgM3: 920, sulfurWtPct: 2.8, tbpFractions: [.045,.075,.08,.19,.31,.30] },
  };
  if (!Object.hasOwn(qualities, assay)) throw new Error('Неизвестный сценарный assay ' + assay);
  const feeds = {
    pipeline: { material: 'crude', tph: 625, quality: qualities[assay] },
    wash: { material: 'water', tph: 45 }, chemical: { material: 'demulsifier', tph: 0.04 },
    steamHeader: { material: 'steam', tph: 16, quality: {temperatureC: 195, pressureBar: 12} },
    hydrogenHeader: { material: 'hydrogen', tph: hydrogenTph, quality: {temperatureC: 35, pressureBar: 42} },
    absorber: { material: 'leanAmine', tph: 6 }, additive: { material: 'dieselAdditive', tph: 0.15 },
    combustionAir: { material: 'air', tph: 5 },
  };
  const units = [], lines = [];
  function unit(id, process, capacityTph, mode = 'normal') {
    units.push({ id, process: 'card:' + process, capacityTph, mode });
  }
  function line(from, to, material, share = 1) { lines.push({ from, to, material, share }); }
  for (const train of ['A', 'B']) {
    const desalter = 'ЭЛОУ-' + train, at = 'АТ-' + train, vt = 'ВТ-' + train;
    unit(desalter, '1.01', 312.5); unit(at, '1.02', 312.5); unit(vt, '1.03', 165);
    line('pipeline', desalter, 'crude', .5); line('wash', desalter, 'water', .36);
    line('chemical', desalter, 'demulsifier', .5); line(desalter, at, 'desalted');
    line('steamHeader', at, 'steam', .205); line('steamHeader', vt, 'steam', .115);
    line(at, vt, 'atmosphericResidue'); line(at, 'ГО-ДТ', 'distillate');
    line(vt, 'ГК', 'vgo', .70); line(vt, 'УЗК', 'vacuumResidue');
  }
  unit('ГО-ДТ','2.04', 155, hdsMode); unit('ГК','4.04', 125); unit('УЗК','4.07', 150);
  unit('Смешение-ДТ','1.07', 140); unit('Клаус','2.12', 1.5);
  line('hydrogenHeader','ГО-ДТ','hydrogen',.25); line('hydrogenHeader','ГК','hydrogen',.75);
  line('absorber','ГК','leanAmine'); line('wash','ГК','water',.025);
  line('wash','УЗК','water',.25); line('steamHeader','УЗК','steam',.12);
  line('ГО-ДТ','Смешение-ДТ','sweetDiesel'); line('ГК','Смешение-ДТ','sweetKerosene');
  line('ГК','Смешение-ДТ','hydroDiesel'); line('additive','Смешение-ДТ','dieselAdditive');
  line('ГО-ДТ','Клаус','acidGas'); line('combustionAir','Клаус','air');
  units.find(u=>u.id==='ГО-ДТ').internalParameters={recirculations:[{
    id:'Основной контур ВСГ',material:'richGas',ratioTperT:.03,
    source:'Сценарная норма 0,03 т циркулирующего газа на тонну свежего дистиллята.',
    lineIds:['line:15','line:2','line:3','line:4','line:5','line:12','line:14'],
  }]};
  const productSpecs = { finishedDiesel: { sulfurWtPct: {max:.001}, cetane: {min:51} } };
  const externalServices = {fuel:'methane', excessAirRatio:1.15, coolingWaterFraction:.7,
    wetCooling:{concentrationCycles:4}};
  return { feeds, units, lines, utilities, externalServices, productSpecs, dispatch:{finishedDiesel:180}, commitments:{finishedDiesel:160} };
}
