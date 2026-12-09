import { recentReports, renderTurnReport } from './turnReport.js';
import { programReward } from './cityPrograms.js';
import { spyReport } from './espionage.js';
import { campaignDate } from './campaignYear.js';
import { scenarioById, TECHS_BY_ID, BUILDINGS_BY_ID, CIVS_BY_ID, GOVERNMENTS_BY_ID, IMPROVEMENTS_BY_ID, TERRAIN_BY_ID, UNITS_BY_ID, VICTORY_STAGES } from '@meridian/content';
import { DELEGATION_COST, TRADE_DURATION, isEliminated, relation, type GameState, type SimEvent } from '@meridian/sim-core';
import { governmentBenefit } from './codexEntries.js';
import { perkSummary } from './perks.js';
import { majorEvents } from './majorEvents.js';
import { describeSide } from './dealTable.js';
import { combatGround } from './combatGround.js';
import { playerCombatants } from './combatParticipants.js';
import { supplyChanges } from './productionSupply.js';
import { paths, type Path } from './victoryPaths.js';

export interface HistoryEntry {
  cityId?: string;
  turn: number;
  title: string;
  body: string;
  civIds?: string[];
  diplomatic?: true;
  dispatchFrom?: string;
  victoryPath?: Path;
  victoryStage?: true;
  passiveRecap?: true;
}

const significantStages = new Set(['rival_capital','charter_bank','first_branch','twelve_milestones','apollo','first_module']);
const victoryStageTitle = '승리 경로 목표 달성';

export function openingHistory(state: GameState): HistoryEntry[] {
  const human = state.civs.find(c => c.isHuman)!;
  if (state.scenarioId) {
    const s = scenarioById(state.scenarioId)!;
    return [{turn:state.turn,civIds:[human.id],title:s.name,body:s.brief}];
  }
  const capital = Object.values(state.cities).find(city => city.isCapital && city.ownerCivId === human.id);
  if (!capital) return [{ turn: state.turn, civIds: [human.id], title: '첫 정착민', body: '정착민이 수도를 세우러 출발합니다.' }];
  return [{ turn: state.turn, civIds: [human.id], title: capital.name + ' 건설됨', body: capital.name + '이(가) 수도가 되었습니다.' }];
}

export function campaignEvents(before: GameState, state: GameState, events: SimEvent[]) {
  const reports = majorEvents(before, state, events);
  const turn = before.turn;
  const entries: HistoryEntry[] = reports.map(({ title, body, rewards, civIds, reveal, diplomatic, dispatchFrom, victoryPath, historyOnly }) => {
    const summary = rewards?.items.length
      ? rewards.label + ' ' + new Intl.ListFormat('en').format(rewards.items.map(item => item.name)) + '.'
      : '';
    // A queued march can discover a site after the turn counter advances.
    return { turn: reveal === '원정 보고' ? state.turn : turn, title, body: [body, summary].filter(Boolean).join(' '), civIds,
      ...(diplomatic && {diplomatic}), ...(dispatchFrom && {dispatchFrom}), ...(historyOnly && {passiveRecap:true}),
      ...(victoryPath && !state.scenarioId && (!state.conquestOnly || victoryPath === 'domination') && {victoryPath}) };
  });
  const human = state.civs.find(c => c.isHuman)!;
  const record = (title: string, body: string, civIds = [human.id], diplomatic?: true) => entries.push({turn, title, body, civIds, ...(diplomatic && {diplomatic})});
  for (const change of supplyChanges(before,state,human)) entries.push({turn, ...change, civIds:[human.id]});
  for (const event of events) {
    if (event.type === 'CIV_ELIMINATED' && event.civId === human.id) {
      record('Defeat', '당신의 문명이 멸망했습니다.');
    } else if (event.type === 'GOVERNMENT_ADOPTED' && event.civId === human.id) {
      const g = GOVERNMENTS_BY_ID[event.governmentId]!;
      record(g.name + ' 채택됨', governmentBenefit(g) + '.' + (g.perk ? ' ' + perkSummary(g.perk, g.yieldType) : ''));
    } else if (event.type === 'SPY_RESOLVED') {
      const detail = spyReport(before, event, human.id);
      if (detail) record(event.success ? '첩보 보고' : '간첩 검거', detail,
        event.success && event.rivalId === human.id ? [human.id] : [event.civId, event.rivalId]);
    } else if (event.type === 'RESEARCH_INSIGHT' && event.civId === human.id) {
      const tech = TECHS_BY_ID[event.techId]!;
      record(tech.name + ' 통찰', tech.insight!.hint + ' · 완료. 저장된 과학: ' + event.amount + '.');
    } else if (event.type === 'VICTORY_STAGES_EARNED' && event.civId === human.id) {
      const covered = new Set(reports.flatMap(report=>report.coversStages ?? []));
      const routine: string[] = [];
      for (const path of Object.keys(paths) as Path[]) {
        if (state.scenarioId || (state.conquestOnly && path !== 'domination')) continue;
        const milestones = VICTORY_STAGES[path].filter(stage=>event.stageIds.includes(stage.id) && !covered.has(stage.id));
        const notable = milestones.filter(stage=>significantStages.has(stage.id));
        if (notable.length) entries.push({turn,title:victoryStageTitle,body:notable.map(stage=>stage.label).join(' · '),
          civIds:[human.id],victoryStage:true,victoryPath:path,passiveRecap:true});
        routine.push(...milestones.filter(stage=>!significantStages.has(stage.id)).map(stage=>stage.label));
      }
      if (routine.length) entries.push({turn,title:victoryStageTitle,body:routine.join(' · '),civIds:[human.id],victoryStage:true,passiveRecap:true});
      const reward = [event.reward?.gold ? '+' + event.reward.gold + ' 금' : '', event.reward?.science ? '+' + event.reward.science + ' 과학' : ''].filter(Boolean);
      if (reward.length) entries.push({turn,title:'단계 보상',body:reward.join(' · '),civIds:[human.id],passiveRecap:true});
    } else if (event.type === 'CONQUEST_CONTINUED') {
      record('정복 계속', '캠페인이 재개되었습니다. 이제 완전 정복은 모든 도시의 지배를 요구합니다.');
    } else if (event.type === 'VICTORY') {
      const winner = state.civs.find(c => c.id === event.civId)!;
      const kind = event.victoryType === 'tech' ? 'technology' : event.victoryType;
      const name = winner.isHuman || relation(state, human.id, winner.id).met ? CIVS_BY_ID[winner.templateId]!.name : '먼 문명';
      const scenario = state.scenarioId && scenarioById(state.scenarioId);
      record(winner.isHuman ? 'Victory' : 'Defeat', scenario ? scenario.name + ' 완료. ' + scenario.ending :
        name + (kind === 'economic' ? '이(가) 승리했습니다: ' : '이(가) 승리했습니다: ') + kind + '', [human.id, winner.id]);
    } else if (event.type === 'UNIT_PURCHASED' && state.units[event.unitId]?.ownerCivId === human.id) {
      const name = UNITS_BY_ID[state.units[event.unitId]!.typeId]!.name;
      record(name + ' 구매됨', state.cities[event.cityId]!.name + '이(가) 모집했습니다: ' + name + ' 비용 ' + event.costGold + ' 금.');
    } else if (event.type === 'UNIT_UPGRADED' && state.units[event.unitId]?.ownerCivId === human.id) {
      record(UNITS_BY_ID[event.fromTypeId]!.name + ' 업그레이드됨', '개장 결과: ' + UNITS_BY_ID[event.toTypeId]!.name + ' 비용 ' + event.costGold + ' 금.');
    } else if (event.type === 'RAILWAY_WORK' && event.status !== 'building') {
      const home = state.cities[event.cityId], dest = state.cities[event.destinationId];
      if (home?.ownerCivId === human.id && dest)
        record(event.status === 'complete' ? '철도 완성' : '철도 부설 의뢰', home.name + ' – ' + dest.name);
    } else if (event.type === 'CARAVAN_ROUTE') {
      const home = before.cities[event.cityId] ?? state.cities[event.cityId];
      const host = before.cities[event.destinationId] ?? state.cities[event.destinationId];
      if (!home || !host) continue;
      const own = home.ownerCivId === human.id;
      const hostPaid = event.status === 'returned' && host.ownerCivId === human.id && event.hostGold;
      if (!own && !hostPaid) continue;
      const towns = home.name + ' – ' + host.name;
      const earnings = event.food ? event.food + ' 식량 → ' + home.name : (own ? event.gold : event.hostGold) + ' 금, 금고로';
      const detail = event.status === 'returned' ? earnings + '.' : event.status === 'interrupted'
        ? '경로가 닫혔습니다. 완료되지 않은 왕복은 대금이 없습니다.' : event.status === 'recalled'
        ? '상인이 새 임무를 받을 준비가 되었습니다.' : '상인이 출발했습니다.';
      record(event.status === 'returned' ? (event.freight ? '철도 화물 배달' : '상인 배달') : '상인 ' + event.status,
        towns + ' · ' + detail, [home.ownerCivId, host.ownerCivId]);
    } else if (event.type === 'TILE_TERRAFORMED') {
      const city = state.cities[event.cityId];
      if (city?.ownerCivId === human.id) record('토목 공사 완료', city.name + ' · ' +
        TERRAIN_BY_ID[event.from]!.name + ' → ' + TERRAIN_BY_ID[event.to]!.name + ' (' +
        event.tile.x + ', ' + event.tile.y + ') 비용 ' + event.gold + ' 금.');
    } else if (event.type === 'TILE_IMPROVED') {
      const city = state.cities[event.cityId];
      if (city?.ownerCivId === human.id) record(IMPROVEMENTS_BY_ID[event.improvement]!.name + ' 건설됨',
        city.name + '이(가) 토지를 개선했습니다 (' + event.tile.x + ', ' + event.tile.y + ').');
    } else if (event.type === 'CITY_GREW' || event.type === 'PRODUCTION_COMPLETED') {
      const city = state.cities[event.cityId];
      if (city?.ownerCivId !== human.id) continue;
      if (event.type === 'CITY_GREW') {
        record(city.name + ' 성장', '인구 도달: ' + event.population + '.');
      } else if (event.kind !== 'wonder' && BUILDINGS_BY_ID[event.id]?.kind !== 'module') {
        const unit = event.kind === 'unit';
        const name = (unit ? UNITS_BY_ID[event.id] : BUILDINGS_BY_ID[event.id])!.name;
        const reward = programReward(event.id);
        record(name + (unit ? ' 생산됨' : ' 완료됨'), reward ? city.name + ' 획득: ' + reward + '.' :
          (unit ? '생산 도시: ' : '건설 도시: ') + city.name + '.');
      }
    } else if (event.type === 'DIPLOMACY_OFFER_RESOLVED' && !event.accepted && event.kind !== 'tribute' &&
        (event.fromCivId === human.id || event.toCivId === human.id)) {
      const rival = state.civs.find(c => c.id === (event.fromCivId === human.id ? event.toCivId : event.fromCivId))!;
      const name = CIVS_BY_ID[rival.templateId]!.name;
      record('제안 거절', event.fromCivId === human.id
        ? name + '이(가) 당신의 제안을 거절했습니다: ' + event.kind + ''
        : '거절한 제안: ' + name + '' + event.kind + '', [human.id, rival.id], true);
    } else if (event.type === 'DIPLOMACY_CHANGED' && event.action === 'SEND_DELEGATION' &&
        [event.civId,event.targetCivId].includes(human.id)) {
      const actor = state.civs.find(c => c.id === (event.civId === human.id ? event.targetCivId : event.civId))!;
      const name = CIVS_BY_ID[actor.templateId]!.name;
      record('사절단 접수', event.civId === human.id ? '사절이 도착했습니다: ' + name + '. 지급 금: ' + DELEGATION_COST + ' 금. 그 궁정의 호감이 +2 오르고, 관계 화면에서 그들의 금고와 문화 이정표를 읽을 수 있습니다.' :
        name + '이(가) 당신의 궁정에 사절단을 설치했습니다. 그 사절은 이제 당신의 금고와 문화 이정표를 읽을 수 있습니다.', [human.id,actor.id], true);
    } else if (event.type === 'DIPLOMACY_CHANGED' && event.action === 'TRADE_DEAL' &&
        (event.civId === human.id || event.targetCivId === human.id)) {
      const rival = state.civs.find(c => c.id === (event.civId === human.id ? event.targetCivId : event.civId))!;
      const name = CIVS_BY_ID[rival.templateId]!.name;
      if (event.terms) {
        const playerOffered = event.civId === human.id;
        const given = describeSide(playerOffered ? event.terms.offer : event.terms.request);
        const received = describeSide(playerOffered ? event.terms.request : event.terms.offer);
        const supply = event.terms.offer.resources.length || event.terms.request.resources.length;
        const body = [given && '지급: ' + name + ' ' + given + '.', received && name + '로부터 수령: ' + received + '.',
          supply && '자원 공급 합의, 턴까지: ' + (state.turn + TRADE_DURATION - 1) + '.'].filter(Boolean).join(' ');
        record(given && received ? '교역 협정 서명' : '외교 선물', body, [human.id, rival.id], true);
      } else record('교역 협정 서명', '당신의 문명이 교역 협정에 서명했습니다: ' + name + '.', [human.id, rival.id], true);
    } else if (event.type === 'CITY_STARVED' && state.cities[event.cityId]?.ownerCivId === human.id) {
      record(state.cities[event.cityId]!.name + ' 기아 발생', '식량이 바닥나 도시 인구가 줄었습니다: ' + event.population + '.');
    } else if (event.type === 'QUEUE_ITEM_DROPPED' && state.cities[event.cityId]?.ownerCivId === human.id) {
      const item = event.kind === 'unit' ? UNITS_BY_ID[event.id] : BUILDINGS_BY_ID[event.id];
      record((item?.name ?? event.id) + ' 취소됨', state.cities[event.cityId]!.name + ' — 더는 지을 수 없습니다. 생산은 다음 항목으로 이월됩니다.');
    } else if (event.type === 'RANGED_ATTACK_RESOLVED' || (event.type === 'COMBAT_RESOLVED' && (!event.capturedCityId || event.defenderId))) {
      const sides = playerCombatants(before, event, human.id);
      if (!sides) continue;
      const from = (sides.attacking ? '아군 ' : '적 ') + sides.attacker;
      const to = (sides.attacking ? '적 ' : '아군 ') + sides.defender;
      const location = '(' + event.target.x + ', ' + event.target.y + ')';
      const terrain = combatGround(event.terrain).summary;
      if (event.type === 'RANGED_ATTACK_RESOLVED') {
        const result = event.damage ? from + ' 명중 → ' + to : from + ' 빗나감 → ' + to;
        const loss = event.damage && !event.defenderHpAfter ? (event.defenderId ? ' · 유닛 손실' : ' · 주둔군 전멸') : '';
        record(event.damage ? '사격 명중' : '사격 빗나감', result + ' 대상 ' + location + '. ' +
          event.damage + ' 피해 · 남은 체력 ' + event.defenderHpAfter + '' + loss + '. ' + terrain, sides.civIds);
      } else {
        const won = sides.attacking === event.attackerWon;
        const result = event.withdrew ? from + ' 후퇴: ' + to : event.attackerWon ? from + ' 승리 → ' + to : from + ' 패배 ← ' + to;
        record(event.withdrew ? '기병 후퇴' : won ? '전투 승리' : '전투 패배',
          result + '. 전투 위치: ' + location + '. ' + terrain, sides.civIds);
      }
    }
  }
  // An anonymous world report stays anonymous even after its author is encountered.
  const knownIds = new Set(chronicleCivs(state).map(civ => civ.id));
  for (const entry of entries) entry.civIds = [...new Set(entry.civIds)].filter(id => knownIds.has(id));
  return { notices: state.winner || isEliminated(state, human) ? [] : reports.filter(report=>!report.historyOnly), records: entries };
}

/** Select one recorded decision of each kind, from the chronicle this seat actually saw. */
export function campaignTurningPoints(history: HistoryEntry[], civId: string) {
  const selected = new Map<string, HistoryEntry>();
  for (const entry of history) {
    const own = entry.civIds?.includes(civId);
    if (/ (우주선 발사|세계 은행 착공)$/.test(entry.title)) selected.set('deadline',entry);
    else if (own && entry.title.includes(' 재개: ') && entry.body.endsWith('기존 항목을 계속할 수 있습니다.')) selected.set('production',entry);
    else if (own && (entry.title === '교역 협정 서명' || /^평화: /.test(entry.title))) selected.set('treaty',entry);
  }
  return [...selected.values()].sort((a,b) => a.turn - b.turn);
}

function chronicleCivs(state: GameState) {
  const human = state.civs.find(c => c.isHuman)!;
  return [human, ...state.civs.filter(c => c !== human && c.templateId !== 'barbarians' && relation(state, human.id, c.id).met)];
}

// Earlier saves stored only the printed report. Recover participants from
// identifiable report formats and leave ambiguous world news in All events.
export function restoreHistory(raw: unknown, state: GameState): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const civs = chronicleCivs(state);
  const human = civs[0]!.id;
  return raw.flatMap(entry => {
    if (!entry || !Number.isInteger(entry.turn) || typeof entry.title !== 'string' || typeof entry.body !== 'string') return [];
    const {turn, title, body} = entry as HistoryEntry;
    if (Array.isArray(entry.civIds)) {
      const civIds = civs.filter(c => entry.civIds.includes(c.id)).map(c => c.id);
      return [{turn, title, body, ...(entry.diplomatic === true && {diplomatic:true as const}),
        ...(typeof entry.cityId === 'string' && Object.hasOwn(state.cities,entry.cityId) && {cityId:entry.cityId}),
        ...(typeof entry.victoryPath === 'string' && Object.hasOwn(paths,entry.victoryPath) && {victoryPath:entry.victoryPath as Path}),
        ...(entry.victoryStage === true && {victoryStage:true as const}),
        ...(entry.passiveRecap === true && {passiveRecap:true as const}),
        ...(entry.diplomatic === true && civIds.includes(entry.dispatchFrom) && entry.dispatchFrom !== human && {dispatchFrom:entry.dispatchFrom}),
        civIds}];
    }
    for (const civ of civs.slice(1)) {
      const name = CIVS_BY_ID[civ.templateId]!.name;
      if ([name + ' 멸망', name + ' 우주선 발사', name + ' 세계 은행 착공'].includes(title) ||
        (title.endsWith(' 완료됨') && body.startsWith(name + ' 완료: ')))
        return [{turn, title, body, civIds: [civ.id]}];
      if (['첫 접촉: ' + name, '평화: ' + name, '동맹: ' + name, '우호: ' + name,
        '규탄: ' + name, name + '이(가) 당신을 규탄',
        name + '이(가) 당신에게 선전포고', '선전포고: ' + name].includes(title) ||
        (title === '사절단 접수' && (body.startsWith('사절이 도착했습니다: ' + name + '.') || body.startsWith(name + ' 사절단 설치'))) ||
        (['교역 협정 서명','외교 선물'].includes(title) && (body.includes(' 상대: ' + name + '.') ||
          body.includes('지급: ' + name + ' ') || body.includes(name + '로부터 수령: '))) ||
        (title === 'Defeat' && body.startsWith(name + ' 승리: ')))
        return [{turn, title, body, civIds: [human, civ.id]}];
    }
    const personal = /( 건설됨| 성장| 생산됨| 채택됨| 발견: ?| 연구 완료: ?| 완료됨| 업그레이드됨| 구매됨)$/.test(title) ||
      ['첫 정착민들','첫 정착민','위인 등장','군단 출진','Victory','Defeat','전투 승리','전투 패배',
        '기병 후퇴','야만인 야영지 소탕','고대 유적 탐험','마을 방문'].includes(title) || body.startsWith('건설 도시: ');
    return [{turn, title, body, civIds: personal ? [human] : []}];
  });
}

export function bindEventHistory(read: () => HistoryEntry[], game: () => GameState, openCounsel: () => void, openCity: (id:string) => void) {
  const dialog = document.querySelector<HTMLDialogElement>('#event-history')!;
  const scroll = dialog.querySelector<HTMLElement>('.chronicle-pages')!;
  const tabs = document.getElementById('chronicle-tabs')!;
  let selected = 'all';
  function renderEntries() {
    scroll.setAttribute('aria-labelledby', 'chronicle-tab-' + selected);
    if (selected === 'report') {
      scroll.replaceChildren(renderTurnReport(game(), recentReports(read(), game().turn), () => {
        dialog.close();
        openCounsel();
      }, id => { dialog.close(); openCity(id); }));
      return;
    }
    const entries = selected === 'all' ? read() : read().filter(e => e.civIds?.includes(selected));
    const fragment = document.createDocumentFragment();
    let group: HTMLOListElement | undefined;
    let turn: number | undefined;
    for (let index = entries.length - 1; index >= 0; index--) {
      const entry = entries[index]!;
      if (entry.turn !== turn || !group) {
        turn = entry.turn;
        const heading = document.createElement('h3');
        heading.id = 'chronicle-turn-' + turn;
        heading.tabIndex = -1;
        heading.textContent = '턴 ' + turn + ' · ' + campaignDate(game(),turn);
        group = document.createElement('ol');
        fragment.append(heading, group);
      }
      const item = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = entry.title;
      const body = document.createElement('p');
      body.textContent = entry.body;
      item.append(title, body);
      group.append(item);
    }
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.textContent = selected === 'all' ? '앞으로의 발견·전투·도시 보고가 여기에 표시됩니다.' : '이 문명의 기록된 사건이 아직 없습니다.';
      fragment.append(empty);
    }
    scroll.replaceChildren(fragment);
  }
  function render() {
    const civs = chronicleCivs(game());
    if (selected !== 'report' && !civs.some(c => c.id === selected)) selected = 'all';
    const hadFocus = tabs.contains(document.activeElement);
    const filters = [...(game().turn > 1 && !game().winner ? [{id:'report', label:'턴 보고', portrait:''}] : []), {id:'all', label:'모든 사건', portrait:''}, ...civs.map(c => ({
      id:c.id, label:CIVS_BY_ID[c.templateId]!.name, portrait:'/assets/diplomacy/' + c.templateId + '.webp',
    }))];
    tabs.replaceChildren(...filters.map(({id, label, portrait}) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = 'chronicle-tab-' + id;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', scroll.id);
      button.setAttribute('aria-selected', String(id === selected));
      button.tabIndex = id === selected ? 0 : -1;
      if (portrait) {
        const image = document.createElement('img');
        image.src = portrait;
        image.alt = '';
        button.append(image);
      }
      button.append(label);
      button.onclick = () => {
        selected = id;
        for (const tab of tabs.querySelectorAll('button')) {
          tab.tabIndex = tab === button ? 0 : -1;
          tab.setAttribute('aria-selected', String(tab === button));
        }
        button.focus();
        renderEntries();
        scroll.scrollTop = 0;
      };
      return button;
    }));
    if (hadFocus) tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    renderEntries();
  }
  tabs.onkeydown = event => {
    const buttons = [...tabs.querySelectorAll('button')];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const index = {Home: 0, End: buttons.length - 1, ArrowLeft: (i + buttons.length - 1) % buttons.length,
      ArrowRight: (i + 1) % buttons.length}[event.key];
    if (index === undefined) return;
    event.preventDefault();
    buttons[index]?.click();
  };
  function open(tab: 'all' | 'report') {
    selected = tab;
    render();
    dialog.showModal();
    scroll.scrollTop = 0;
    tabs.querySelector<HTMLButtonElement>('[aria-selected="true"]')!.focus();
  }
  const button = document.getElementById('btn-history')!;
  const currentTab = () => game().turn > 1 && !game().winner ? 'report' : 'all';
  button.onclick = () => open(currentTab());
  document.getElementById('endgame-history')!.onclick = () => open('all');
  document.getElementById('result-turns')!.onclick = event => {
    const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href^="#chronicle-turn-"]');
    if (!link) return;
    event.preventDefault();
    open('all');
    const heading = document.getElementById(link.hash.slice(1));
    heading?.focus({preventScroll:true});
    heading?.scrollIntoView({block:'start'});
  };
  dialog.querySelector<HTMLButtonElement>('header button')!.onclick = () => dialog.close();
  const refresh = () => {
    button.querySelector('span')!.textContent = currentTab() === 'report' ? '턴 보고' : '사건 기록';
    if (dialog.open) render();
  };
  refresh();
  return refresh;
}
