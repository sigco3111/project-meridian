import type { GameState } from '@meridian/sim-core';
import { cityPlans, inTurns, orderName, type CityPage } from './cityPlanning.js';
import { programReward } from './cityPrograms.js';
import { holdingText, resourceLedger } from './resourceGuide.js';
import './cityOverview.css';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

export class CityOverview {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#city-overview')!;
  private previous?:GameState;

  constructor(private state:() => GameState, private visit:(cityId:string, page:CityPage) => void) {
    this.dialog.querySelector<HTMLButtonElement>('[data-close]')!.onclick = () => this.dialog.close();
    this.dialog.addEventListener('close', () => {
      if (this.dialog.open) return;
      this.previous = undefined;
      document.getElementById('overview-cities')!.replaceChildren();
      document.getElementById('overview-position')!.textContent = '';
      if (document.activeElement === document.body && !document.querySelector('dialog[open]'))
        document.getElementById('btn-city-overview')?.focus({preventScroll:true});
    });
  }

  open() {
    if (!this.dialog.open) this.dialog.showModal();
    this.previous = undefined;
    this.render();
    this.dialog.querySelector('.folio-body')!.scrollTop = 0;
  }

  render() {
    const state = this.state();
    if (!this.dialog.open || state === this.previous) return;
    this.previous = state;
    const plans = cityPlans(state);
    const needed = plans.filter(row => row.priority < 3).length;
    document.getElementById('overview-position')!.textContent = '턴 ' + state.turn + ' · ' +
      plans.length + (plans.length === 1 ? '개 도시' : '개 도시') + (needed ? ' · ' + needed + ' 필요' + (needed === 1 ? 's' : '') + ' 주의' : '');
    document.getElementById('overview-order')!.textContent = plans.length
      ? '주의가 필요한 도시가 먼저, 그다음 현재 속도에서 가장 가까운 성과 순입니다.' : '정착민으로 도시를 세워 첫 프로젝트를 고르세요.';
    document.getElementById('overview-columns')!.hidden = !plans.length;
    const list = document.getElementById('overview-cities')!;
    const focus = this.dialog.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.overviewKey : undefined;
    list.replaceChildren(...plans.map(({city,project,items,output}) => {
      const row = element('li');
      row.dataset.city = city.id;
      const identity = element('div');
      identity.className = 'overview-identity';
      identity.append(element('h3',city.name), element('small',(city.isCapital ? '수도 · ' : '') + '인구 ' + city.population),
        element('small',output + ' 턴당 생산'));
      const link = (page:CityPage, label:string, key:string) => {
        const button = element('button',label);
        button.type = 'button';
        button.className = 'overview-link';
        button.dataset.overviewKey = city.id + '-' + key;
        button.setAttribute('aria-label',label + ' — 도시: ' + city.name);
        button.onclick = () => {
          const current = this.state();
          if (!current.civs.some(c => c.isHuman && current.cities[city.id]?.ownerCivId === c.id)) { this.render(); return; }
          this.dialog.close();
          this.visit(city.id,page);
        };
        return button;
      };
      const work = element('div');
      work.className = 'overview-production';
      const production = link('production',project.label,'production');
      if (project.needsOrder) production.classList.add('overview-attention');
      const reward = city.productionQueue[0] && programReward(city.productionQueue[0].id);
      const estimate = project.turns === null ? project.detail : [inTurns(project.turns),reward].filter(Boolean).join(' · ');
      work.append(production,element('small',estimate));
      if (city.productionQueue.length > 1)
        work.append(element('small','그다음 ' + orderName(city.productionQueue[1]!) +
          (city.productionQueue.length > 2 ? ' · +' + (city.productionQueue.length-2) + ' 대기 중' : '')));
      const outlook = element('ul');
      outlook.className = 'overview-outlook';
      for (const [index,item] of items.entries()) {
        const entry = element('li');
        const button = link(item.page,item.label + (item.turns === undefined ? '' : ' · ' + inTurns(item.turns).toLowerCase()),item.page + index);
        if (item.urgent) button.classList.add('overview-attention');
        entry.append(button);
        outlook.append(entry);
      }
      row.append(identity,work,outlook);
      return row;
    }));
    this.renderResources(state);
    if (focus) (list.querySelector<HTMLElement>('[data-overview-key="' + CSS.escape(focus) + '"]') ??
      this.dialog.querySelector<HTMLButtonElement>('[data-close]'))?.focus({preventScroll:true});
  }

  /** What the empire holds, what each copy does, the spares it can trade and what it still lacks. */
  private renderResources(state:GameState) {
    const player = state.civs.find(c => c.isHuman);
    const section = document.getElementById('overview-resources')!;
    section.hidden = !player;
    if (!player) return;
    const ledger = resourceLedger(state,player.id);
    const rows = ledger.held.map(h => {
      const row = element('li');
      row.dataset.resource = h.id;
      const name = element('strong',h.name);
      row.append(name,element('span',' · ' + h.effect + ' · ' + holdingText(h)));
      if (h.spare) row.classList.add('overview-spare');
      return row;
    });
    if (!rows.length) rows.push(element('li','연결된 사치품·전략 자원이 아직 없습니다. 국경 안에서 도시가 닿는 매장지가 1개를 공급합니다.'));
    document.getElementById('overview-resource-list')!.replaceChildren(...rows);
    const missing:string[] = [];
    if (ledger.missingLuxuries.length)
      missing.push('없는 사치품, 각각 모든 도시 행복도 상한 +1: ' + ledger.missingLuxuries.join(', ') + '.');
    for (const b of ledger.blocked) missing.push('없으면 ' + b.name + ' 다음을 생산할 수 없습니다: ' + b.units.join(', ') + '.');
    document.getElementById('overview-resource-missing')!.textContent = missing.join(' ');
  }
}
