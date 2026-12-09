import { UNITS_BY_ID } from '@meridian/content';
import { canRally, knowsCity, type GameState, type GridCoord, type SimEvent } from '@meridian/sim-core';
import { unitPortrait } from './unitArt.js';
import { unitStatus } from './unitSelection.js';
import './rallyOrders.css';

export function bindRallyOrders(getState: () => GameState, current: () => string | null, available: () => boolean,
  mark: (ids: Set<string>, picking: boolean, target?: GridCoord) => void,
  order: (ids: string[], target: GridCoord) => SimEvent[] | undefined) {
  const dialog = document.querySelector<HTMLDialogElement>('#rally-roster')!;
  const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
  const panel = document.getElementById('rally-order')!, list = document.getElementById('rally-list')!;
  const heading = document.getElementById('rally-heading')!, message = document.getElementById('rally-message')!;
  const selected = new Set<string>();
  let picking = false;
  function close() {
    if (panel.hidden && !dialog.open && !selected.size) return;
    panel.hidden = true;
    picking = false;
    selected.clear();
    mark(selected,false);
    if (dialog.open) dialog.close();
  }
  function showRoster() {
    if (!available()) return;
    const state = getState(), owner = state.civs[state.activeCivIndex]!;
    const units = Object.values(state.units).filter(u => u.ownerCivId === owner.id);
    const cities = Object.values(state.cities).filter(c => c.ownerCivId === owner.id);
    const rows = units.map(unit => {
      const def = UNITS_BY_ID[unit.typeId]!, row = document.createElement('button');
      row.type = 'button'; row.className = 'rally-row'; row.dataset.unit = unit.id;
      row.disabled = !canRally(unit);
      const portrait = document.createElement('img'); portrait.src = unitPortrait(unit.typeId,unit.isArmy); portrait.alt = '';
      const name = document.createElement('strong'), info = document.createElement('small'), copy = document.createElement('span');
      name.textContent = def.name + (unit.isArmy ? ' 군단' : '');
      const pos = unit.pos, city = cities.find(c => c.pos.x === pos.x && c.pos.y === pos.y);
      info.textContent = (city?.name ?? '타일 (' + pos.x + ', ' + pos.y + ')') + ' · ' + unitStatus(unit);
      const check = document.createElement('b'); check.className = 'rally-check'; check.ariaHidden = 'true';
      copy.append(name,info); row.append(portrait,copy,check);
      row.onclick = () => { if (selected.has(unit.id)) selected.delete(unit.id); else selected.add(unit.id); refresh(); };
      return row;
    });
    function refresh() {
      for (const row of rows) {
        const checked = selected.has(row.dataset.unit!);
        row.setAttribute('aria-pressed', String(checked));
        row.querySelector('b')!.textContent = checked ? '✓' : '';
      }
      document.getElementById('rally-count')!.textContent = selected.size + ' 선택됨';
      button('rally-pick').disabled = !selected.size;
      button('rally-clear').disabled = !selected.size;
    }
    button('rally-military').onclick = () => {
      selected.clear();
      for (const u of units) if (canRally(u) && UNITS_BY_ID[u.typeId]!.attack > 0) selected.add(u.id);
      refresh();
    };
    button('rally-clear').onclick = () => { selected.clear(); refresh(); };
    list.replaceChildren(...rows);
    refresh();
    dialog.showModal();
  }
  button('btn-rally').onclick = () => {
    if (!available()) return;
    selected.clear();
    const id = current(), unit = id && getState().units[id];
    if (unit && canRally(unit)) selected.add(unit.id);
    showRoster();
  };
  dialog.querySelector<HTMLButtonElement>('[data-close]')!.onclick = close;
  dialog.oncancel = e => { e.preventDefault(); close(); };
  button('rally-edit').onclick = showRoster;
  button('rally-dismiss').onclick = close;
  function chooseDestination() {
    picking = true; panel.hidden = false;
    heading.textContent = '집결 · ' + selected.size + ' 선택됨';
    message.textContent = '타일이나 도시를 고르세요. 병력은 외국 도시 밖에 모여 공격 명령을 기다립니다.';
    button('rally-edit').hidden = false;
    button('rally-dismiss').textContent = '취소';
    if (dialog.open) dialog.close();
    mark(selected,true);
    document.querySelector<HTMLCanvasElement>('#app canvas')?.focus({preventScroll:true});
  }
  button('rally-pick').onclick = chooseDestination;
  return {close, toggleUnits(ids: string[]) {
    if (!available()) return;
    const units = ids.filter(id => {
      const u = getState().units[id];
      return u && canRally(u);
    });
    if (!units.length) return;
    if (!picking) {
      selected.clear();
      const id = current(), u = id && getState().units[id];
      if (u && canRally(u) && !units.includes(u.id)) selected.add(u.id);
    }
    const remove = units.every(id => selected.has(id));
    for (const id of units) { if (remove) selected.delete(id); else selected.add(id); }
    if (!selected.size) { close(); return; }
    chooseDestination();
  }, send(target: GridCoord) {
    if (!picking || !available()) return;
    const result = order([...selected], target)?.find(e => e.type === 'RALLY_ORDERED');
    if (!result) return;
    const state = getState(), civ = state.civs[state.activeCivIndex]!;
    const city = Object.values(state.cities).find(c => c.pos.x === target.x && c.pos.y === target.y && knowsCity(civ,c,state.map.width));
    heading.textContent = '집결 · ' + (city?.name ?? '타일 (' + target.x + ', ' + target.y + ')');
    const parts = [];
    if (result.moving.length) parts.push(result.moving.length + ' 행군 중');
    if (result.arrived.length) parts.push(result.arrived.length + ' 위치 도착');
    if (result.blocked.length) parts.push('경로 없음: ' + result.blocked.map(id => UNITS_BY_ID[state.units[id]!.typeId]!.name).join(', '));
    message.textContent = parts.join(' · ');
    picking = false;
    button('rally-dismiss').textContent = '완료';
    mark(new Set([...result.moving,...result.arrived]),false,target);
  }};
}
