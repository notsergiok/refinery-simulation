// Urals uses the measured TBP. The two alternate feedstocks are scenario assays.
export const crudeAssays = {
  urals: {},
  light: { densityKgM3: 830, sulfurWtPct: 0.6, tbpFractions: [.13,.17,.12,.25,.20,.13] },
  heavy: { densityKgM3: 920, sulfurWtPct: 2.8, tbpFractions: [.045,.075,.08,.19,.31,.30] },
};
