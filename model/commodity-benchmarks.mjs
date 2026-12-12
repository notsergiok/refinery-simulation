// Offline observations. Currency, location, product, unit and time belong to
// the observation. The financial ledger uses scenario prices at the plant gate.
function spot(series,name,basis,price,unit='US gal'){
  const url='https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s='+series+'&f=A';
  return {name,basis,period:'2025 · среднее',source:'EIA',url,price,unit};
}
function oil(name,price,high){
  return {name,basis:'FOB Азия',period:'07.12.2026',source:'Lubes’n’Greases',
    url:'https://www.lubesngreases.com/bor-asia/weekly-asia-base-oil-price-report-132/',price,high,unit:'т'};
}
export const commodityBenchmarks=[
  spot('RBRTE','Нефть Brent','Европа FOB',69.14,'барр.'),
  spot('EER_EPD2DXL0_PF4_Y35NY_DPG','ДТ № 2 ULSD · США','Нью-Йорк',2.329),
  spot('EER_EPMRU_PF4_Y35NY_DPG','Бензин Regular · США','Нью-Йорк FOB',2.009),
  spot('EER_EPJK_PF4_RGC_DPG','Авиакеросин','Мексиканский залив США FOB',2.114),
  spot('EER_EPLLPA_PF4_Y44MB_DPG','Пропан','Монт-Белвью, Техас FOB',.750),
  oil('Группа I · SN150',1380,1420),oil('Группа II · 150N',1440,1480),oil('Группа III · 4 cSt',3690,3730),
  {name:'Дорожное вяжущее · Liquid Asphalt',basis:'Массачусетс · индекс пересчёта контрактов',period:'11.2026',
    source:'MassDOT',url:'https://www.mass.gov/info-details/massdot-current-contract-price-adjustments',price:657.50,unit:'Ton'}
];
export const gasoilFuture={
  name:'ICE Low Sulphur Gasoil',url:'https://www.ice.com/products/34361119/Low-Sulphur-Gasoil-Futures',
  tonneLot:100,deliveryVolumeM3:118.35,density15KgM3:845,maxSulfurMgKg:10,tickUsdPerTonne:.25
};
