import {optimizeScheme, applySchemeLayout, captureSchemeLayout, layoutSignature, canOptimizeScheme} from './scheme-optimizer.mjs';

import {moveGroup} from './group-relocation.mjs';

export function createLayoutControls(getWorld, refreshMap) {
  const arrange = document.getElementById('arrange-layout');
  const cancel = document.getElementById('cancel-layout');
  const undo = document.getElementById('undo-layout');
  const status = document.getElementById('layout-status');
  const requirement = document.getElementById('layout-requirement');
  let job = null, previous = null, statusTimer = null;

  function showStatus(text, transient = false) {
    clearTimeout(statusTimer);
    status.textContent = text;
    status.hidden = !text;
    if (transient) statusTimer = setTimeout(() => showStatus(''), 5500);
  }

  function updateButtons() {
    const canArrange = canOptimizeScheme(getWorld());
    requirement.hidden = canArrange;
    arrange.disabled = !canArrange || !!job;
    arrange.setAttribute('aria-describedby',canArrange ? 'layout-status' : 'layout-requirement');
    arrange.setAttribute('aria-busy',String(!!job));
    arrange.title = canArrange ? 'Упорядочить установки, аппараты и линии' : 'Для компоновки нужны хотя бы два объекта';
    cancel.hidden = !job;
    undo.hidden = !previous || !!job;
    undo.title = previous?.manual?'Вернуть установку на прежнее место':'Вернуть прежнюю компоновку';
    undo.setAttribute('aria-label',previous?.manual?'Отменить перемещение установки':'Отменить компоновку');
  }

  function cancelJob(message = '') {
    if (!job) return;
    const running = job;
    job = null;
    running.controller.abort();
    showStatus(message, !!message);
    updateButtons();
  }

  function topologyChanged() {
    const world = getWorld();
    if (job || previous) {
      const signature = layoutSignature(world);
      const interrupted = job && (world !== job.world || signature !== job.signature);
      if (previous && (world !== previous.world || signature !== previous.signature)) {
        previous = null;
        showStatus('');
      }
      if (interrupted) cancelJob('Расчёт отменён после изменения схемы');
    }
    updateButtons();
  }

  arrange.onclick = async () => {
    if (arrange.disabled) return;
    const world = getWorld();
    const active = {world, signature:layoutSignature(world), controller:new AbortController()};
    job = active;
    updateButtons();
    showStatus('Подбор компоновки…');
    try {
      const result = await optimizeScheme(world, {
        signal: active.controller.signal,
        isCancelled: () => job !== active,
        onProgress(done,total) {
          if (job === active) showStatus('Подбор компоновки · '+done+' из '+total);
        }
      });
      if (job !== active) return;
      if (world !== getWorld() || active.signature !== layoutSignature(world)) {
        topologyChanged();
        return;
      }
      if (!result) {
        showStatus('Более удачная компоновка не найдена',true);
        return;
      }
      const geometry = captureSchemeLayout(world);
      applySchemeLayout(world,result.layout);
      previous = {world, signature:active.signature, geometry};
      refreshMap(result.routes);
      showStatus('Пересечения линий · '+result.before.crossings+' → '+result.after.crossings,true);
    } catch (error) {
      if (job === active) showStatus(error.message || 'Ошибка расчёта компоновки',true);
    } finally {
      if (job === active) {
        job = null;
        updateButtons();
      }
    }
  };

  cancel.onclick = () => {
    cancelJob('Подбор компоновки отменён');
    arrange.focus();
  };
  undo.onclick = () => {
    topologyChanged();
    if (!previous || job) return;
    try {
      applySchemeLayout(getWorld(),previous.geometry);
      const {manual}=previous;
      previous = null;
      refreshMap(undefined,manual);
      showStatus(manual?'Установка возвращена на прежнее место':'Прежняя компоновка восстановлена',true);
      updateButtons();
      arrange.focus();
    } catch (error) {
      showStatus(error.message || 'Ошибка восстановления компоновки',true);
    }
  };

  updateButtons();
  return {
    topologyChanged,
    cancel:cancelJob,
    relocate(id,x,y) {
      const world=getWorld();
      const geometry=captureSchemeLayout(world);
      if(!moveGroup(world,id,x,y))return false;
      cancelJob();
      previous={world,signature:layoutSignature(world),geometry,manual:true};
      showStatus('');
      updateButtons();
      refreshMap(undefined,true);
      return true;
    },
    reset() {
      cancelJob();
      previous = null;
      showStatus('');
      updateButtons();
    }
  };
}
