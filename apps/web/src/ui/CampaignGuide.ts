import { TECHS_BY_ID } from '@meridian/content';
import { orderName } from './cityPlanning.js';
import { getProductionItemCost, isEliminated, researchCost, type GameState, type SimEvent } from '@meridian/sim-core';
import { awaitsOrders, foundingSettler, nextReadyUnit } from './unitSelection.js';
import { paths } from './victoryPaths.js';
import { codexLink } from './codexLinks.js';
import './campaignGuide.css';

const lessons = {
  capital: ['수도 건설', '도시 건설은 이 칸에 정착합니다. 먼저 정착민을 옮겨도 됩니다.'],
  relocate: ['빈 땅 찾기', '이동을 선택해 정착민을 다른 타일로 데려가세요. 도착하면 부지 조사가 갱신됩니다.'],
  results: ['명령의 결과', ''],
  next: ['다음 행동 선택', '수도를 열어 대기열과 작업 토지를 검토하세요. 유닛이 준비되면 탐험에 보낼 수 있습니다.'],
  orders: ['다음 명령 선택', '열려 있는 명령을 고르세요. 지도로 돌아가 나중에 결정해도 됩니다.'],
  research: ['발견 선택', '자세히 보기는 대백과를 엽니다. 연구 시작을 고르거나 조언자 초상을 눌러 조언을 받으세요.'],
  production: ['작업장에 명령', '프로젝트 옆의 대기를 선택하세요. 유닛 옆의 구매는 작업장이 계속 짓는 동안 금으로 즉시 모집합니다. 신전은 문화와 성문법 통찰을 줍니다.'],
  workers: ['토지 작업', '토지를 선택해 시민을 고정하세요. 그 산출이 매 턴 이 도시로 갑니다.'],
  growth: ['타일 개선', '번호 토지를 미리 보고 건설을 선택하세요. 연결된 향신료의 농장은 토지를 작업하지 않아도 교역할 두 번째를 줍니다.'],
  holdings: ['도시 조사 읽기', '도시의 건물과 불가사의를 여기서 확인하세요. 조사는 제국에 연결되는 자원을 나열합니다.'],
  trade: ['상인 보내기', '화폐 이후 여기서 상인을 꾸리고 도달 가능한 도시를 고르세요. 국내 노선은 식량을, 해외 교역은 금을 가져옵니다. 마차는 이동하며 도로를 깝니다.'],
  rail: ['철도 부설 의뢰', '상인을 보내 경로를 포장하세요. 철도와 석탄이 있으면 목적지 옆의 철도 부설 의뢰를 선택하세요. 작업반은 턴당 1타일을 금 8로 깝니다. 병력은 연결된 철도 타일을 이동력 1당 6칸 이동합니다.'],
  loyalty: ['국경 조사 읽기', '조사의 문자를 주변 도시와 맞춰 보세요. 지도에서 주장 보기를 선택해 어떤 이웃이 국경을 압박하는지 확인하세요.'],
  earthworks: ['토목 측량', '대상 언덕이나 산을 선택해 새 지형과 금 가격을 미리 보세요. 자금을 대면 토지가 영구히 바뀌고 기존 개선이 사라집니다.'],
  government: ['득실 저울질', '각 형태가 도시당 매 턴 더하고 빼는 것을 비교하세요. 지금 채택하거나, 나중에 결정을 골라 연구 트리의 정부로 돌아오세요.'],
  upgrades: ['병력 검토', '각 유닛의 가격과 요구 조건을 확인하세요. 이동력을 남긴 채 병력을 데려오면 업그레이드할 수 있습니다. 지도의 유닛 업그레이드로 이 목록을 다시 볼 수 있습니다.'],
  rally: ['병력 모으기', '원하는 유닛을 표시하고 지도에서 목적지를 고르세요. 각자 자기 경로로 갑니다. 외국 도시를 고르면 병력이 근처에 모여 공격 명령을 따로 받습니다.'],
  espionage: ['첩보 임무 계획', '문자 이후 아는 도시를 고르고 실행 전에 수수료·성공률·효과를 비교하세요. 시도는 그 도시를 경계하게 합니다. 우호국과 동맹은 보호됩니다.'],
  units: ['야전 명령', '개활지 타일에는 군사 유닛 하나만 설 수 있습니다(도시는 여러 주둔 가능, 정착민 같은 민간인은 타일 공유 가능). 인접한 준비된 아군 위로 이동하면 자리를 바꾸고, 적에게는 공격 / 사격을 선택하세요.'],
  destination: ['목적지 선택', '파란 타일은 이번 턴 도달 가능, 금색 타일은 인접 아군과 자리 바꾸기입니다. 더 먼 타일을 고르면 행군이 등록됩니다.'],
  turn: ['턴 종료', '턴 종료는 도시들을 일하게 하고 다른 문명들이 행동하게 합니다.'],
  combat: ['승률 확인', '적을 가리키면 지형이 양측에 미치는 영향이 보입니다. 목표가 사거리 안에 있는 동안 승률이 여기 남습니다.'],
  diplomacy: ['외국 궁정 만나기', '궁정 기록은 이 지도자가 합의한 것을 보여 줍니다. 관계를 열어 그들의 호감을 결정하는 요소를 보세요.'],
  council: ['조언자 상담', '초상을 선택해 그 조언자의 제안을 읽으세요. 명령 여부는 당신이 정합니다.'],
  victory: ['승리 경로 선택', '경로를 선택해 승리 조건과 현재 목표를 보세요. 지도에 고정을 눌러 플레이 중 그 목표를 따라가세요.'],
  history: ['사건 다시 보기', '문명을 선택해 그 보고만 보거나, 모든 사건으로 전체 연대기를 읽으세요.'],
  map: ['지도 타일 읽기', '타일 정보는 조사한 칸의 지형·산출·병력을 보여 줍니다.'],
} as const;
type Lesson = keyof typeof lessons;
const reading: Record<Lesson, string> = {
  capital:'growth', relocate:'growth', results:'production', next:'movement', orders:'turns', research:'research', production:'production', workers:'growth', growth:'growth',
  holdings:'roads', trade:'roads', rail:'roads', loyalty:'borders', earthworks:'growth', government:'research', upgrades:'combat',
  rally:'groups', espionage:'diplomacy', units:'movement', destination:'movement', turn:'turns', combat:'combat',
  diplomacy:'diplomacy', council:'turns', victory:'victory', history:'turns', map:'movement',
};
const oldOrder: Lesson[] = ['map','capital','research','production','workers','holdings','units','turn','combat','diplomacy','council','victory','history'];
const byId = (id: string) => document.getElementById(id)!;
const tip = (key: Lesson, targets: string, before?: string) => ({key, targets, before});

export class CampaignGuide {
  private enabled = false;
  firstCampaign = false;
  private seen = new Set<Lesson>();
  private located = new Set<Lesson>();
  private current?: Lesson;
  private inspection?: 'map' | 'combat';
  private marked: HTMLElement[] = [];
  private frame = 0;
  private readonly panel = byId('campaign-guide');
  private readonly locate = document.createElement('button');
  get progress() {
    if (!this.enabled && !this.firstCampaign) return;
    return (this.enabled ? '' : 'off:') + (this.firstCampaign ? 'first:' : 'field:') + [...this.seen].join(',');
  }

  constructor(private readonly state: () => GameState, private readonly selected: () => string | null,
    private readonly markMap: (show: boolean) => void, private readonly tileBounds: () => DOMRect | undefined,
    private readonly locateTile: () => void, private readonly save: () => void, startTour: () => Promise<void>) {
    const routes = byId('guide-victories');
    for (const {name, objective} of Object.values(paths)) {
      const term = document.createElement('dt'), description = document.createElement('dd');
      term.textContent = name;
      description.textContent = objective;
      routes.append(term, description);
    }
    this.locate.type = 'button';
    this.locate.id = 'guide-locate';
    this.locate.className = 'hud-btn hud-btn-primary';
    this.locate.textContent = '보여 주기';
    this.locate.onclick = () => {
      if (!this.current) return;
      this.located.add(this.current);
      this.render();
      if (this.current === 'destination' && this.tileBounds()) {
        this.locateTile();
        return;
      }
      const target = this.marked[0];
      if (target) {
        target.scrollIntoView({block:'nearest', inline:'nearest'});
        if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.tabIndex = -1;
        target.focus({preventScroll:true});
      }
    };
    byId('guide-skip').onclick = () => {
      if (this.current) this.seen.add(this.current);
      const dismissingInspection = this.inspection && this.inspection === this.current;
      const target = dismissingInspection
        ? document.querySelector<HTMLElement>('#app canvas') : this.marked[0];
      if (dismissingInspection) this.inspection = undefined;
      this.render();
      target?.focus({preventScroll: true});
      this.save();
    };
    byId('settings-guide').hidden = false;
    byId('settings-guide').onclick = () => {
      (byId('settings') as HTMLDialogElement).close();
      this.enabled = !this.enabled;
      this.render();
      this.save();
    };
    byId('settings-tour').hidden = false;
    byId('settings-tour').onclick = async () => {
      (byId('settings') as HTMLDialogElement).close();
      await startTour();
      const button = byId('btn-settings');
      (button.getClientRects().length ? button : byId('btn-actions')).focus({preventScroll:true});
    };
    byId('guide-tour').onclick = async () => {
      await startTour();
      byId('btn-found-city').focus({preventScroll:true});
    };
    const observer = new MutationObserver(() => this.schedule());
    for (const dialog of document.querySelectorAll('dialog')) observer.observe(dialog, {attributes:true, attributeFilter:['open']});
    for (const id of ['production-page','citizens-page','trade-page','loyalty-page','holdings-page','growth-preview','growth-plan','city-growth','turn-decisions','map-orders'])
      observer.observe(byId(id), {attributes:true, attributeFilter:['hidden','open']});
    observer.observe(byId('combat-preview'), {attributes:true, attributeFilter:['data-inspecting','class']});
    observer.observe(byId('hud'), {attributes:true, attributeFilter:['inert','aria-busy']});
    observer.observe(byId('tile-readout'), {attributes:true, attributeFilter:['data-empty']});
    document.addEventListener('click', event => {
      if (!this.enabled || !(event.target instanceof Element)) return;
      if (this.current && event.target.closest('[data-guide-target]')) this.located.add(this.current);
      if (event.target.closest('#decision-list button')) this.seen.add('orders');
      if (event.target.closest('#dip-relations summary')) this.seen.add('diplomacy');
      if (event.target.closest('#council-offices button')) this.seen.add('council');
      if (event.target.closest('#victory-close')) this.seen.add('victory');
      this.schedule();
    }, true);
    document.addEventListener('close', event => {
      if (!this.enabled) return;
      if (event.target === byId('event-history')) this.seen.add('history');
      if (event.target === byId('city-modal') && this.current === 'holdings') this.seen.add('holdings');
    }, true);
    document.addEventListener('toggle', () => this.schedule(), true);
    window.addEventListener('resize', () => this.schedule());
  }

  schedule() {
    if (!this.enabled || this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.render(); });
  }

  resetInspection() {
    this.inspection = undefined;
    this.schedule();
  }

  async welcome() {
    const dialog = byId('guide-invitation') as HTMLDialogElement;
    const state = this.state();
    byId('guide-first-turn').textContent = foundingSettler(state)
      ? '도시 건설로 여기에 정착하거나 정착민을 다른 토지로 옮기세요. 그다음 생산과 연구를 선택하세요.' +
        (state.campaignOptions?.startingForces === 'Escorted' ? ' 전사는 탐험하거나 수도를 지킬 수 있습니다.' : '')
      : '수도는 이미 정착했습니다. 지을 것과 연구할 발견을 고르세요. 전사를 탐험에 보낸 뒤 준비되면 턴 종료를 선택하세요.';
    dialog.querySelector('details[open]')?.removeAttribute('open');
    dialog.returnValue = '';
    dialog.showModal();
    dialog.querySelector('.guide-pages')!.scrollTop = 0;
    await new Promise<void>(resolve => dialog.addEventListener('close', () => resolve(), {once:true}));
    return dialog.returnValue === 'guided';
  }

  restore(saved?: string) {
    this.inspection = undefined;
    this.located.clear();
    const off = saved?.startsWith('off:');
    if (off) saved = saved!.slice(4);
    const old = oldOrder.indexOf(saved as Lesson);
    this.firstCampaign = !!saved?.startsWith('first:');
    const field = this.firstCampaign || !!saved?.startsWith('field:');
    this.enabled = !off && (field || old >= 0);
    this.seen = new Set(field
      ? saved!.slice(6).split(',').filter((k): k is Lesson => Object.hasOwn(lessons,k))
      : old >= 0 ? oldOrder.slice(0,old) : []);
    this.render();
  }

  observe(events: SimEvent[]) {
    if (!this.enabled) return;
    if (events.length) this.inspection = undefined;
    const state = this.state(), human = state.civs.find(c => c.isHuman)!;
    for (const e of events) {
      if ('cityId' in e && state.cities[e.cityId]?.ownerCivId === human.id) {
        if (e.type === 'CITY_FOUNDED') this.seen.add('capital');
        if (e.type === 'PRODUCTION_SET' || (e.type === 'QUEUE_CHANGED' && state.cities[e.cityId]!.productionQueue.length)) this.seen.add('production');
        if (e.type === 'WORK_TILE_CHANGED') this.seen.add('workers');
        if (e.type === 'TILE_TERRAFORMED') this.seen.add('earthworks');
        if (e.type === 'RAILWAY_WORK' && e.status === 'commissioned') { this.seen.add('rail'); this.seen.add('trade'); }
        if (e.type === 'CARAVAN_ROUTE' && e.status === 'departed') this.seen.add('trade');
        if (e.type === 'TILE_IMPROVED') this.seen.add('growth');
      }
      if (e.type === 'SPY_RESOLVED' && e.civId === human.id) this.seen.add('espionage');
      if (e.type === 'GOVERNMENT_ADOPTED' && e.civId === human.id) this.seen.add('government');
      if (e.type === 'RALLY_ORDERED' && [...e.moving,...e.arrived].some(id => state.units[id]?.ownerCivId === human.id)) this.seen.add('rally');
      if (e.type === 'TECH_SELECTED' && e.civId === human.id) this.seen.add('research');
      if (e.type === 'TURN_ENDED' && e.civId === human.id) this.seen.add('turn');
      if ('unitId' in e && state.units[e.unitId]?.ownerCivId === human.id) {
        if (e.type === 'UNIT_UPGRADED') this.seen.add('upgrades');
        if (e.type === 'UNIT_MOVED') this.seen.add('destination');
        if (e.type === 'UNIT_MOVED' || e.type === 'UNIT_FORTIFIED' || e.type === 'UNIT_REST_CHANGED' || e.type === 'UNIT_SKIPPED') this.seen.add('units');
      }
    }
    this.schedule();
  }

  private context(dialog?: string) {
    const state = this.state(), opening = this.firstCampaign && state.turn <= 3;
    const settled = opening && state.turn >= 2 && Object.values(state.cities).some(city =>
      city.ownerCivId === state.civs[state.activeCivIndex]?.id && city.isCapital);
    const milestone = settled ? (state.turn === 2 ? 'results' : 'next') : undefined;
    const step = milestone && !this.seen.has(milestone) ? milestone : undefined;
    switch (dialog) {
      case 'turn-decisions': return tip(step ?? 'orders','#decision-list button','#decision-list');
      case 'tech-modal': return tip('research','.tech-card.available .tech-choice','.tree-scroll');
      case 'city-modal':
        if (!byId('trade-page').hidden) {
          if (document.getElementById('city-rail-office') && !this.seen.has('rail'))
            return tip('rail',document.querySelector('#city-caravans [data-city-action^="rail-"]:enabled')
              ? '#city-caravans [data-city-action^="rail-"]:enabled' : '#city-rail-office','#city-caravans');
          return tip('trade','#city-caravans','#city-caravans');
        }
        if (!byId('loyalty-page').hidden) return tip('loyalty','#loyalty-locate','#loyalty-chart');
        if (!byId('holdings-page').hidden) return tip('holdings','#city-survey','#city-survey');
        if (!byId('citizens-page').hidden) {
          if (!byId('growth-plan').hidden && byId('city-earthworks').getAttribute('aria-pressed') === 'true') {
            if (!byId('growth-preview').hidden) return tip('earthworks','[data-city-action="fund-earthworks"]','#growth-preview');
            return tip('earthworks','#city-territory button:enabled','#growth-plan');
          }
          if (!byId('growth-preview').hidden) return tip('growth','[data-city-action="build-improvement"]','#growth-preview');
          if (!byId('growth-plan').hidden) return tip('growth','#growth-advice button, #city-territory button:enabled','#growth-plan');
          return tip('workers','#city-territory button:enabled','#city-territory');
        }
        return tip('production','#city-build-list [data-city-action^="add-"]:enabled','#city-build-list');
      case 'government-choice': return tip('government','.government-options button','.government-options');
      case 'era-dispatch': return tip('upgrades','#era-instructions','#era-instructions');
      case 'rally-roster': return tip('rally','#rally-military','#rally-list');
      case 'diplomacy':
        if (byId('dip-espionage').hasAttribute('open')) return tip('espionage','#spy-brief','#spy-brief');
        return tip('diplomacy','#dip-relations summary','#dip-relations');
      case 'advisor-council': return tip('council','#council-offices button','#council-offices');
      case 'victory-screen': return tip('victory','#victory-paths','#victory-tracks');
      case 'event-history': return tip('history','.chronicle-pages','.chronicle-pages');
      case undefined: break;
      default: return;
    }
    if (!byId('map-orders').hidden) return;
    const selected = this.selected();
    const unit = selected ? state.units[selected] : undefined;
    // Once opened, a field note must survive the pointer's journey off the map to Dismiss.
    if (unit && !this.seen.has('combat') && (this.inspection === 'combat' || byId('combat-preview').hasAttribute('data-inspecting'))) {
      this.inspection = 'combat';
      return tip('combat','#combat-preview:not(.hidden)','#combat-preview');
    }
    if (byId('btn-attack').getAttribute('aria-pressed') === 'true' && unit) return;
    if (byId('btn-move').getAttribute('aria-pressed') === 'true' && awaitsOrders(unit)) return tip('destination','#btn-move');
    const slot = opening ? '#combat-preview' : undefined;
    if (unit && foundingSettler(state)?.id === unit.id && awaitsOrders(unit)) {
      if ((byId('btn-found-city') as HTMLButtonElement).disabled) return tip('relocate','#btn-move',slot);
      return tip('capital','#btn-found-city',slot);
    }
    if (step === 'results') return tip(step,'#btn-tech',slot);
    if (step === 'next') return tip(step,awaitsOrders(unit) ? '#btn-move' : '#btn-end-turn',slot);
    if (awaitsOrders(unit)) return tip('units','#btn-move',slot);
    const ready = nextReadyUnit(state,null);
    if (!ready) return tip(byId('turn-order-count').hidden ? 'turn' : 'orders','#btn-end-turn',slot);
    if (opening && !unit && state.civs.find(c => c.isHuman)?.activeTechId)
      return tip('units','#btn-end-turn',slot);
    if (!unit && !this.seen.has('map') && (this.inspection === 'map' || !byId('tile-readout').hasAttribute('data-empty'))) {
      this.inspection = 'map';
      return tip('map','#tile-readout:not([data-empty])','#combat-preview');
    }
  }

  render() {
    // Keep the field note in its parent dialog so closing a linked article restores keyboard focus.
    if (this.enabled && byId('codex-modal').hasAttribute('open') && this.panel.closest('dialog[open]')) return;
    this.marked.forEach(el => {
      el.removeAttribute('data-guide-target');
      const ids = (el.getAttribute('aria-describedby') ?? '').split(' ').filter(id => id && id !== 'guide-text');
      if (ids.length) el.setAttribute('aria-describedby',ids.join(' '));
      else el.removeAttribute('aria-describedby');
    });
    this.marked = [];
    const hud = byId('hud'), state = this.state();
    const human = state.civs.find(c => c.isHuman)!;
    const dialog = document.activeElement?.closest('dialog[open]') ?? [...document.querySelectorAll('dialog[open]')].at(-1);
    // A new era and government choice accept player input before end-turn processing finishes.
    const turnBriefing = dialog?.id === 'government-choice' || dialog?.id === 'era-dispatch';
    const active = this.enabled && !state.winner && !isEliminated(state,human) && (turnBriefing || (!hud.inert && !hud.hasAttribute('aria-busy'))) &&
      !document.querySelector(':popover-open:not(#map-tooltip)');
    const hint = active ? this.context(dialog?.id) : undefined;
    if (hint && !this.seen.has(hint.key))
      this.marked = [...document.querySelectorAll<HTMLElement>(hint.targets)].filter(el => el.getClientRects().length > 0);
    const docked = hint && hint.key === this.inspection;
    this.current = this.marked.length || docked ? hint?.key : undefined;
    this.markMap(this.current === 'destination');
    byId('settings-guide').textContent = this.enabled ? '튜토리얼 힌트 끄기' : '튜토리얼 힌트 켜기';
    // Only a map briefing needs a locator. Inline hints already sit beside their controls.
    const briefing = !!this.current && !dialog && !hint?.before && !this.located.has(this.current);
    if (briefing) {
      this.locate.textContent = '보여 주기';
      if (!this.locate.isConnected) this.panel.append(this.locate);
    } else this.locate.remove();
    if (!hint || !this.current) { this.panel.hidden = true; return; }
    const slot = hint.before ? document.querySelector(hint.before)! : byId('guide-map-slot');
    if (this.panel.nextElementSibling !== slot) slot.before(this.panel);
    this.panel.hidden = false;
    this.panel.dataset.lesson = this.current;
    this.panel.classList.toggle('briefing', briefing);
    this.panel.classList.toggle('on-map', !briefing && !hint.before);
    if (briefing || hint.before) {
      this.panel.style.removeProperty('top');
      this.panel.style.removeProperty('left');
    }
    let [title, copy]: [string, string] = [...lessons[this.current]];
    const opening = this.firstCampaign && state.turn <= 3;
    this.panel.toggleAttribute('data-opening',opening);
    const tour = byId('guide-tour');
    tour.hidden = !(opening && this.current === 'capital');
    if (opening && this.current === 'capital')
      copy = '여기에 정착하거나, 이동을 선택해 다른 타일을 조사하세요.';
    if (this.current === 'orders' && !dialog)
      copy = '오른쪽 아래의 행동을 선택해 다음 명령을 여세요.';
    if (opening && this.current === 'production')
      copy = '각 프로젝트의 효과와 소요 시간을 비교하세요. 대기를 선택해 시작하세요.';
    if (opening && this.current === 'units') {
      title = '유닛으로 탐험';
      copy = this.selected() ? '이동을 선택한 뒤 가까운 파란 타일을 골라 수도 주변을 탐험하세요.' :
        '오른쪽 아래의 명령 내리기를 선택해 준비된 유닛을 고르세요.';
    }
    if (opening && this.current === 'destination')
      copy = '보여 주기를 선택해 도달 가능한 타일을 찾으세요. 그 타일을 선택해 유닛을 보내세요.';
    if (this.current === 'next' && dialog?.id === 'turn-decisions') {
      const city = Object.values(state.cities).find(c => c.ownerCivId === human.id && !c.productionQueue.length &&
        c.lastCompletedProduction && c.lastCompletedProduction.turn >= state.turn - 1);
      copy = city?.lastCompletedProduction
        ? `${city.name}이(가) ${orderName(city.lastCompletedProduction)}을(를) 완료했습니다. 다음 프로젝트를 고르거나 지도로 돌아가 탐험하세요.`
        : '열려 있는 명령을 골라 다음 목표를 정하거나, 지도로 돌아가 탐험하세요.';
    }
    if (this.current === 'results') {
      const capital = Object.values(state.cities).find(c => c.ownerCivId === human.id && c.isCapital);
      const project = capital?.productionQueue[0];
      const tech = human.activeTechId && TECHS_BY_ID[human.activeTechId];
      const production = capital && project
        ? `${capital.name}: ${orderName(project)} 생산 ${capital.productionProgress}/${getProductionItemCost(project.kind,project.id,human)}.`
        : capital?.lastCompletedProduction ? `${capital.name} finished ${orderName(capital.lastCompletedProduction)}.` : '수도를 열어 프로젝트를 선택하세요.';
      const science = tech ? `${tech.name}: 과학 ${human.techProgress}/${researchCost(human,tech,state)}.` : '연구를 열어 발견을 선택하세요.';
      copy = production + ' ' + science;
    }
    if (this.current === 'research' && human.activeTechId)
      copy = '자세히 보기는 대백과를 엽니다. 연구 전환으로 발견을 바꾸거나 조언자 초상을 눌러 조언을 받으세요.';
    if (this.current === 'earthworks' && !byId('growth-preview').hidden)
      copy = '산출과 방어 엄폐를 비교하세요. 금을 쓰면 이 변경이 영구적이 됩니다. 미리보기를 나가면 토지가 그대로 유지됩니다.';
    if (this.current === 'growth' && !byId('growth-preview').hidden)
      copy = '산출 변화를 비교한 뒤 건설을 선택해 선택한 토지에 이 성장 기회를 쓰세요.';
    if (opening && this.current === 'destination' && this.located.has('destination'))
      copy = '표시된 타일을 선택해 이동하세요. 지도에 초점이 있으면 Enter를 누르세요.';
    if (this.current === 'destination' && !this.tileBounds())
      copy = '파랗게 물든 타일을 골라 이번 턴에 이동하거나, 더 먼 목적지를 골라 여러 턴 행군하세요.';
    const guideReading = byId('guide-reading');
    const article = opening && this.current === 'capital' ? undefined : reading[this.current];
    guideReading.hidden = !article;
    if (article) {
      const key = 'mechanics/' + article;
      if (guideReading.firstElementChild?.getAttribute('data-codex') !== key) guideReading.replaceChildren(codexLink(key));
    }
    if (byId('guide-heading').textContent !== title) byId('guide-heading').textContent = title;
    if (byId('guide-text').textContent !== copy) byId('guide-text').textContent = copy;
    for (const el of this.marked) {
      el.dataset.guideTarget = '';
      el.setAttribute('aria-describedby', [el.getAttribute('aria-describedby'),'guide-text'].filter(Boolean).join(' '));
    }
    if (!briefing && !hint.before) {
      if (this.current === 'destination') this.trackTile();
      else this.place(this.marked[0]!.getBoundingClientRect());
    }
  }

  trackTile() {
    if (this.current !== 'destination' || !this.located.has('destination')) return;
    const tile = this.tileBounds();
    const visible = tile && tile.top >= 0 && tile.bottom <= innerHeight && tile.left >= 0 && tile.right <= innerWidth;
    if (tile && !visible) {
      if (!this.locate.isConnected) {
        this.locate.textContent = '타일 찾기';
        this.panel.append(this.locate);
      }
    } else this.locate.remove();
    this.place(visible ? tile : this.marked[0]!.getBoundingClientRect());
  }

  private place(box: DOMRect) {
    const center = box.left + box.width / 2;
    const left = Math.max(8, Math.min(innerWidth - this.panel.offsetWidth - 8, center - this.panel.offsetWidth / 2));
    const above = box.top >= this.panel.offsetHeight + 20;
    this.panel.style.left = left + 'px';
    this.panel.style.top = (above ? box.top - this.panel.offsetHeight - 10 : box.bottom + 10) + 'px';
    this.panel.style.setProperty('--guide-pointer', Math.max(14, Math.min(this.panel.offsetWidth - 14, center - left)) + 'px');
    this.panel.dataset.side = above ? 'above' : 'below';
  }
}
