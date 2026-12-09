// Available deliveries for the petroleum-site audit. A positive entry opens a
// boundary in the topology audit; quantities matter in simulation and planning.
export const DEFAULT_IMPORTS = Object.freeze({
  crude: 625, water: 55, deminWater: 35, steam: 22, air: 210, methane: 10,
  hydrogen: 8, demulsifier: 0.1, dieselAdditive: 0.15, leanAmine: 8,
  acidMakeup: 1, caustic: 0.4, catalystMakeup: 0.5,
});

export const ALTERNATIVE_IMPORTS = Object.freeze({
  ...DEFAULT_IMPORTS, oilDistillate: 50, lipidFeed: 40, methanol: 8,
  coal: 100, coalCatalyst: 1, ethanol: 30, polyolefinWaste: 15,
});
