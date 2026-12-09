import { CIVS_BY_ID, TECHS_BY_ID, UNITS_BY_ID } from '@meridian/content';
import { unitUpgradeRoster, type GameState, type SimEvent } from '@meridian/sim-core';
import { campaignDate } from './campaignYear.js';
import { eraBonus, eras } from './codexEntries.js';
import { describeRefit } from './unitSelection.js';
import { unitPortrait } from './unitArt.js';
import './eraDispatch.css';

export function showEraDispatch(
  getState: () => GameState,
  upgrade: (unitId: string, target: string) => {events: SimEvent[]; recordError: string | undefined},
  arrival: boolean,
  save?: () => Promise<void>,
) {
  const dialog = document.querySelector<HTMLDialogElement>('#era-dispatch')!;
  const state = getState(), human = state.civs[state.activeCivIndex]!, nation = CIVS_BY_ID[human.templateId]!;
  const era = eras[human.era - 1]!, key = era.toLowerCase() as keyof typeof nation.eraBonuses;
  const title = document.getElementById('era-title')!, finish = dialog.querySelector<HTMLButtonElement>('#era-continue')!;
  const receipt = document.getElementById('era-result')!;
  title.textContent = arrival ? '' + era + ' 시대' : '병력 검토';
  document.getElementById('era-date')!.textContent = nation.name + ' · ' + campaignDate(state) + ' · 턴 ' + state.turn;
  dialog.querySelector<HTMLImageElement>('#era-seal')!.src = '/assets/ui/eras/frames/era_' + key + '.png';
  document.getElementById('era-arrival')!.hidden = !arrival;
  if (arrival) {
    dialog.querySelector<HTMLImageElement>('#era-painting')!.src = '/assets/ui/eras/' + key + '-panorama.webp';
    document.getElementById('era-bonus')!.textContent = TECHS_BY_ID[human.pendingEraTech!]!.name +
      '이(가) 이끕니다: ' + nation.name + ' — 진입: ' + era + ' 시대. ' + eraBonus(nation, era) + '.';
  }
  receipt.textContent = '';
  finish.textContent = arrival ? 'Continue' : '지도로 돌아가기';
  finish.onclick = () => dialog.close();
  let pending = false;
  dialog.oncancel = event => { if (pending) event.preventDefault(); };
  function render() {
    const live = getState(), civ = live.civs[live.activeCivIndex]!;
    const roster = unitUpgradeRoster(live, civ.id);
    document.getElementById('era-gold')!.textContent = civ.gold.toLocaleString('en-US') + ' 금';
    const help = document.getElementById('era-instructions')!;
    help.textContent = '본국 영토에서 업그레이드하세요. 유닛은 체력과 경험을 유지하고 남은 이동력을 소모합니다.';
    if (!roster.length) {
      const next = Object.values(live.units).filter(u => u.ownerCivId === civ.id)
        .map(u => UNITS_BY_ID[u.typeId]!).filter(u => u.upgradesTo)
        .map(from => ({from, to: UNITS_BY_ID[from.upgradesTo!]!}))
        .sort((a,b) => a.to.era - b.to.era || a.to.cost - b.to.cost)[0];
      help.textContent = next?.to.unlockTech ? '연구: ' + TECHS_BY_ID[next.to.unlockTech]!.name + ' — 업그레이드 대상: ' +
        next.from.name + ' → ' + next.to.name + '.' : '현재 병력에는 더 이상의 업그레이드가 없습니다.';
    }
    const cities = Object.values(live.cities);
    document.getElementById('era-units')!.replaceChildren(...roster.map(({unit,target,costGold,reason}) => {
      const row = document.createElement('li'), portrait = document.createElement('img'), copy = document.createElement('div');
      portrait.src = unitPortrait(target.id, unit.isArmy); portrait.alt = '';
      const name = document.createElement('strong'), detail = document.createElement('small');
      const current = UNITS_BY_ID[unit.typeId]!, strength = document.createElement('span');
      name.textContent = current.name + (unit.isArmy ? ' 군단' : '') + ' → ' + target.name;
      strength.textContent = describeRefit(current,target,unit.isArmy);
      const city = cities.find(c => c.pos.x === unit.pos.x && c.pos.y === unit.pos.y);
      detail.textContent = (city?.name ?? '타일 (' + unit.pos.x + ', ' + unit.pos.y + ')') + ' · ' +
        (unit.veteranTier ? '베테랑 ' + unit.veteranTier + ' · ' : '') + unit.hp + '/' + unit.maxHp + ' 체력' + (reason ? ' · ' + reason : '');
      copy.append(name,strength,detail);
      const buy = document.createElement('button');
      buy.className = 'hud-btn'; buy.disabled = !!reason; buy.textContent = '업그레이드 · ' + costGold + ' 금';
      buy.setAttribute('aria-label', name.textContent + ', ' + detail.textContent + ', 업그레이드 비용 ' + costGold + ' 금');
      buy.onclick = async () => {
        if (pending) return;
        const {events, recordError} = upgrade(unit.id,target.id);
        if (recordError !== undefined) {
          receipt.textContent = '명령이 기록되지 않았습니다. 유닛이 업그레이드되지 않았습니다. ' + recordError;
        } else if (!events.some(e => e.type === 'UNIT_UPGRADED' && e.unitId === unit.id)) {
          receipt.textContent = '업그레이드 불가. 현재 요구 조건을 검토하세요.';
        } else {
          const success = target.name + ' 개장, 비용 ' + costGold + ' 금.';
          if (save) {
            pending = true;
            for (const button of dialog.querySelectorAll('button')) button.disabled = true;
            receipt.textContent = '개장 저장 중…';
            try {
              await save();
              receipt.textContent = success;
            } catch {
              receipt.textContent = '개장은 적용되었으나 저장하지 못했습니다. 저장을 눌러 다시 시도하세요.';
            } finally {
              pending = false;
              finish.disabled = false;
            }
          } else {
            receipt.textContent = success;
          }
        }
        render();
        (dialog.querySelector<HTMLButtonElement>('#era-units button:enabled') ?? finish).focus({preventScroll:true});
      };
      row.append(portrait,copy,buy);
      return row;
    }));
  }
  render();
  const done = new Promise<void>(resolve => dialog.addEventListener('close', () => resolve(), {once:true}));
  dialog.showModal();
  dialog.querySelector('.era-pages')!.scrollTop = 0;
  title.focus({preventScroll:true});
  return done;
}
