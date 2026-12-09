// NPZ_I_data.json, cards["1.02"].energy: the atmospheric unit with gas fractionation.
// The water value is recirculating throughput at a 10 °C temperature rise.
export function utilityDemand(distilledTonnes) {
  return {
    electricKWh: distilledTonnes * 5.8,
    fuelGJ: distilledTonnes * 535.9 / 1000,
    steamTonnes: distilledTonnes * 87 / 1000,
    coolingM3: distilledTonnes * 1.2,
  }
}
