import { CIVS_BY_ID, RESOURCE_LIST, RESOURCES_BY_ID } from '@meridian/content';
import { assessDeal, availableResource, isPlayerSeat, merchantOffer, newChartTiles, relation, TRADE_DURATION, validateDealTerms, type Civilization, type DealSide, type DealTerms, type GameState, type ResourceId } from '@meridian/sim-core';
import { entries } from './codexEntries.js';
import { codexBook } from './codexLinks.js';
import { holdingText, resourceHolding, resourceUse } from './resourceGuide.js';

export function describeSide(side: DealSide) {
  const items = side.resources.map(id => RESOURCES_BY_ID[id]!.name);
  if (side.gold) items.unshift(side.gold + ' 금');
  if (side.charts) items.push('측량 지도');
  if (side.liftEmbargo) items.push('금수 해제');
  return new Intl.ListFormat('en').format(items);
}

export function renderDealTable(state: GameState, human: Civilization, rival: Civilization, war: boolean, sign: (terms: DealTerms) => void) {
  const form = document.querySelector<HTMLFormElement>('#dip-form')!;
  const note = document.getElementById('dip-trade-note')!;
  form.hidden = war;
  note.textContent = war ? '협상탁을 다시 열려면 평화를 맺으세요.' :
    '금과 지도는 즉시 교환됩니다. 공급 협정은 자원을 각 1개씩 공급하고 도시 위치를 공유합니다. 기간: ' + TRADE_DURATION + '턴.';
  if (war) return;
  function column(id: string, heading: string, owner: Civilization) {
    const field = form.querySelector<HTMLFieldSetElement>(id)!;
    const legend = document.createElement('legend');
    legend.textContent = heading;
    const label = document.createElement('label'), gold = document.createElement('input');
    label.className = 'dip-gold';
    gold.type = 'number';
    gold.id = field.id + '-gold';
    gold.inputMode = 'numeric';
    gold.min = '0';
    gold.step = '1';
    gold.max = String(Math.floor(owner.gold));
    gold.value = '0';
    gold.setAttribute('aria-label', heading + ' 금 보유');
    const treasury = document.createElement('small');
    treasury.textContent = owner.gold + ' 가능';
    label.append('Gold', gold, treasury);
    field.replaceChildren(legend, label);
    const chart = document.createElement('input'), chartLabel = document.createElement('label');
    const tiles = newChartTiles(state, owner, owner.id === human.id ? rival : human);
    chart.type = 'checkbox';
    chart.setAttribute('aria-label', heading + ' 측량 지도');
    chart.disabled = !tiles;
    chartLabel.className = 'dip-good dip-charts';
    const chartArt = document.createElement('img');
    chartArt.alt = ''; chartArt.src = '/assets/diplomacy/survey-charts.webp';
    chartLabel.append(chart, chartArt, '측량 지도');
    const chartCount = document.createElement('small');
    chartCount.textContent = tiles ? tiles + ' 새 타일 ' + (tiles === 1 ? 'tile' : 'tiles') : '이미 탐사됨';
    chartLabel.append(chartCount);
    field.append(chartLabel);
    const pair = relation(state, human.id, rival.id);
    const hasActiveEmbargo = (pair.embargoes?.[owner.id] ?? 0) > state.turn;
    const embargo = document.createElement('input');
    embargo.type = 'checkbox';
    embargo.setAttribute('aria-label', heading + ' 금수 해제');
    if (hasActiveEmbargo) {
      const embLabel = document.createElement('label');
      embLabel.className = 'dip-good dip-embargo';
      embLabel.append(embargo, '금수 해제');
      field.append(embLabel);
    }
    const checks = new Map<ResourceId, HTMLInputElement>();
    for (const res of RESOURCE_LIST) {
      if (res.category === 'bonus') continue;
      const amount = availableResource(state, owner.id, res.id, false);
      if (amount < 1) continue;
      const line = document.createElement('label'), check = document.createElement('input'), img = document.createElement('img');
      line.className = 'dip-good';
      check.type = 'checkbox';
      check.dataset.resource = res.id;
      check.setAttribute('aria-label', heading + ' ' + res.name);
      img.src = entries.get('resources/' + res.id)!.image!;
      img.alt = '';
      const copies = document.createElement('small');
      copies.textContent = '×' + amount;
      line.append(check, img, res.name, copies);
      // What the good does, and whether this side can spare it.
      const standing = owner.isHuman ? holdingText(resourceHolding(state, owner.id, res.id)) : (amount > 1 ? '여분 있음' : '유일한 보유분');
      line.dataset.tip = res.name + ': ' + resourceUse(res.id) + ' · ' + standing;
      check.setAttribute('aria-description', resourceUse(res.id) + '; ' + standing);
      const row = document.createElement('div');
      row.className = 'dip-resource-row';
      row.append(line, codexBook('resources/' + res.id));
      field.append(row);
      checks.set(res.id, check);
    }
    if (!checks.size) {
      const empty = document.createElement('small');
      empty.className = 'dip-no-goods';
      empty.textContent = '수출할 자원 없음';
      field.append(empty);
    }
    return { gold, write: (side: DealSide) => {
      gold.value = String(side.gold);
      chart.checked = !!side.charts;
      embargo.checked = !!side.liftEmbargo;
      for (const [id, checkbox] of checks) checkbox.checked = side.resources.includes(id);
    }, read: (): DealSide => ({
      gold: gold.value === '' && !gold.validity.badInput ? 0 : gold.valueAsNumber,
      ...(chart.checked && {charts:true}),
      ...(embargo.checked && {liftEmbargo:true}),
      resources: [...checks].filter(([, check]) => check.checked).map(([resource]) => resource),
    }) };
  }
  const give = column('#dip-give', '내 제안', human);
  const ask = column('#dip-ask', CIVS_BY_ID[rival.templateId]!.name + '의 제안', rival);
  const verdict = form.querySelector<HTMLElement>('#dip-offer')!;
  const submit = form.querySelector<HTMLButtonElement>('#dip-trade')!;
  const counter = form.querySelector<HTMLButtonElement>('#dip-counter')!;
  const terms = () => ({ offer: give.read(), request: ask.read() });
  const rivalIsHuman = isPlayerSeat(state, rival);
  function review() {
    const draft = terms();
    if (rivalIsHuman) {
      const invalid = validateDealTerms(state, human.id, rival.id, draft);
      submit.disabled = !!invalid;
      submit.textContent = '제안 보내기';
      counter.hidden = true;
      verdict.textContent = invalid ?? ('제안은 응답을 기다립니다: ' + CIVS_BY_ID[rival.templateId]!.name + '');
      return;
    }
    const result = assessDeal(state, human.id, rival.id, draft);
    submit.disabled = !result.accepted;
    const gift = !draft.request.gold && !draft.request.resources.length && !draft.request.charts && !draft.request.liftEmbargo;
    submit.textContent = result.accepted && gift ? '선물 보내기' : '거래 제안';
    const net = draft.offer.gold - draft.request.gold + result.shortfall;
    const balanced = { offer: { ...draft.offer, gold: Math.max(0, net) }, request: { ...draft.request, gold: Math.max(0, -net) } };
    const canCounter = result.shortfall > 0 && (balanced.request.gold > 0 || balanced.request.resources.length > 0 || balanced.request.charts || balanced.request.liftEmbargo) &&
      assessDeal(state, human.id, rival.id, balanced).accepted;
    counter.hidden = !canCounter;
    counter.textContent = '수정 제안 사용';
    let feedback = result.reason;
    if (result.shortfall) feedback += canCounter
      ? ' 상대는 다음 조건이면 동의합니다: ' + (net > 0 ? '당신이 지급: ' + net + ' 금.' : net < 0 ? '상대가 지급: ' + -net + ' 금.' : '금 없이 물자만 교환.')
      : ' 요구를 줄이거나 물자를 더 제안하세요.';
    verdict.textContent = (result.accepted ? '초안 · ' : '') + feedback;
    counter.onclick = () => {
      give.gold.value = String(balanced.offer.gold);
      ask.gold.value = String(balanced.request.gold);
      review();
      submit.focus();
    };
  }
  form.oninput = review;
  const suggestion = form.querySelector<HTMLButtonElement>('#dip-suggestion')!;
  const recommended = rivalIsHuman ? undefined : merchantOffer(state, human, rival);
  suggestion.hidden = !recommended;
  if (recommended) {
    suggestion.textContent = '제안 검토 · ' + describeSide(recommended.offer) + ' 대가 ' + describeSide(recommended.request);
    suggestion.onclick = () => { give.write(recommended.offer); ask.write(recommended.request); review(); submit.focus(); };
  }
  form.onsubmit = e => {
    e.preventDefault();
    if (!submit.disabled) sign(terms());
  };
  review();
}
