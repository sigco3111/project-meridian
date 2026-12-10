import { orderName, productionForecast, productionRate, turnsToFinish, type CityPage } from './cityPlanning.js';
import { supplyPartner } from './productionSupply.js';
import { programReward, projectArt } from './cityPrograms.js';
import { insightNote } from './insightNote.js';
import { BUILDINGS_BY_ID, CARAVANS, CIVS_BY_ID, EARTHWORKS_TECH, IMPROVEMENTS_BY_ID, RESOURCES_BY_ID, TERRAIN_BY_ID, UNITS_BY_ID } from '@meridian/content';
import {
  improvementRecommendations, productionRecommendations, productionGoldPrice, cityWorkforce, computeCityYields, foodToGrow, getAvailableBuilds,
  caravanFleet, caravanDestinations, caravanReturns, caravanService, railwayQuote, freightPowered, terraformPlots, tileYields, depositCopies,
  getProductionItemCost, growthPlots, isProductionAvailable, type City, type Civilization, type GameCommand, type GameState,
  greatPersonThreshold, type ResourceId,
} from '@meridian/sim-core';
import { CartographyDropdown } from './CartographyDropdown.js';
import { cityOutlook, renderLoyalty } from './loyaltySurvey.js';
import { art, entries, eras, ERA_KO, wonderKey } from './codexEntries.js';
import { advisorSeal } from './advisorSeal.js';
import { offices, portrait } from './AdvisorCouncil.js';
import { unitPortrait } from './unitArt.js';
import './cityScreen.css';

const asset = (name: string) => '/assets/city-ledger/' + name + '.webp';
const improvementArt = (key: string) => '/assets/improvements/' + key + '.webp';
const yieldNames = {food: 'food', prod: 'production', trade: 'trade'};
const id = (name: string) => document.getElementById(name)!;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
function image(src: string) {
  const img = el('img');
  img.src = src;
  img.alt = '';
  return img;
}
function progress(label: string, value: number, max: number) {
  const bar = el('progress');
  bar.max = max;
  bar.value = value;
  bar.setAttribute('aria-label', label);
  return bar;
}
function action(text: string, label: string, key: string, click: () => void) {
  const btn = el('button', text);
  btn.type = 'button';
  btn.className = 'hud-btn';
  btn.setAttribute('aria-label', label);
  btn.dataset.tip = label;
  btn.dataset.cityAction = key;
  btn.onclick = click;
  return btn;
}
function entry(name: string, detail: string, src?: string, stats?: string) {
  const row = el('div');
  row.className = 'city-entry';
  if (src) row.append(image(src));
  const copy = el('div');
  copy.append(el('strong', name), el('small', detail));
  if (stats) copy.append(el('small', stats));
  row.append(copy);
  return row;
}
export class CityScreen {
  private cityId = '';
  private section = 'production';
  private previewPlot = '';
  private earthworks = false;
  private confirmKey = '';
  private readonly dialog = document.querySelector<HTMLDialogElement>('#city-modal')!;
  private readonly focus = document.querySelector<CartographyDropdown>('#city-focus')!;
  private readonly filter = document.querySelector<CartographyDropdown>('#city-filter')!;

  private requireConfirm(key: string, run: () => void) {
    if (this.confirmKey === key) {
      this.confirmKey = '';
      run();
      return;
    }
    this.confirmKey = key;
    this.render();
  }

  private clearConfirm() {
    this.confirmKey = '';
  }

  constructor(private readonly dispatch: (cmd: GameCommand) => unknown, private readonly state: () => GameState,
    private readonly surveyMap:(home:City,target:City)=>void,
    private readonly locateDeposit:(pos:{x:number;y:number})=>void,
    private readonly negotiateSupply:(partner:string,resource:ResourceId)=>void) {
    id('btn-close-city').onclick = () => this.dialog.close();
    id('city-earthworks').onclick = () => {
      this.earthworks = !this.earthworks;
      this.previewPlot = '';
      id('growth-result').textContent = '';
      this.render();
    };
    this.dialog.onclick = e => { if (e.target === this.dialog) this.dialog.close(); };
    for (const btn of this.dialog.querySelectorAll<HTMLButtonElement>('[data-section]')) {
      btn.onclick = () => {
        this.clearConfirm();
        this.section = btn.dataset.section!;
        this.render();
        id('city-pages').scrollTop = 0;
      };
    }
    this.focus.configure('도시 중점', [['balanced', '균형'], ['food', '식량'], ['production', '생산'], ['trade', '교역']]);
    this.focus.onchange = () => this.dispatch({ type: 'SET_CITY_FOCUS', cityId: this.cityId, focus: this.focus.value as City['focus'] });
    this.filter.configure('건설 목록 필터', [['all', '모든 항목'], ['unit', 'Units'], ['building', 'Buildings'], ['wonder', '불가사의와 프로젝트']]);
    this.filter.onchange = () => this.render();
    id('btn-rush-buy').onclick = () => this.requireConfirm('rush', () => this.dispatch({ type: 'RUSH_BUY', cityId: this.cityId }));
  }

  open(cityId: string, section: CityPage = 'production') {
    this.clearConfirm();
    this.earthworks = false;
    this.cityId = cityId;
    id('city-purchase-receipt').textContent = '';
    this.section = section;
    this.previewPlot = '';
    id('growth-result').textContent = '';
    this.filter.value = 'all';
    if (!this.dialog.open) this.dialog.showModal();
    this.render();
    id('city-pages').scrollTop = 0;
  }

  showPurchase(cityId: string, message: string) {
    if (this.dialog.open && this.cityId === cityId) id('city-purchase-receipt').textContent = message;
  }

  reviewProduction(cityId: string, itemId: string) {
    this.open(cityId);
    const id = CSS.escape(itemId);
    const target = this.dialog.querySelector<HTMLElement>('[data-queued-project="' + id + '"]') ??
      this.dialog.querySelector<HTMLButtonElement>('[data-city-action="add-' + id + '"]');
    target?.scrollIntoView({ block: 'center' });
    target?.focus({ preventScroll: true });
  }

  render() {
    if (!this.dialog.open) return;
    const state = this.state();
    const city = state.cities[this.cityId];
    const civ = state.civs.find(c => c.isHuman);
    if (!city || !civ || city.ownerCivId !== civ.id) { this.dialog.close(); return; }
    id('city-purchase-ledger').hidden = this.section !== 'production';
    id('city-purchase-balance').textContent = '금고 · ' + civ.gold + '금';
    const last = (document.activeElement as HTMLElement | null)?.dataset.cityAction;
    const workforce = cityWorkforce(state, city);
    const y = computeCityYields(state, city, workforce);
    const era = eras[civ.era - 1]!;
    (id('city-panorama') as HTMLImageElement).src = asset(era.toLowerCase());
    id('city-name').textContent = city.name;
    id('city-context').textContent = (city.isCapital ? '수도' : '도시') + ' · ' + ERA_KO[era] + ' 시대';
    id('city-population').textContent = String(city.population);
    id('city-pop-label').textContent = '인구 ' + city.population + ' ·';
    const change=cityOutlook(state,city).projected-city.loyalty;
    id('city-loyalty').querySelector('span')!.textContent = '충성심 ' + city.loyalty + '/100'+
      (change ? ' · '+(change>0?'+':'−')+Math.abs(change)+'/턴' : '');
    const stats = [
      ['food', '식량 잉여', y.netFood], ['production', 'Production', y.prod],
      ['gold', '순수입 금', y.gold], ['science', 'Science', y.science], ['culture', 'Culture', y.culture],
    ] as const;
    id('city-yields').replaceChildren(...stats.map(([icon, label, value]) => {
      const block = el('div'), term = el('dt', label), amount = el('dd', (value > 0 ? '+' : '') + value);
      if (icon === 'culture') block.dataset.tip = '도시 국경을 넓히고, 주변 라이벌을 압박하며, 자동 문화 승리 이정표를 위한 제국의 위인 풀을 채웁니다.';
      term.prepend(image(art('icons', icon)));
      block.append(term, amount);
      return block;
    }));
    const landPage = this.section === 'citizens' || this.section === 'improvements';
    const remaining = city.pendingImprovements ?? 0;
    id('city-improvement-count').hidden = !remaining;
    id('city-improvement-count').textContent = String(remaining);
    for (const btn of this.dialog.querySelectorAll<HTMLButtonElement>('[data-section]')) {
      const selected = btn.dataset.section === this.section;
      btn.setAttribute('aria-pressed', String(selected));
      const page = id(btn.getAttribute('aria-controls')!);
      page.hidden = page.id === 'citizens-page' ? !landPage : !selected;
    }
    if (this.section === 'production') this.production(state, city, civ, y.prod);
    else if (landPage) this.citizens(city, workforce, y);
    else if (this.section === 'trade') this.trade(state,city,civ);
    else if (this.section==='loyalty') renderLoyalty(state,city,target=>{
      this.dialog.close();this.surveyMap(city,target);
    });
    else this.holdings(state, city);
    if (last && (document.activeElement === document.body || document.activeElement === this.dialog)) {
      const replacement = this.dialog.querySelector<HTMLButtonElement>('[data-city-action="' + CSS.escape(last) + '"]:not(:disabled)');
      const queue = last.startsWith('buy-') ? this.dialog.querySelector<HTMLButtonElement>('[data-city-action="add-' + CSS.escape(last.slice(4)) + '"]') : null;
      (replacement ?? queue ?? this.dialog.querySelector<HTMLButtonElement>('[data-section][aria-pressed=true]'))?.focus({ preventScroll: true });
    }
  }

  private production(state: GameState, city: City, civ: Civilization, output: number) {
    const avail = getAvailableBuilds(state, city);
    const recommendations = productionRecommendations(state, city, avail);
    const rateFor = (id: string) => productionRate(civ,id,output);
    const head = city.productionQueue[0];
    const current = id('city-active-prod');
    const rush = id('btn-rush-buy') as HTMLButtonElement;
    current.replaceChildren();
    const finished = city.lastCompletedProduction;
    if (finished) {
      current.append(entry(orderName(finished), ['마지막 완료 · 턴 ' + finished.turn, programReward(finished.id)].filter(Boolean).join(' · '),
        finished.kind === 'unit' ? unitPortrait(finished.id) : projectArt(finished.id)));
    }
    rush.hidden = !head;
    id('city-rush-note').textContent = '';
    if (!head) current.append(el('p', '진행 중인 생산이 없습니다. 목록에서 항목을 추가하세요.'));
    else {
      const cost = getProductionItemCost(head.kind, head.id, civ);
      const forecast = productionForecast(state,city,civ,output,avail);
      const left = forecast.turns;
      const ready = isProductionAvailable(avail, head);
      const project = el('div');
      project.className = 'current-project';
      const caption = el('div');
      caption.append(el('small', forecast.missing ? '현재 항목' : 'Producing'), el('h4', orderName(head)));
      project.append(image(head.kind === 'unit' ? unitPortrait(head.id) : projectArt(head.id)), caption);
      current.append(project,
        progress('도시 생산', city.productionProgress, cost),
        el('p', Math.floor(city.productionProgress) + ' / ' + cost + ' 생산 · ' +
          (forecast.detail || left + (left === 1 ? '남은 턴: ' : '남은 턴: '))));
      const price = productionGoldPrice(civ,head,city.productionProgress);
      rush.textContent = (this.confirmKey === 'rush' ? '즉시 구매 확정 · ' : '즉시 구매 · ') + price + '금';
      const mustBuild = head.kind === 'wonder' || !!BUILDINGS_BY_ID[head.id]?.program;
      rush.hidden = mustBuild;
      rush.disabled = !ready || civ.gold < price;
      rush.dataset.tip = !ready ? '이 항목을 앞당기려면 생산 요구 조건이 충족되어야 합니다.' :
        civ.gold < price ? '필요한 금액: ' + (price - civ.gold) + ' — 즉시 완료 대상: ' + orderName(head) + '' :
        '즉시 완료: ' + orderName(head) + '. 완료 후 금고 잔액: ' + (civ.gold - price) + ' 금.';
      id('city-rush-note').textContent = forecast.missing ?
        (forecast.missing.some(d=>d.location) ? '다음 공급 확인 전에 매장지를 확보하거나 수입을 마련하세요. ' :
          '매장지를 연결하거나 수입을 마련하세요. ') + '공급이 돌아오면 이 항목이 재개됩니다. 작업을 바꾸려면 다른 항목을 앞으로 옮기세요.' :
        !ready ? '요구 조건이 더는 충족되지 않습니다. 순서를 바꾸거나 이 항목을 제거하세요.' :
        mustBuild ? '이 항목은 시간을 들여 지어야 합니다.' : '';
      if (forecast.missing) {
        const choices = el('div');
        choices.className = 'supply-actions';
        for (const {resource,name,location} of forecast.missing) {
          if (location) choices.append(action('지도에서 보기: ' + name + ' 매장지','점령된 매장지 지도에서 보기: ' + name + '',
            'locate-' + resource, () => { this.dialog.close(); this.locateDeposit(location); }));
          const partner = supplyPartner(state,civ.id,resource);
          if (partner) choices.append(action('협상 대상: ' + name,'협상 대상: ' + name + ' 상대: ' + CIVS_BY_ID[partner.templateId]!.name,
            'import-' + resource, () => { this.dialog.close(); this.negotiateSupply(partner.id,resource); }));
        }
        if (choices.childElementCount) current.append(choices);
      }
    }
    id('city-queue').replaceChildren(...city.productionQueue.map((order, index, queue) => {
      const item = el('li');
      item.dataset.queuedProject = order.id;
      item.tabIndex = -1;
      item.append(el('span', String(index + 1).padStart(2, '0')), el('strong', orderName(order)));
      for (const op of ['earlier', 'later', 'remove'] as const) {
        const label = op === 'remove' ? '제거: ' + orderName(order) : '이동: ' + orderName(order) + ' ' + op;
        const btn = action('', label, op + index, () => this.dispatch({ type: 'EDIT_QUEUE', cityId: city.id, index, action: op }));
        btn.append(image(op === 'remove' ? '/assets/ui/controls/frames/ctrl_close.png' : '/assets/ui/folio/pointer.webp'));
        btn.disabled = (op === 'earlier' && index === 0) || (op === 'later' && index === queue.length - 1);
        item.append(btn);
      }
      return item;
    }));
    const list = id('city-build-list');
    list.replaceChildren();
    // A program that just ran rests before its venue can host it again: show it, don't hide it.
    if (this.filter.value === 'all' || this.filter.value === 'wonder') {
      for (const b of Object.values(BUILDINGS_BY_ID)) {
        const ready = city.programReadyTurn?.[b.id] ?? 0;
        if (!b.program || ready <= state.turn || !city.buildings.includes(b.program.venue)) continue;
        const row = entry(b.name, b.description, projectArt(b.id), programReward(b.id));
        const choice = el('div');
        choice.className = 'city-price';
        choice.append(el('small', '완료 예정 턴: ' + ready));
        const btn = action('휴식 중', b.name + ' 휴식 중', 'rest-' + b.id, () => {});
        btn.disabled = true;
        btn.dataset.tip = '' + BUILDINGS_BY_ID[b.program.venue]!.name + '은(는) 턴까지 휴식합니다: ' + ready + ' — 다음 호스팅 전까지: ' + b.name + '.';
        choice.append(btn);
        row.append(choice);
        list.append(row);
      }
    }
    for (const def of [...avail.buildings.filter(b => b.program), ...avail.units, ...avail.buildings.filter(b => !b.program)]) {
      const kind = 'attack' in def ? 'unit' : def.kind === 'module' ? 'wonder' : def.kind;
      if (this.filter.value !== 'all' && this.filter.value !== (kind === 'project' ? 'wonder' : kind)) continue;
      const cost = getProductionItemCost(kind, def.id, civ);
      const stats = 'attack' in def ? '공격 ' + def.attack + ' · 방어 ' + def.defense + ' · 이동 ' + def.move +
        (def.sightBonus ? ' · +' + def.sightBonus + ' 시야' : '') : programReward(def.id) || undefined;
      const row = entry(def.name, 'attack' in def ? def.role : def.description + insightNote(state, civ, def.id), kind === 'unit' ? unitPortrait(def.id) : projectArt(def.id), stats);
      const choice = el('div');
      choice.className = 'city-price';
      const queued = kind !== 'unit' && city.productionQueue.some(p => p.id === def.id);
      const btn = action(queued ? '대기 중' : '대기', (queued ? '대기 중: ' : '대기: ') + def.name, 'add-' + def.id, () =>
        this.dispatch({ type: 'QUEUE_PRODUCTION', cityId: city.id, kind, id: def.id }));
      const progress = head ? 0 : city.productionProgress;
      const turns = turnsToFinish(cost, progress, rateFor(def.id));
      const duration = turns === null ? '' : turns + (turns === 1 ? ' 턴' : ' 턴');
      const payoff = row.querySelector('small')!;
      payoff.id = 'production-payoff-' + def.id;
      let costAndTime = cost + ' 생산';
      if (!queued) {
        costAndTime += duration ? ' · 완료까지 약 ' + duration + (head ? ' 작업' : '') : ' · 생산 수입 없음';
      }
      const priceLabel = el('small', costAndTime);
      priceLabel.className = 'project-estimate';
      priceLabel.id = 'production-cost-' + def.id;
      payoff.parentElement!.append(priceLabel);
      btn.setAttribute('aria-describedby', payoff.id + ' ' + priceLabel.id);
      const estimate = duration ? '완료까지 약 ' + duration + ' (작업 시작 후).' :
        '도시가 이 항목을 완료하려면 더 생산해야 합니다.';
      btn.dataset.tip = queued ? def.name + '은(는) 이미 이 도시의 대기열에 있습니다.' :
        (head ? '추가: ' + def.name + ' — 위치: ' + (city.productionQueue.length === 1 ? '현재 항목 뒤' :
          '' + city.productionQueue.length + '개 항목 뒤') + '. ' : '즉시 시작: ' + def.name + '') + estimate;
      btn.disabled = queued;
      if (kind === 'unit') {
        row.classList.add('city-unit-offer');
        const price = productionGoldPrice(civ,{kind,id:def.id},0);
        const buyKey = 'buy-' + def.id;
        const confirmingBuy = this.confirmKey === buyKey;
        const buy = action(
          (confirmingBuy ? '확정 · ' : '구매 · ') + price + '금',
          (confirmingBuy ? '구매 확정: ' : '구매: ') + def.name + ' 가격 ' + price + '금',
          buyKey,
          () => this.requireConfirm(buyKey, () => this.dispatch({type:'BUY_UNIT',cityId:city.id,unitTypeId:def.id})),
        );
        buy.classList.add('hud-btn-gold');
        buy.disabled = civ.gold < price;
        buy.dataset.tip = buy.disabled ? '부족: ' + (price - civ.gold) + ' — 구매 대상: ' + def.name + '.' :
          '즉시 모집: ' + def.name + ' — 생산 대기열은 유지됩니다.' +
          (def.id === 'settler' ? ' 인구 1을 소모합니다.' : '');
        const buttons = el('div');
        buttons.className = 'city-unit-actions';
        buttons.append(btn,buy);
        choice.append(buttons);
      } else choice.append(btn);
      const picks = recommendations.filter(pick => pick.itemId === def.id);
      if (picks.length) {
        const seal = advisorSeal(def.name, picks, id('production-advice'), (kind === 'unit' ? 'units/' : 'buildings/') + def.id);
        seal.dataset.cityAction = 'advice-' + def.id;
        choice.prepend(seal);
      }
      row.append(choice);
      list.append(row);
    }
    if (!list.childElementCount) list.append(el('p', '이 분류에 가능한 항목이 없습니다.'));
  }

  private citizens(city: City, workforce: ReturnType<typeof cityWorkforce>, y: ReturnType<typeof computeCityYields>) {
    const needed = foodToGrow(city.population);
    const turns = turnsToFinish(needed,city.foodProgress,y.netFood);
    const growth = entry('인구 ' + city.population, turns ? '다음 시민까지 ' + turns + (turns === 1 ? ' 턴' : ' 턴') : '성장 정체', asset('citizens'));
    id('city-growth').replaceChildren(growth, progress('인구 성장', city.foodProgress, needed),
      el('p', Math.floor(city.foodProgress) + ' / ' + needed + '식량 저장'),
      el('p', y.food + '수확 식량 · ' + city.population * 2 + '턴당 소모'),
      el('p', '행복도가 지원하는 일꾼: ' + workforce.happyCap + '명.'));
    this.focus.value = city.focus;
    id('city-workers').textContent = workforce.workers + '작업 중 · ' + city.lockedTiles.length + ' 고정됨 · 도심은 자동 작업';
    const pinsFull = city.lockedTiles.length >= workforce.workers;
    const state = this.state();
    const width = state.map.width;
    const planning = this.section === 'improvements';
    const engineering = planning && this.earthworks;
    const works = engineering ? terraformPlots(state, city) : [];
    const choices = planning && !engineering ? growthPlots(state, city, workforce.plots) : [];
    const recommendations = choices.length ? improvementRecommendations(state, city, workforce, choices, y.netFood) : [];
    const civ = state.civs.find(c => c.id === city.ownerCivId)!;
    const remaining = city.pendingImprovements ?? 0;
    const switchMode = id('city-earthworks') as HTMLButtonElement;
    switchMode.setAttribute('aria-pressed', String(engineering));
    switchMode.disabled = !civ.unlockedTechs.includes(EARTHWORKS_TECH.id);
    switchMode.textContent = switchMode.disabled ? '토목 · 필요: ' + EARTHWORKS_TECH.name :
      engineering ? '개선 목록으로' : '토목 측량';
    id('city-growth').hidden = planning;
    id('city-growth-heading').hidden = planning;
    id('growth-plan').hidden = !planning;
    id('growth-result').hidden = !planning;
    id('growth-title').textContent = remaining ? remaining + (remaining === 1 ? '개선 준비 완료' : '개선 준비 완료') : '개선된 토지';
    id('growth-help').textContent = choices.length ? '지도나 목록에서 번호가 매겨진 토지를 고르세요. 개선을 검토한 뒤 건설을 선택하세요.' :
      remaining ? '개선이 저장되었습니다. 사치품·전략 매장지나 도시·기존 개선 옆의 적합한 땅을 찾으세요.' :
      '새 시민마다 타일 개선 1회를 얻습니다. 사치품·전략 매장지를 개선해 추가 공급을 얻거나, 시민이 일할 땅을 개선하세요.';
    id('city-governor').hidden = id('worker-help').hidden = planning;
    id('city-plots-title').textContent = planning ? (choices.length ? '토지 선택' : '건설된 개선') : '작업 가능 토지';
    if (planning) id('city-workers').textContent = choices.length ? '자원은 교역에 쓸 수 있습니다. 식량·생산·교역 산출에는 시민이 필요합니다.' :
      workforce.plots.some(p => p.tile.improvement) ? '' : '아직 건설된 개선이 없습니다.';
    const options = new Map(choices.map((p, index) => [p.tile, { ...p.improvement, extraCopies: p.extraCopies, number: index + 1 }]));
    const surveys = new Map(works.map(({tile, work}, index) => [tile, {
      name: TERRAIN_BY_ID[work.from]!.name + ' → ' + TERRAIN_BY_ID[work.to]!.name,
      number:index + 1, work,
    }]));
    if (engineering) {
      id('growth-title').textContent = '지형 변경';
      id('growth-help').textContent = '번호 토지를 골라 영구 변경을 미리 보세요. 매장지·강·도로는 그대로 남습니다.';
      id('city-plots-title').textContent = '토목 측량';
      id('city-workers').textContent = works.length ? '금고 · ' + civ.gold + '금' :
        '이 도시 영토에 대상 산·언덕이 없습니다. 정착지·적 점령지·발견지는 제외됩니다.';
    }
    const preview = (key: string) => {
      this.previewPlot = key;
      id('growth-result').textContent = '';
      this.render();
      id('growth-preview').querySelector('button')?.focus();
    };
    const advice = id('growth-advice');
    advice.hidden = !recommendations.length;
    advice.replaceChildren();
    const lead = recommendations[0];
    if (lead) {
      const option = options.get(lead.tile)!;
      const title = option.name + ' — 토지 ' + option.number;
      advice.append(entry(offices[lead.office] + ' 조언자 추천: ' + title, lead.reason, portrait(lead.office)),
        action('토지 미리보기: ' + option.number, '미리보기: ' + title, 'advisor-preview', () => preview(lead.tile.x + ', ' + lead.tile.y)));
    }
    const panel = id('growth-preview');
    panel.replaceChildren();
    const selected = planning && choices.find(p => this.previewPlot === p.tile.x + ', ' + p.tile.y);
    const earthwork = works.find(p => this.previewPlot === p.tile.x + ', ' + p.tile.y);
    panel.hidden = !selected && !earthwork;
    if (earthwork) {
      const {tile, work} = earthwork;
      const before = tileYields(tile, civ, city);
      const after = tileYields({...tile, terrain:work.to, improvement:undefined}, civ, city);
      const report = (v: typeof after) => v.food + ' 식량 · ' + v.prod + ' 생산 · ' + v.trade + ' 교역';
      panel.append(entry('토지 ' + surveys.get(tile)!.number + ' · ' + surveys.get(tile)!.name,
        '현재 · ' + report(before) + ' · 정지 후 · ' + report(after) + ' (작업 시).',
        '/assets/terrain_connected/portraits/' + work.to + '.png'),
        el('p', work.from === 'mountain' ? '일반 육상 유닛에게 고갯길을 엽니다. 언덕은 수비병에게 엄폐를 줍니다.' :
          '언덕의 방어 엄폐를 없앱니다. 육상 유닛은 트인 평원에서 더 빨리 움직입니다.'));
      if (tile.improvement) {
        panel.append(el('p', '제거 대상: ' + IMPROVEMENTS_BY_ID[tile.improvement]!.name + ' (이 토지).'));
        if (tile.resource && tile.connectedResource && depositCopies(tile) > 1) {
          panel.append(el('p', RESOURCES_BY_ID[tile.resource]!.name + ' 공급 감소: ' + depositCopies(tile) + '개에서 1개로. 수출이 끝날 수 있습니다.'));
        }
      }
      const build = action('지출: ' + work.gold + '금', '지출: ' + work.gold + ' 금 — 지형 변경 토지: ' + surveys.get(tile)!.number,
        'fund-earthworks', () => {
          this.previewPlot = '';
          this.dispatch({type:'TERRAFORM_TILE', cityId:city.id, tile:{x:tile.x,y:tile.y}, from:work.from});
          if (this.state().map.tiles[tile.y * width + tile.x]?.terrain === work.to) {
            id('growth-result').textContent = TERRAIN_BY_ID[work.to]!.name + ' 비용 ' + tile.x + ', ' + tile.y + ' · ' + work.gold + ' 금 지출됨.';
            id('growth-result').focus();
          }
        });
      build.disabled = civ.gold < work.gold;
      build.classList.add('hud-btn-primary');
      panel.append(build);
      if (build.disabled) panel.append(el('small', '부족: ' + (work.gold - civ.gold) + ' 금.'));
    }
    if (selected) {
      const {tile, improvement} = selected;
      const before = tileYields(tile, civ, city);
      const after = tileYields({...tile, improvement: improvement.id}, civ, city);
      const changes = (['food', 'prod', 'trade'] as const).filter(key => before[key] !== after[key])
        .map(key => before[key] + ' → ' + after[key] + ' ' + yieldNames[key]);
      panel.append(entry('토지 ' + options.get(tile)!.number + ' · ' + improvement.name,
        (changes.length ? changes.join(' · ') + ' /턴 (작업 시)' : '작업 타일 산출 변화 없음') + insightNote(state, civ, improvement.id),
        improvementArt(improvement.id)));
      let supply = '';
      if (selected.extraCopies && tile.resource) {
        const name = RESOURCES_BY_ID[tile.resource]!.name;
        const copies = depositCopies(tile, improvement.id);
        supply = tile.connectedResource ? name + ' 공급 · ' + depositCopies(tile) + ' → ' + copies + '개' :
          name + ' 공급 · ' + copies + '개 (연결 시)';
        panel.append(entry(supply, '시민이 일하지 않아도 이 토지는 제국에 공급합니다.', entries.get('resources/' + tile.resource)?.image));
      }
      if (tile.improvement) panel.append(el('p', '대체 대상: ' + IMPROVEMENTS_BY_ID[tile.improvement]!.name + '.'));
      const pick = recommendations.find(p => p.tile === tile);
      if (pick) panel.append(el('p', pick.reason));
      const build = action('건설: ' + improvement.name, '건설: ' + improvement.name, 'build-improvement', () => {
        this.dispatch({type: 'IMPROVE_TILE', cityId: city.id, tile: {x: tile.x, y: tile.y}});
        if (this.state().map.tiles[tile.y * width + tile.x]?.improvement === improvement.id) {
          this.previewPlot = '';
          id('growth-result').textContent = improvement.name + ' 건설 완료: ' + tile.x + ', ' + tile.y + '. ' + supply;
          id('growth-result').focus();
        }
      });
      build.classList.add('hud-btn-primary');
      panel.append(build);
    }
    const center = state.map.tiles[city.pos.y * width + city.pos.x]!;
    const cells = [center, ...workforce.plots.map(p => p.tile)].map(tile => {
      let dx = tile.x - city.pos.x;
      if (dx > width / 2) dx -= width;
      if (dx < -width / 2) dx += width;
      const dy = tile.y - city.pos.y;
      return { tile, x: dx - dy, y: dx + dy };
    });
    const xs = cells.map(c => c.x), ys = cells.map(c => c.y);
    const left = Math.min(...xs), top = Math.min(...ys);
    const cols = Math.max(...xs) - left + 2, rows = Math.max(...ys) - top + 2;
    const territory = id('city-territory');
    territory.classList.toggle('improvement-map', planning);
    territory.setAttribute('aria-label', engineering ? '지형을 변경할 토지 선택' : planning ? (choices.length ? '개선할 토지 선택' : '개선된 토지') : '도시 영토와 일꾼 배정');
    territory.style.aspectRatio = (2 * cols) + ' / ' + rows;
    territory.replaceChildren(...cells.map(({ tile, x, y }, i) => {
      const plot = workforce.plots[i - 1];
      const coord = tile.x + ', ' + tile.y;
      const pinned = plot?.locked ?? false;
      const option = engineering ? surveys.get(tile) : options.get(tile);
      const label = i === 0 ? '도심' : planning ? (option ? '미리보기: ' + option.name + ', 토지 ' + option.number : tile.improvement ? IMPROVEMENTS_BY_ID[tile.improvement]!.name : 'Unavailable') + ' 비용 ' + coord :
        (pinned ? '고정 해제:' : '고정:') + ' ' + tile.terrain + ' 비용 ' + coord;
      const tileButton = action('', label, 'map-' + tile.x + '-' + tile.y, () =>
        planning ? preview(coord) : this.dispatch({ type: 'TOGGLE_WORK_TILE', cityId: city.id, tile: { x: tile.x, y: tile.y } }));
      tileButton.className = 'city-land';
      tileButton.disabled = i === 0 || (planning ? !option : !pinned && pinsFull);
      tileButton.style.left = (100 * (x - left) / cols) + '%';
      tileButton.style.top = (100 * (y - top) / rows) + '%';
      tileButton.style.width = (200 / cols) + '%';
      tileButton.style.height = (200 / rows) + '%';
      tileButton.style.backgroundImage = 'url(/assets/terrain_connected/portraits/' + tile.terrain + '.png)';
      if (i === 0) {
        tileButton.classList.add('city-center');
        tileButton.append(image('/assets/cities/frames/city_era_' + civ.era + '.png'));
      } else if (planning) {
        tileButton.setAttribute('aria-pressed', String(!!option && coord === this.previewPlot));
        if (option) {
          tileButton.append(el('span', String(option.number)));
        }
        else if (tile.improvement) tileButton.append(image(improvementArt(tile.improvement)));
      } else {
        const working = i <= workforce.workers;
        if (tile.improvement) {
          const site = image(improvementArt(tile.improvement));
          site.className = 'plot-improvement';
          tileButton.append(site);
        }
        tileButton.setAttribute('aria-pressed', String(pinned));
        const assignment = working ? (pinned ? '작업 중 · 고정' : '작업 중 · 총독 배정') : (pinned ? '유휴 · 고정' : '유휴');
        tileButton.setAttribute('aria-description', assignment);
        tileButton.dataset.tip = assignment + ' · ' + label;
        if (working) {
          const citizen = image(asset('citizen-worker'));
          citizen.className = 'plot-citizen';
          tileButton.append(citizen);
        }
        if (pinned) {
          const pin = image('/assets/ui/folio/checked.webp');
          pin.className = 'plot-pin';
          tileButton.append(pin);
        }
      }
      return tileButton;
    }));
    const ledger = engineering ? workforce.plots.filter(p => surveys.has(p.tile))
      .sort((a, b) => surveys.get(a.tile)!.number - surveys.get(b.tile)!.number) : workforce.plots;
    const plotRows = ledger.flatMap<HTMLElement>(({tile, yields, locked}, i) => {
      const coord = tile.x + ', ' + tile.y;
      if (engineering) {
        const survey = surveys.get(tile)!;
        const row = action('', '미리보기: ' + survey.name + ' 비용 ' + coord, 'earthwork-' + coord, () => preview(coord));
        row.className = 'plot-choice';
        row.setAttribute('aria-pressed', String(earthwork?.tile === tile));
        const number = el('span', String(survey.number));
        number.className = 'plot-number';
        const copy = el('span');
        copy.append(el('strong', survey.name), el('small', coord));
        row.append(number, image('/assets/terrain_connected/portraits/' + tile.terrain + '.png'), copy, el('span', survey.work.gold + '금'));
        return earthwork?.tile === tile ? [row, panel] : [row];
      }
      if (planning && choices.length) {
        const option = options.get(tile);
        if (!option) return [];
        const resource = tile.resource && RESOURCES_BY_ID[tile.resource];
        const terrain = TERRAIN_BY_ID[tile.terrain]!.name;
        const site = resource && (!resource.revealTech || civ.unlockedTechs.includes(resource.revealTech))
          ? terrain + ' · ' + resource.name : terrain;
        const row = action('', '미리보기: ' + option.name + ', 토지 ' + option.number + ' 비용 ' + coord,
          'preview-' + coord, () => preview(coord));
        row.className = 'plot-choice';
        const pick = recommendations.find(p => p.tile === tile);
        const advice = pick ? offices[pick.office] + ' 조언자: ' + pick.reason : '';
        const benefit = option.extraCopies && resource ? '+' + option.extraCopies + ' ' + resource.name + (tile.connectedResource ? '' : ' (연결 시)') :
          '+' + option.bonus + ' ' + yieldNames[option.yield];
        row.setAttribute('aria-description', [site, benefit, advice].filter(Boolean).join(' '));
        row.setAttribute('aria-pressed', String(coord === this.previewPlot));
        const number = el('span', String(option.number));
        number.className = 'plot-number';
        const copy = el('span');
        copy.append(el('strong', option.name), el('small', site + ' · ' + coord));
        const gain = el('span', benefit);
        gain.className = 'plot-gain';
        row.append(number, image(improvementArt(option.id)), copy, gain);
        if (pick) {
          const note = el('span');
          note.className = 'plot-advice';
          note.append(image(portrait(pick.office)), offices[pick.office] + ' 조언자 선택');
          row.append(note);
        }
        return selected && selected.tile === tile ? [row, panel] : [row];
      }
      if (planning && !tile.improvement) return [];
      const status = i < workforce.workers ? '작업 중' : '유휴';
      const row = entry(TERRAIN_BY_ID[tile.terrain]!.name + ' · ' + coord,
        (tile.improvement ? IMPROVEMENTS_BY_ID[tile.improvement]!.name + ' · ' : '') + status + ' · ' +
          yields.food + ' 식량 · ' + yields.prod + ' 생산 · ' + yields.trade + ' 교역',
        tile.improvement ? improvementArt(tile.improvement) : '/assets/terrain_connected/portraits/' + tile.terrain + '.png');
      if (planning) return [row];
      const btn = action(locked ? '고정 해제' : '고정', (locked ? '고정 해제' : '고정') + ' 토지 ' + coord, 'plot-' + tile.x + '-' + tile.y, () =>
        this.dispatch({ type: 'TOGGLE_WORK_TILE', cityId: city.id, tile: {x: tile.x, y: tile.y} }));
      btn.disabled = !locked && pinsFull;
      btn.setAttribute('aria-pressed', String(locked));
      row.append(btn);
      return row;
    });
    if (!selected && !earthwork) plotRows.push(panel);
    id('city-plots').replaceChildren(...plotRows);
  }

  private trade(state: GameState, city: City, civ: Civilization) {
    const ledger = id('city-caravans'), destinations = id('city-trade-destinations');
    const fleet = caravanFleet(state,civ.id), routes = city.tradeRoutes ?? [];
    const ready = (city.caravans ?? 0) - routes.length;
    ledger.replaceChildren();
    destinations.replaceChildren();
    const picture = asset('projects/caravan'), rail = '/assets/trade/rail-freight.webp';
    if (!fleet.capacity) {
      ledger.append(entry('화폐 연구', '화폐는 상인 생산과 육상 교역을 엽니다.', picture));
      destinations.textContent = '도시 사이의 땅을 탐험하고 통치자들을 만나 외국 시장을 여세요.';
      return;
    }
    ledger.append(entry(ready + ' 완료까지 ' + city.name,
      fleet.built + ' 꾸려짐 · ' + fleet.queued + ' 대기 중 · ' + fleet.capacity + ' 제국 수용량', picture));
    const queued = city.productionQueue.some(p => p.id === '상인');
    const build = action(queued ? '상인 대기 중' : '상인 꾸리기 · ' + BUILDINGS_BY_ID.caravan!.cost + ' 생산',
      '에 상인 대기: ' + city.name, 'trade-build', () => this.dispatch({type:'QUEUE_PRODUCTION',cityId:city.id,kind:'project',id:'상인'}));
    build.disabled = queued || fleet.built + fleet.queued >= fleet.capacity;
    ledger.append(build, el('p','제국은 상인 1개와 시민 ' + CARAVANS.populationPerSlot + '명당 1개를 더 부양합니다.'));
    const railUnlocked = civ.unlockedTechs.includes('railroads');
    if (railUnlocked) {
      const office = entry('철도 부설', '상인을 보내 목적지까지 도로를 포장하게 하세요. 그다음 아래에서 그 경로를 의뢰하세요. ' +
        (freightPowered(state,civ.id) ? '석탄 공급됨.' : '작업을 시작하려면 석탄을 연결하거나 수입하세요.'), rail);
      office.id = 'city-rail-office';
      ledger.append(office);
    }
    for (const route of routes) {
      const length = route.path.length - 1;
      const name = state.cities[route.destinationId]!.name;
      const service = caravanService(state,civ.id,route.path,route.step);
      const row = entry(name, (service.train ? '철도 화물 · ' : '') + (route.step < length ? '출발' : '귀환') +
        ' · ' + service.turns + (service.turns === 1 ? ' 턴' : ' 턴') + ' 지급까지', service.train ? rail : picture);
      const reward = caravanReturns(length, route.partnerId !== civ.id);
      row.querySelector('div')!.append(el('small', reward.food
        ? '+' + reward.food + ' 식량 → ' + city.name : '+' + reward.gold + ' 금 본국 · +' + reward.hostGold + ' 금 상대'));
      const copy = row.querySelector('div')!;
      if (railUnlocked) {
        const quote = railwayQuote(state,city,route);
        if (quote.remaining) {
          const estimate = quote.remaining + (quote.remaining === 1 ? '타일' : '타일') + ' · ' + quote.gold +
            ' 남은 금 · ' + quote.remaining + (quote.remaining === 1 ? ' 작업 턴' : ' 작업 턴');
          copy.append(el('strong', route.buildingRail ? '철도 공사 중' : '철도 견적'), el('small',estimate));
          if (route.buildingRail) {
            copy.append(progress('선로 부설 완료 구간: ' + name,route.path.length - quote.remaining,route.path.length),
              el('small',quote.reason ? '작업 일시 중지. ' + quote.reason : CARAVANS.railGoldPerTile + ' 턴당 금. 소환은 작업을 끝내고 선로는 남습니다.'));
          } else {
            const commission = action('철도 부설 의뢰', '철도 부설 의뢰: ' + name,'rail-' + route.destinationId,
              () => this.dispatch({type:'COMMISSION_RAILWAY',cityId:city.id,destinationId:route.destinationId}));
            commission.disabled = !!quote.reason;
            copy.append(el('small',quote.reason ?? ('지급: ' + CARAVANS.railGoldPerTile + ' 금 (타일 부설마다).')),commission);
          }
        } else if (!quote.paved) copy.append(el('small','상인이 기존 철도 타일 사이 도로로 합류 중입니다.'));
        else copy.append(el('small',service.train ? '선로 완성.' : '선로 완성. 화물 운행에는 석탄을 연결하세요.'));
      }
      const recallKey = 'recall-' + route.destinationId;
      const confirmingRecall = this.confirmKey === recallKey;
      row.append(action(
        confirmingRecall ? '소환 확정' : '소환',
        (confirmingRecall ? '소환 확정: ' : '소환: ') + (service.train ? '철도 화물' : '상인') + ' — 출발: ' + name + ' — 이번 왕복의 대금 포기',
        recallKey,
        () => this.requireConfirm(recallKey, () => this.dispatch({type:'RECALL_CARAVAN',cityId:city.id,destinationId:route.destinationId})),
      ));
      ledger.append(row);
    }
    const options = caravanDestinations(state,city);
    destinations.append(el('p','상인은 턴당 도로 1구간을 포장합니다. 귀환 시 지급하고 소환 전까지 반복합니다.'));
    for (const {city:target,path} of options) {
      const foreign = target.ownerCivId !== civ.id, distance = path.length-1;
      const reward = caravanReturns(distance,foreign);
      const nation = state.civs.find(c => c.id === target.ownerCivId)!;
      const service = caravanService(state,civ.id,path);
      const row = entry(target.name, (foreign ? CIVS_BY_ID[nation.templateId]!.name : 'Domestic') + ' · ' +
        (service.train ? '철도 · ' : '') + distance + '타일 · ' + service.turns + '턴 왕복',service.train ? rail : undefined);
      const payoff = el('small',foreign ? '+' + reward.gold + ' 금 본국 · +' + reward.hostGold + ' 금 상대' + insightNote(state, civ, 'foreign_delivery') : '+' + reward.food + ' 식량 → ' + city.name);
      row.querySelector('div')!.append(payoff);
      const send = action(service.train ? '철도로 보내기' : '보내기', '보내기: ' + (service.train ? '철도 화물' : '상인') + ' → ' + target.name, 'trade-' + target.id,
        () => this.dispatch({type:'SEND_CARAVAN',cityId:city.id,destinationId:target.id}));
      send.disabled = ready <= 0;
      row.append(send);
      destinations.append(row);
    }
    if (!options.length) destinations.append(el('p', '최대 육로 답사 거리: ' + CARAVANS.range + '타일. 물·산·야영지·적대 영토는 상인을 막습니다.'));
  }

  private holdings(state: GameState, city: City) {
    const inventory = [...city.buildings, ...(city.wonders ?? [])];
    const buildings = id('city-buildings');
    buildings.replaceChildren(...inventory.map(key => {
      const def = BUILDINGS_BY_ID[key];
      if (!def) {
        const wonder = entries.get(wonderKey(key));
        return entry(key, wonder?.kind ?? 'Wonder', wonder?.image);
      }
      return entry(def.name, def.description + (def.maintenance ? ' · ' + def.maintenance + ' 금 유지비' : ''), asset('projects/' + key));
    }));
    if (!inventory.length) buildings.append(el('p', '아직 완성된 건물이나 불가사의가 없습니다.'));
    const tiles = state.map.tiles.filter(t => t.ownerCityId === city.id);
    const resources = new Map<string, number>();
    for (const tile of tiles) if (tile.connectedResource && tile.resource) {
      const name = RESOURCES_BY_ID[tile.resource]!.name;
      resources.set(name, (resources.get(name) ?? 0) + depositCopies(tile));
    }
    const garrison = Object.values(state.units).filter(u => u.ownerCivId === city.ownerCivId && !u.transportId && u.pos.x === city.pos.x && u.pos.y === city.pos.y);
    const owner = state.civs.find(c => c.id === city.ownerCivId)!;
    const gpThreshold = greatPersonThreshold(owner);
    id('city-survey').replaceChildren(
      entry('Territory', tiles.length + ' 토지 · ' + Math.floor(city.cultureTotal) + ' 누적 문화', asset('survey')),
      entry('위인', Math.floor(owner.greatPersonCulture ?? 0) + ' / ' + gpThreshold + ' 다음 자동 문화 이정표까지의 제국 문화 (지도 유닛 아님)'),
      entry('연결된 자원', [...resources].map(([name, count]) => name + ' ×' + count).join(', ') || '연결된 자원 없음'),
      entry('Garrison', garrison.map(u => UNITS_BY_ID[u.typeId]!.name + (u.isArmy ? ' 군단' : '')).join(', ') || '주둔 유닛 없음'),
      entry('건물 유지비', city.buildings.reduce((sum, key) => sum + (BUILDINGS_BY_ID[key]?.maintenance ?? 0), 0) + ' 턴당 금'),
    );
  }
}
