import {displayNumber} from './display-number.mjs';
import {plantBoundary} from './game-boundary-view.mjs';
import {advanceReplay,horizons,makeDisplay,replayDuration} from './annual-study.mjs';
import {periodReport} from './game-ledger.mjs';
import {runStudy} from './study-runner.mjs';
import {M} from './scenario-data.mjs';
import {updateThermalState} from './thermal.mjs';

const num=displayNumber({maximumFractionDigits:1});
const precise=displayNumber({maximumFractionDigits:3});
const tonnes=n=>(Math.abs(n)<1?precise:num).format(n)+' т';
const amount=n=>Math.abs(n)>=1e9 ? num.format(n/1e9)+' млрд ₽' :
  Math.abs(n)>=1e6?num.format(n/1e6)+' млн ₽':num.format(n)+' ₽';
const $=id=>document.getElementById(id);

export function createStudyView({changed,report,save,icon,paintIcons}){
  let cancel,display,forecast,error,day,playing,shownDay,duration,progress;
  let frames=[],horizon='day',reports={};
  const track=$('year-day').parentElement;
  const labels=['total-receipt','total-sales','total-offsite','total-stock','total-net'];
  function summary(){
    const ready=forecast && forecast.time>=86400*horizons[horizon];
    const data=ready?(reports[horizon]??=periodReport(forecast,horizon,0)):null;
    const crude=data?.materials.find(m=>m.material===M.crude);
    const values=data?[tonnes(crude?.received??0),tonnes(data.balance.sold),tonnes(data.balance.offsite),
      tonnes(data.balance.closing-data.balance.opening),amount(data.money.operatingResult)]:[];
    labels.forEach((id,i)=>{$(id).textContent=values[i]??'…';});
    const boundary=data&&plantBoundary(data);
    $('total-receipt').title=data?'С учётом всех внешних поставок, в том числе воздуха, воды и пара, принято '+tonnes(data.balance.received):'';
    const steam=data?.materials.reduce((t,m)=>t+([M.steam,M.hpSteam].includes(m.material)?m.sold:0),0)??0;
    const shipped=steam>1e-8?'Экспорт пара '+tonnes(steam)+' · Отгрузка без пара '+tonnes(data.balance.sold-steam)+' · ':'';
    $('total-sales').title=data?shipped+'Полупродукты и компоненты в общей отгрузке '+tonnes(boundary.sold.intermediate):'';
    $('total-offsite').title=data?'Отвод без продажи. Из него учтённые потери '+tonnes(boundary.offsite.loss):'';
    $('total-net').classList.toggle('negative',data?.money.operatingResult<0);
    for(const button of document.querySelectorAll('[data-horizon]')){
      button.setAttribute('aria-pressed',String(button.dataset.horizon===horizon));
    }
    const status=$('map-run-state');
    status.textContent=error?'Ошибка расчёта':progress<1?'Расчёт года'+(progress?' · '+Math.floor(progress*100)+' %':'…'):forecast?.studyBasis==='continuous'?(forecast.dieselPlan?'Сезонный режим':'Стационарный режим'):forecast?.forecastApproximation?'Оценка режима':'Расчёт готов';
    status.dataset.state=error?'error':progress===1?'ready':'pending';
    status.title=error||(forecast?.dieselPlan?'360 рабочих суток с сезонной программой ДТ.':forecast?.studyBasis==='continuous'?'360 рабочих суток при постоянной нагрузке. Без пусковых переходов и изменения запаса в парках.':forecast?.forecastApproximation?'Переходный режим не стабилизировался. После измерения циклов использована приближённая стационарная оценка.':'Прогноз при заданных настройках и исходных запасах');
    $('pause').disabled=!!error;
  }
  function transport(){
    const label=playing?(progress<1?'Ждём расчёт':'Пауза'):day!=null&&day<360?'Продолжить':day===360?'Повторить':'Показать год';
    const button=$('pause');
    button.innerHTML=icon(playing?'pause':'play')+'<span>'+label+'</span>';
    button.title=label+' · Пробел';button.setAttribute('aria-label',label);
    button.setAttribute('aria-pressed',String(playing));
    track.hidden=day==null;
    $('year-day').disabled=progress<1;
    if(day===0&&!frames[0]){
      $('clock').textContent='День 0 / 360';
      $('year-day').value=0;
      $('running-shipments').textContent='Отгружено 0 т';
    }
    paintIcons(button);
  }
  function show(){
    const index=day==null?Math.min(horizons[horizon],frames.length-1):Math.floor(day);
    const frame=frames[index];
    if(!frame || shownDay===index)return;
    shownDay=index;
    display.show(frame);
    updateThermalState(display.view);
    $('year-day').value=index;
    $('clock').textContent='День '+index+' / 360';
    $('running-shipments').textContent='Отгружено '+tonnes(frame.shipped);
    changed();
  }
  function updateLedger(ledger){
    ledger?.setForecast(forecast,progress,error);
  }
  function receive(data){
    if(data.error){error=data.error;playing=false;day=null;}
    else{
      for(const frame of data.frames)frames[frame.day]=frame;
      progress=data.day/horizons.year;
      if(data.world)forecast=data.world;
    }
    summary();transport();show();
    report(updateLedger);
  }
  function restart(world,settings,initialDemo=false,verified=null){
    cancel?.();
    if(settings!==undefined || !duration)duration=replayDuration(settings);
    $('time-duration').value=String(duration);
    forecast=error=day=shownDay=null;
    playing=false;progress=0;frames=[];reports={};
    display=makeDisplay(world);
    summary();transport();
    report(updateLedger);
    if(verified){
      cancel=null;
      receive({...verified,world:{...world,...verified.world}});
    }else cancel=runStudy(world,receive,initialDemo);
  }
  function stop(){
    playing=false;day=null;transport();show();changed();
  }
  for(const button of document.querySelectorAll('[data-horizon]')){
    button.onclick=()=>{horizon=button.dataset.horizon;summary();stop();};
  }
  $('time-duration').onchange=()=>{
    duration=Number($('time-duration').value);
    save();
  };
  $('year-day').oninput=()=>{
    playing=false;day=Math.min(frames.length-1,$('year-day').valueAsNumber);
    transport();show();changed();
  };
  $('end-playback').onclick=stop;
  return {
    restart,updateLedger,
    get view(){return display.view;},
    get sample(){return frames[shownDay];},
    get timing(){return {period:'year',duration};},
    get horizon(){return horizon;},
    get playing(){return playing;},
    get ready(){return progress===1;},
    get annual(){return progress===1&&!error?forecast:null;},
    get progress(){return progress;},
    get error(){return error;},
    toggle(){
      playing=!playing;
      if(playing&&(day===360||day==null)){day=0;horizon='year';summary();}
      if(progress<1&&!playing)day=null;
      transport();show();changed();
    },
    tick(elapsed){
      if(!playing||progress!==1)return;
      day=advanceReplay(day,elapsed,duration);
      if(day>=360){playing=false;transport();}
      show();
    },
  };
}
