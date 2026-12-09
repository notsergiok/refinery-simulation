// Named component paths through the directed engineering drawings. A feed ends
// where its net consumption is counted; a product begins where its recovered
// mass is first tracked. The carrier can still be a mixture (e.g. H₂S dissolved
// in rich amine). Reflux and circulation without measured duties remain drawn.
function stages(inputs,outputs) {
  const paths=side=>Object.fromEntries(Object.entries(side).map(([m,path])=>[m,path.split(' ')]));
  return {inputs:paths(inputs),outputs:paths(outputs)};
}
const hydroFeed='m f r', hydroEffluent='r e s', stabilized=hydroEffluent+' t';
export const CARD_LIGHT_PATHS = {
  '1.01':stages(
    {crude:'hx m1 d1 m2 d2',water:'m2 d2',demulsifier:'m1 d1'},
    {desalted:'d2',brine:'d1 s',sludge:'s'}),
  '1.02':stages(
    {desalted:'hx f c',steam:'k'},
    {unstableNaphtha:'c cool s',kerosene:'c k',distillate:'c d',atmosphericResidue:'c',sourWater:'cool s'}),
  '1.03':stages(
    {atmosphericResidue:'f c',steam:'c'},
    {vgo:'c',vacuumResidue:'c b',sourWater:'x s'}),
  '1.04':stages({sweetNaphtha:'x c'},{lightNaphtha:'c cond s',heavyNaphtha:'c x'}),
  '1.05':stages(
    {lpg:'x d e',unstableNaphtha:'s'},
    {naphtha:'s',fuelGas:'s x d e',propane:'e p',naturalGasoline:'e p b',iButane:'e p b i',nButane:'e p b i'}),
  '1.06':stages(
    {reformate:'r m',isomerate:'i m',sweetFccNaphtha:'m',alkylate:'a m'},{gasoline:'m t'}),
  '1.07':stages(
    {sweetDiesel:'d m',sweetKerosene:'k m',hydroDiesel:'m',dieselAdditive:'m'},{finishedDiesel:'m f t'}),
  '1.08':stages(
    {atmosphericResidue:'r h m',vacuumResidue:'r h m',vgo:'g m'},{bunkerFuel:'m t'}),
  '2.01':stages(
    {naphtha:hydroFeed,hydrogen:hydroFeed},
    {sweetNaphtha:stabilized,acidGas:stabilized,fuelGas:hydroEffluent+' g',loss:'t'}),
  '2.02':stages(
    {fccNaphtha:'a',hydrogen:'a'},
    {sweetFccNaphtha:'r s t m',sourGas:'r s t'}),
  '2.03':stages(
    {kerosene:hydroFeed,hydrogen:hydroFeed},
    {sweetKerosene:'r s t p',acidGas:'r s t',fuelGas:'r s g',loss:'t'}),
  '2.04':stages(
    {distillate:hydroFeed,hydrogen:hydroFeed},
    {sweetDiesel:stabilized,acidGas:stabilized,naphtha:stabilized,fuelGas:stabilized,loss:'t'}),
  '2.05':stages(
    {distillate:hydroFeed,kerosene:hydroFeed,hydrogen:hydroFeed},
    {sweetDiesel:stabilized,sweetKerosene:stabilized,sourGas:stabilized,naphtha:stabilized,sourWater:hydroEffluent}),
  '2.06':stages(
    {lightGasOil:hydroFeed,hydrogen:hydroFeed},
    {sweetGasOil:stabilized,naphtha:stabilized,sourGas:stabilized,sourWater:hydroEffluent}),
  '2.07':stages(
    {vgo:hydroFeed,hydrogen:hydroFeed},
    {fccFeed:stabilized,acidGas:stabilized,naphtha:stabilized,distillate:stabilized,fuelGas:stabilized,loss:'t'}),
  '2.08':stages(
    {atmosphericResidue:'m d r',hydrogen:'m d r'},
    {deSulfurResidue:'r a t',lightGasOil:'r a s t',sourGas:'r a s t',sourWater:'r a s'}),
  '2.09':stages(
    {methane:'d m f',deminWater:'b',air:'f',fuelGas:'f'},
    {hydrogen:'r s p',flueGas:'f'}),
  '2.10':stages(
    {sourGas:'s a'},
    {fuelGas:'a',acidGas:'a v e r k',co2:'a v e r k'}),
  '2.11':stages(
    {sourWater:'d e r',steam:'r'},
    {water:'r e t',stripperAcidGas:'r s',sludge:'d'}),
  '2.12':stages(
    {acidGas:'f',air:'f'},
    {sulfur:'r t',sourWater:'h',airBallast:'f b s r h a i'}),
  '3.01':stages(
    {heavyNaphtha:'m h f r'},
    {reformate:'r h s c',richGas:'r h s',lpg:'r h s c',fuelGas:'r h s c',loss:'c'}),
  '3.02':stages(
    {heavyNaphtha:'m f r',air:'g'},
    {reformate:'r s c',richGas:'r s',lpg:'r s c',fuelGas:'r s c',flueGas:'g'}),
  '3.03':stages(
    {lightNaphtha:'p d r',hydrogen:'d r'},
    {isomerate:'r s c',lpg:'r s c',fuelGas:'r s'}),
  '3.04':stages(
    {nButane:'c d h r',hydrogen:'h r'},
    {iButane:'r s c',fuelGas:'r s'}),
  '3.05':stages(
    {iButane:'m r',c4OlefinCut:'m r',acidMakeup:'r'},
    {alkylate:'r s w p i b',nButane:'r s w p i b',spentAcid:'r s'}),
  '3.06':stages(
    {c4OlefinCut:'m r',methanol:'m r',deminWater:'w'},
    {mtbe:'r c',c4Raffinate:'r c w',sourWater:'w s'}),
  '3.07':stages(
    {c3OlefinCut:'d m r'},
    {oligomerGasoline:'r h b s c',heavyOligomers:'b s c',lpg:'b s'}),
  '3.08':stages(
    {reformate:'c e'},
    {benzene:'e s g b',toluene:'e s g b t',xylenes:'e s g b t',aromaticRaffinate:'e w',naturalGasoline:'c',heavyAromatics:'c'}),
};
