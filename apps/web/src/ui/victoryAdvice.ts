import { BALANCE, BUILDINGS_BY_ID, CIVS_BY_ID, TECHS_BY_ID, UNITS_BY_ID } from '@meridian/content';
import {
  achievementProgress, buildThreatMap, canLaunch, capitalsRequired, cityWorkforce, workshopTurns, CULTURAL_TARGET, economicStandingRate, getAvailableBuilds, getTileIndex, hasBit, hasWorldBank,
  isEliminated, isProductionAvailable, knowsCity, MODULES, originalCapitalIds, ownsOriginalCapital, relation, standingTarget, victoryStageReport,
  type City, type Civilization, type GameState, type ProductionOrder,
} from '@meridian/sim-core';
import { orderName } from './cityPlanning.js';
import { nextVictoryResearch, pathStatus, type Path } from './victoryPaths.js';

type AdviceAction = {kind:'production'; cityId:string; itemId:string} | {kind:'research'; techId:string} | {kind:'map'; cityId:string};
type Step = {nextStep:string; action?:AdviceAction; tradeoff?:string};
export interface VictoryRecommendation extends Step { path:Path; reason:string }
export interface VictoryAdvice { primary:VictoryRecommendation; alternative?:VictoryRecommendation }

const number = (value:number) => value.toLocaleString('en-US');

export function victoryAdvice(state: GameState, selectedPath?: Path): VictoryAdvice | undefined {
  const civ = state.civs.find(c => c.isHuman);
  if (!civ || state.winner || state.scenarioId || isEliminated(state,civ)) return;
  const cities = Object.values(state.cities);
  const owned = cities.filter(c => c.ownerCivId === civ.id);
  const capital = owned.find(c => c.isCapital);
  const original = 'city_' + civ.templateId + '_1';
  const capitals = originalCapitalIds(state);
  const held = capitals.filter(id => state.cities[id]?.ownerCivId === civ.id).length;
  const captured = capitals.filter(id => id !== original && state.cities[id]?.ownerCivId === civ.id).length;
  const nextCapital = capitals.map(id => state.cities[id]).find(c => c && c.ownerCivId !== civ.id &&
    knowsCity(civ,c,state.map.width) && relation(state,civ.id,c.ownerCivId).status === 'war');
  const founding = '정착민으로 첫 도시를 건설하세요.';
  if (state.conquestOnly) return {primary:{path:'domination',reason:'정복만이 이 캠페인을 끝낼 수 있습니다.',
    nextStep:owned.length ? pathStatus(state,civ,'domination').action : founding}};

  const stages = victoryStageReport(state,civ);
  const effects = CIVS_BY_ID[civ.templateId]!.effects;
  const knows = (id:string) => civ.unlockedTechs.includes(id);
  const has = (id:string) => owned.some(c => c.buildings.includes(id));
  const queued = (id:string) => owned.find(c => c.productionQueue.some(p => p.id === id));
  const apollo = owned.some(c => c.wonders?.includes('apollo_program'));
  const unitedNations = cities.find(c => c.wonders?.includes('united_nations'));
  const holdsUN = !!unitedNations && unitedNations.ownerCivId === civ.id;
  const modules = MODULES.filter(id => civ.spaceshipModules.includes(id)).length;
  const milestones = civ.culturalMilestones;
  const landArmy = Object.values(state.units).filter(u => u.ownerCivId === civ.id &&
    UNITS_BY_ID[u.typeId]?.domain === 'land' && UNITS_BY_ID[u.typeId]!.attack > 0).length;
  const venue = (program:string) => BUILDINGS_BY_ID[program]!.program!.venue;
  const projectName = (id:string) => BUILDINGS_BY_ID[id]!.name;
  const builds = new Map<string,ReturnType<typeof getAvailableBuilds>>();
  function workshop(id:string, cities:City[] = owned): Step | undefined {
    const kind = BUILDINGS_BY_ID[id]!.kind;
    const project: ProductionOrder = {kind:kind === 'module' ? 'wonder' : kind,id};
    function rankSites(world:GameState, cities:City[]) {
      return cities.flatMap(city => {
        const available = (world === state && builds.get(city.id)) || getAvailableBuilds(world,city);
        if (world === state) builds.set(city.id,available);
        if (!isProductionAvailable(available,project)) return [];
        const position = city.productionQueue.findIndex(item => item.id === id);
        const queue = position < 0 ? [...city.productionQueue,project] : city.productionQueue.slice(0,position+1);
        return [{city, position, turns:workshopTurns(world,city,civ!,queue,available)}];
      }).sort((a,b) => a.turns-b.turns || a.city.id.localeCompare(b.city.id));
    }
    const sites = rankSites(state,cities);
    const best = sites.find(site => site.position >= 0) ?? sites[0];
    if (!best) return;
    const host = best.city, active = best.position >= 0;
    if (!active && !Number.isFinite(best.turns))
      return {nextStep:'정체된 생산 해결: ' + host.name + ' — 대기 전: ' + projectName(id) + '.'};
    // An existing project leads back to its queue even when a unique wonder is already reserved.
    const action = {kind:'production' as const,cityId:host.id,itemId:id};
    const verb = !active ? '대기: ' : best.position === 0 ? '완료: ' : '대기 중인 항목 검토: ';
    let nextStep = verb + projectName(id) + ' — 도시: ' + host.name + '.';
    if (kind === 'module' || id === 'apollo_program') {
      nextStep += Number.isFinite(best.turns) ? ' 약 ' + best.turns + (best.turns === 1 ? ' 턴' : ' 턴') + ' (현재 생산 속도).'
        : ' 생산이 일시 중지되었습니다.';
      // A queued ship project is reserved empire-wide. Compare other cities as if the player removed it.
      if (active && best.turns > 1) {
        const unreserved = {...state, cities:{...state.cities,[host.id]:{...host,
          productionQueue:host.productionQueue.filter(order => order.id !== id)}}};
        const faster = rankSites(unreserved,owned.filter(city => city.id !== host.id))[0];
        if (faster && Number.isFinite(faster.turns) && faster.turns + 1 < best.turns) nextStep += ' 대기열에서 빼면 ' + host.name + ', ' +
          faster.city.name + '이(가) 완료 가능: ' + faster.turns + (faster.turns === 1 ? ' 턴' : ' 턴') +
          ' (현재 대기열 기준).';
      }
    }
    if (kind !== 'module' && kind !== 'wonder') return {nextStep,action};
    const available = builds.get(host.id)!;
    const queue = host.productionQueue;
    const queuedDefender = queue.find(order => order.kind === 'unit' && available.units.some(unit =>
      unit.id === order.id && unit.domain === 'land' && unit.attack > 0));
    const unit = queuedDefender ?? available.units.filter(u => u.domain === 'land' && u.attack > 0)
      .sort((a,b) => b.defense - a.defense || a.cost - b.cost).map(u => ({kind:'unit' as const,id:u.id}))[0];
    if (!unit) return {nextStep,action};
    // Keep all work ahead of the first competing order. Both choices use the same stockpile and output.
    const first = queue.findIndex(order => order.id === project.id || order === queuedDefender);
    const prefix = first < 0 ? queue : queue.slice(0,first);
    const finish = (...orders:ProductionOrder[]) =>
      state.turn - 1 + workshopTurns(state,host,civ!,[...prefix,...orders],available);
    const projectFirst = finish(project), defenderAfter = finish(project,unit);
    const defenderFirst = finish(unit), projectAfter = finish(unit,project);
    if (![projectFirst,defenderAfter,defenderFirst,projectAfter].every(Number.isFinite)) return {nextStep,action};
    const defender = orderName(unit), name = projectName(id);
    const tradeoff = '현재 속도로 ' + name + ' 먼저 완료 턴: ' + projectFirst + ' 그리고 ' +
      defender + ' 완료 턴: ' + defenderAfter + '. 먼저 생산: ' + defender + ' (완료 턴 ' + defenderFirst +
      ', and ' + name + ' 완료 턴: ' + projectAfter + '.';
    return {nextStep,action,tradeoff};
  }
  function research(target:string): Step {
    const id = nextVictoryResearch(civ!,target);
    if (!id) return {nextStep:'요구 조건 검토: ' + TECHS_BY_ID[target]!.name + ''};
    const verb = civ!.activeTechId === id ? '연구 계속: ' : '연구: ';
    return {nextStep:verb + TECHS_BY_ID[id]!.name + (id === target ? '.' : ' 목표: ' + TECHS_BY_ID[target]!.name + '.'),
      action:{kind:'research',techId:id}};
  }

  // Levels 0–2 describe an opening, 3–6 an established route, and 7–9 a final
  // project or secured victory. Recorded milestones break ties without relying on a single turn’s income.
  type Candidate = {path:Path; level:number; evidence:number; reason:string; step:()=>Step};
  const candidates:Candidate[] = [];
  function consider(path:Path, level:number, reason:string, step:()=>Step) {
    if (selectedPath && path !== selectedPath) return;
    const evidence = stages[path].filter(stage => stage.earned || (stage.metric !== 'cityShare' && stage.value >= stage.target)).length;
    candidates.push({path,level,evidence,reason,step});
  }

  const flight = civ.arrivalTurn !== undefined && ownsOriginalCapital(state,civ);
  const techLevel = flight ? 8 : canLaunch(state,civ) ? 7 : modules >= 3 ? 6 : apollo || modules ? 5 :
    knows('rocketry') || queued('apollo_program') ? 4 : knows('university') || has('university') ? 3 :
    has('library') || effects.libraryDiscount ? 2 : knows('writing') ? 1 : 0;
  const techReason = flight ? '우주선 도착 예정 턴: ' + civ.arrivalTurn + '.' :
    modules ? modules + ' / ' + MODULES.length + ' 모듈 조립 완료.' : apollo ? '제국이 아폴로 계획을 완성했습니다.' :
    knows('rocketry') ? '로켓 공학이 아폴로 계획을 열었습니다.' : has('university') || knows('university') ? '대학 연구가 로켓 공학으로 가는 길을 열었습니다.' :
    has('library') ? '제국이 이미 도서관을 운영 중입니다.' : knows('writing') ? '이미 도서관을 여는 문자를 알고 있습니다.' :
    effects.libraryDiscount ? '당신의 문명은 도서관을 할인된 비용으로 지을 수 있습니다.' : '초기 도서관은 로켓 공학까지의 모든 후속 발견을 뒷받침합니다.';
  consider('tech',techLevel,techReason,() => {
    if (flight || canLaunch(state,civ)) return {nextStep:pathStatus(state,civ,'tech').action};
    if (modules === MODULES.length && !ownsOriginalCapital(state,civ))
      return {nextStep:'발사를 위해 원래 수도를 되찾으세요.'};
    if (!knows('writing') && !knows('rocketry')) return research('writing');
    if (!knows('rocketry')) return (!has('library') && workshop('library')) || research(knows('university') ? 'rocketry' : 'university');
    if (!apollo && modules < MODULES.length) return workshop('apollo_program') ?? {nextStep:pathStatus(state,civ,'tech').action};
    const missing = MODULES.filter(id => !civ.spaceshipModules.includes(id));
    for (const id of missing.filter(id => !queued(id))) {
      const order = workshop(id);
      if (order) return order;
    }
    const locked = missing.find(id => !knows(BUILDINGS_BY_ID[id]!.unlockTech!));
    if (locked) return research(BUILDINGS_BY_ID[locked]!.unlockTech!);
    return (missing[0] && workshop(missing[0])) || (!knows('space_flight') ? research('space_flight') : {nextStep:pathStatus(state,civ,'tech').action});
  });

  const standing = Math.floor(civ.economicStanding ?? 0);
  const targetStanding = standingTarget(state);
  const standingReady = standing >= targetStanding;
  const chartered = hasWorldBank(state, civ.id);
  const standingRate = economicStandingRate(state, civ.id);
  const banking = knows('banking'), economics = knows('economics');
  if (capital || !owned.length) {
    const underway = capital?.productionQueue[0]?.id === 'world_bank';
    const coast = effects.coastGold && (owned.length ? owned.some(city => cityWorkforce(state,city).plots.some(p => p.tile.terrain === 'coast')) :
      state.map.tiles.some((tile,index) => tile.terrain === 'coast' && hasBit(civ.visibleBitset,index)));
    const bankLevel = chartered ? 9 : underway ? 7 : standingReady && economics ? 6 : standing >= targetStanding * 0.6 ? 5 :
      standing >= targetStanding * 0.25 ? 4 :
      banking || has('bank') ? 3 : has('market') || effects.interest ? 2 : coast ? 1 : 0;
    const standingLabel = number(standing) + ' / ' + number(targetStanding) + ' 경제 위상 (+' + standingRate + '/turn)';
    const bankReason = underway ? '수도가 세계 은행 설립 인가를 진행 중입니다.' :
      chartered ? '세계 은행이 수도에서 설립 인가되었습니다.' : bankLevel >= 4 ? '제국 보유: ' + standingLabel + '.' :
      banking ? '은행과 교역로가 경제 위상을 키웁니다 (+' + standingRate + '/turn).' :
      has('market') ? '시장과 상인이 경제 위상을 쌓습니다.' :
      effects.interest ? '금고는 캠페인 시작부터 이자를 얻습니다.' :
      coast ? '당신의 문명은 작업한 해안 타일에서 추가 금을 얻습니다.' : '제국 보유: ' + standingLabel + '.';
    consider('economic',bankLevel,bankReason,() => {
      if (chartered || underway) return {nextStep:pathStatus(state,civ,'economic').action};
      if (standingReady && economics && capital) return workshop('world_bank',[capital]) ?? {nextStep:pathStatus(state,civ,'economic').action};
      if (!economics && (bankLevel >= 4 || !knows('currency'))) return research(bankLevel >= 4 ? 'economics' : 'currency');
      return workshop('caravan') ?? workshop('bank') ?? workshop('market') ??
        (!economics ? research('economics') : {nextStep:'경제 위상 목표: ' + number(targetStanding) + ' — 세계 은행 해금.'});
    });
  }

  const foreignUN = unitedNations && !holdsUN;
  const cultureStrength = holdsUN && milestones >= CULTURAL_TARGET ? 9 : holdsUN || milestones >= CULTURAL_TARGET ? 6 :
    milestones >= CULTURAL_TARGET * .75 ? 5 : milestones >= 5 || queued('united_nations') ? 4 :
    knows('democracy') || milestones >= 3 ? 3 : has('temple') || effects.templeCulture ? 2 : milestones ? 1 : 0;
  // Once another court has built the wonder, earning milestones alone cannot finish the campaign.
  const cultureLevel = foreignUN ? Math.min(cultureStrength,knowsCity(civ,unitedNations,state.map.width) ? 5 : 4) : cultureStrength;
  const cultureReason = holdsUN ? '국제 연합 보유, 이정표: ' + milestones + ' / ' + CULTURAL_TARGET + '개.' :
    milestones ? '제국이 얻은 문화 이정표: ' + milestones + ' / ' + CULTURAL_TARGET + '개.' :
    has('temple') ? '신전이 예술 축제를 열어 위인을 끌어들일 수 있습니다.' : effects.templeCulture ? '당신 문명의 신전은 추가 문화를 생산합니다.' :
    knows('democracy') ? '민주주의가 국제 연합을 열었습니다.' : '도시 문화가 문화 이정표를 주는 위인을 끌어들입니다.';
  consider('cultural',cultureLevel,cultureReason,() => {
    if (holdsUN && buildThreatMap(state,civ.id)[getTileIndex(unitedNations.pos.x,unitedNations.pos.y,state.map.width)]! > 0)
      return {nextStep:'보강: ' + unitedNations.name + '. 적 병력이 국제 연합의 타격 거리 안에 있습니다.',
        action:{kind:'map',cityId:unitedNations.id}};
    if (holdsUN && milestones >= CULTURAL_TARGET) return {nextStep:'턴 종료까지 국제 연합을 유지하세요.'};
    if (!holdsUN && (knows('democracy') || milestones >= CULTURAL_TARGET)) {
      if (unitedNations) return knowsCity(civ,unitedNations,state.map.width)
        ? {nextStep:'장악: ' + unitedNations.name + ' — 국제 연합 보유 도시.',action:{kind:'map',cityId:unitedNations.id}}
        : {nextStep:'국제 연합을 보유한 도시를 찾아 장악하세요.'};
      if (!knows('democracy')) return research('democracy');
      const order = workshop('united_nations');
      if (order) return order;
    }
    // An achievement one step from completion is the quickest milestone on offer.
    const close = achievementProgress(state,civ).find(a => !a.earned && a.achievement.kind !== 'wondersInCity' &&
      a.reached === a.achievement.count - 1);
    const finish = close && workshop(close.achievement.kind === 'festivals' ? 'arts_festival' : close.achievement.building!);
    if (close && finish) return {...finish, nextStep:'하나 더 완료하면: ' + close.achievement.name + ' (+' +
      BALANCE.culture.achievementMilestones + (BALANCE.culture.achievementMilestones === 1 ? ' 이정표). ' : ' 이정표). ') + finish.nextStep};
    return workshop(has(venue('arts_festival')) ? 'arts_festival' : 'temple') ??
      {nextStep:'도시가 문화를 생산하게 해 다음 위인을 끌어들이세요.'};
  });

  const capitalsNeeded = capitalsRequired(capitals.length);
  const dominationLevel = capitals.length && held >= capitalsNeeded ? 9 : captured && held === capitalsNeeded - 1 ? 6 :
    captured > 1 ? 5 : captured ? 4 : nextCapital && landArmy >= 3 ? 3 : effects.horseMove ? 2 : 0;
  const dominationReason = captured ? '지배 중: ' + held + ' / 정복 필요 수도 ' + capitalsNeeded + '개 원래 수도.' :
    nextCapital && landArmy >= 3 ? '보유: ' + landArmy + '개 육상 전투 유닛, 적 수도 답사 완료.' :
    effects.horseMove ? '기마 유닛은 이동력을, 기사는 공격력을 얻습니다.' : '원래 수도는 소유자가 궁전을 옮겨도 셈합니다.';
  consider('domination',dominationLevel,dominationReason,() => {
    if (held >= capitalsNeeded) return {nextStep:'턴 종료까지 원래 수도를 유지하세요.'};
    if (nextCapital) return {nextStep:'원래 수도 점령을 위해 육상 유닛 집결: ' + nextCapital.name + '.',
      action:{kind:'map',cityId:nextCapital.id}};
    return {nextStep:'병력을 투입하기 전에 라이벌 원래 수도의 접근로를 정찰하세요.'};
  });

  candidates.sort((a,b) => b.level-a.level || b.evidence-a.evidence);
  const [first,second] = candidates;
  if (!first?.level) return;
  const advice = (c:Candidate): VictoryRecommendation => ({path:c.path,reason:c.reason,...(owned.length ? c.step() : {nextStep:founding})});
  return {primary:advice(first), ...(second && owned.length && first.level < 7 && second.level >= 3 && first.level-second.level <= 1 ? {alternative:advice(second)} : {})};
}
