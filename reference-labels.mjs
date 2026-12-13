// Short operator labels at whole-refinery scale. Full names, grades and
// technical descriptions stay on the group for zoom, reports and inspection.
const units={
  wash0:'ЭЛОУ I',wash1:'ЭЛОУ II',atm0:'АТ I',atm1:'АТ II',vac0:'ВТ I',vac1:'ВТ II',
  asphalt:'Битум',rhds:'ГО ост.',coker:'УЗК',oilcuts:'Масл. ВТ',oils:'Масла',
  lubricants:'См. масел',pitch:'Пек',fcc:'ГО + КК',needle:'Игол. кокс',calcine:'Прокалка',
  electrodes:'Электроды',hydrocrack:'ГК ВГО',fccHds:'ГО БКК',steamCracker:'Пиролиз',
  propylene:'ГФУ C₃',polyethylene:'ПЭ',polypropylene:'ПП',ether:'МТБЭ',butane:'Изо-C₄',
  alkylate:'Алкилат',nht:'ГО нафты',split:'Сплиттер',iso:'Изо C₅–C₆',reforming:'Риформ.',
  btx:'БТК','jet0-ts1':'ГО ТС I','jet1-ts1':'ГО ТС II','jet0-jetA1':'ГО Jet I','jet1-jetA1':'ГО Jet II',
  dhds:'ГО ДТ',winter:'Депар. ДТ',claus:'Клаус',smr:'УПВ',
  water:'Очистка',demin:'ХВО'
};
const terminals={
  water:'Вода',brine:'Сток',loss:'Пот.',air:'Возд.',bitumen:'Битум',flueGas:'Дым',
  reactionWater:'H₂O',coke:'Кокс',baseOil:'База',slackWax:'Гач',oilAdditive:'Прис.',
  lubeOil:'Масло',heavyAromatics:'C₉+',electrodePitch:'Пек',electrode:'Эл-ды',
  ethylene:'C₂H₄',propylene:'C₃H₆',polyethylene:'ПЭ',polypropylene:'ПП',methanol:'MeOH',
  benzene:'Бз',toluene:'Тол.',xylenes:'Ксил.',sweetKerosene:'Кер.',sulfur:'Сера',
  steam:'Пар',co2:'CO₂',sludge:'Шлам',saltConcentrate:'Соли',lpg:'СУГ',propane:'C₃H₈',methane:'CH₄'
};

export function referenceLabel(g,mode){
  const [kind,id]=g.type.split(':');
  if(kind==='source')return g.label.includes('Eagle Ford')?'Eagle Ford':'Urals';
  if(id==='utilities')return mode==='island'?'ТЭЦ':'Котлы';
  if(g.label.startsWith('Отгрузка · ')||id?.startsWith('blend-'))
    return g.label.split(' · ')[1].replace(/-К5$/,'');
  return kind==='train'?units[id]:terminals[id];
}
