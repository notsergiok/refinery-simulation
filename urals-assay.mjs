// Laboratory TBP mass yields for one Urals sample; intervals and basis are documented
// in Stratiev et al. (2023), Table 1, https://doi.org/10.3390/pr11071879 .
export const URALS_ASSAY = Object.freeze({
  grade: 'Urals',
  source: 'https://doi.org/10.3390/pr11071879',
  published: '2023-06-22',
  table: '1',
  densityAt15C_kgM3: 873.5,
  densityAt20C_kgM3: 870.0,
  tbpWtPct: Object.freeze({
    ibpTo100: 8.2, from100To180: 11.0, from180To240: 7.8,
    from240To360: 22.3, from360To540: 28.3, above540: 22.4,
  }),
});

// Independent whole-crude measurements. Linkage to the TBP sample is unconfirmed.
export const URALS_QUALITY_REFERENCE = Object.freeze({
  origin: 'Россия',
  sulfurWtPct: 1.440,
  apiGravity: 30.4,
  source: 'https://doi.org/10.3390/pr11020420',
  supplement: 'https://www.mdpi.com/article/10.3390/pr11020420/s1',
  table: 'S9, Urals (37)',
});

const cuts = URALS_ASSAY.tbpWtPct;
export const URALS_CUTS = Object.freeze({
  // The study reports no separate C4− yield. The first liquid pool represents all IBP–180.
  lightEnds: 0,
  naphtha: (cuts.ibpTo100 + cuts.from100To180) / 100,
  distillate: (cuts.from180To240 + cuts.from240To360) / 100,
  vgo: cuts.from360To540 / 100,
  residue: cuts.above540 / 100,
});
