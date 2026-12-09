import { BALANCE, BUILDINGS_BY_ID, CIVS_BY_ID, TECH_LIST, TECHS_BY_ID } from '@meridian/content';
import { achievementText } from './perks.js';
import {
  achievementProgress, ARRIVAL_TURNS, branchPrice, branchesRequired, branchState, capitalsRequired, CULTURAL_TARGET, economicStandingRate, hasWorldBank, isEmbargoed, livingRivals, MODULES, knowsCity, openBranchCount, originalCapitalIds, ownsOriginalCapital, relation, standingBreakdown, standingTarget, victoryProgress,
  type Civilization, type GameState,
} from '@meridian/sim-core';

export const paths = {
  domination: { name: 'Domination', image: '/assets/cities/frames/city_era_2.png',
    objective: '원래 수도 전체 중 이 수를 제외하고 점령: ' + BALANCE.conquest.sparedCapitals + '개 (문명이 ' + (BALANCE.conquest.spareFromCourts - 1) + '개 이하면 모든 수도). 일반 마을은 승리를 막지 않습니다.',
    rule: '원래 수도는 함락 후에도 셈합니다. 문명 5개 이상의 게임에서는 수도 하나가 남의 손에 있어도 됩니다. 나머지를 턴 종료 시점에 유지하세요.' },
  tech: { name: 'Spaceflight', image: '/assets/city-ledger/projects/apollo_program.webp',
    objective: '발사: ' + MODULES.length + '모듈 우주선, 비행 기간 ' + ARRIVAL_TURNS + '턴.',
    rule: '아폴로 계획을 짓고, 기술이 도착하는 대로(로켓 공학, 컴퓨터, 우주 비행) 네 개의 선체 모듈을 지은 뒤 원래 수도에서 발사하세요. 도착할 때까지 수도를 지키세요.' },
  economic: { name: 'Economic', image: '/assets/city-ledger/projects/world_bank.webp',
    objective: '건설: ' + BALANCE.standing.target.toLocaleString('en-US') + ' 경제 위상, 세계 은행 설립 인가, 라이벌 수도에 지점 개설.',
    rule: '매 턴 경제 위상을 얻으세요: 국내외 교역로, 서로 다른 사치품·전략 자원, 철도 연결 공장 도시(석탄 필요), 시장, 은행. 금을 써도 위상은 줄지 않습니다. 위상 ' + BALANCE.standing.target.toLocaleString('en-US') + ' 달성과 경제학 연구 후 수도에 세계 은행을 지어 설립 인가를 받고, 외교로 라이벌 수도에 상설 지점을 여세요.' },
  cultural: { name: 'Cultural', image: '/assets/city-ledger/projects/united_nations.webp',
    objective: '획득: ' + CULTURAL_TARGET + '개 이정표, 그리고 국제 연합 보유.',
    rule: '도시들의 문화가 제국 전체 풀을 채워 자동으로 위인을 끌어들입니다(위인당 이정표 +1, 지도 유닛 아님). 불가사의, 문화 업적(각각 가장 먼저 완수한 문명이 보너스), 충성심으로 얻은 도시도 이정표를 줍니다. 국제 연합을 짓거나 점령해 불가사의를 확보하세요.' },
};
export type Path = keyof typeof paths;

// Return a research choice the player can make now, preserving work already on this route.
export function nextVictoryResearch(civ: Civilization, target: string) {
  const options = new Set<string>();
  const visited = new Set(civ.unlockedTechs);
  function visit(id: string) {
    if (visited.has(id)) return;
    visited.add(id);
    const missing = TECHS_BY_ID[id]!.prerequisites.filter(p => !civ.unlockedTechs.includes(p));
    if (missing.length) missing.forEach(visit);
    else options.add(id);
  }
  visit(target);
  return civ.activeTechId && options.has(civ.activeTechId) ? civ.activeTechId : options.values().next().value;
}

const totalConquest = { ...paths.domination,
  objective: '일반 마을을 포함한 모든 도시를 지배하세요.',
  rule: '모든 도시를 빼앗거나 얻고, 건국 정착민을 가진 라이벌을 남기지 마세요. 턴 종료까지 유지하세요.',
};

export function campaignPath(state: GameState, path: Path) {
  return state.conquestOnly && path === 'domination' ? totalConquest : paths[path];
}
const requirement = (label: string, done: boolean, status: string) => ({label, done, status});
const measure = (label: string, value: number, target: number) => ({label, value, target});

export function pathStatus(state: GameState, civ: Civilization, path: Path, viewer = civ) {
  const cities = Object.values(state.cities);
  const owned = cities.filter(c => c.ownerCivId === civ.id);
  const holds = (id: string) => owned.some(c => c.wonders?.includes(id));
  const knows = (id: string) => civ.unlockedTechs.includes(id);
  const end = '이 조건을 턴 종료까지 유지하세요.';
  if (path === 'domination') {
    if (state.conquestOnly) {
      const total = cities.length, remaining = total - owned.length;
      const complete = victoryProgress(state, civ).domination === 1;
      const metric = owned.length + ' / ' + total + '개 도시';
      const action = !owned.length ? '첫 도시를 건설하거나 점령하세요.' :
        remaining ? '남은 도시 지배: ' + remaining + (remaining === 1 ? '개' : '개 도시') + ' — 정복이나 충성심으로.' :
        complete ? end : '라이벌이 아직 도시를 세울 수 있습니다. 그 건국 정착민을 찾으세요.';
      return { metric, action, standing: owned.length + (owned.length === 1 ? '개 도시 보유' : '개 도시 보유'),
        measure: measure('지배 중인 도시', owned.length, total),
        steps: [requirement('일반 마을을 포함한 모든 도시 지배', total > 0 && !remaining, metric),
          requirement('도시나 건국 정착민을 가진 라이벌 제거', complete, complete ? '확보' : '남은 라이벌')] };
    }
    const capitals = originalCapitalIds(state);
    const ownedCapitals = capitals.filter(id => state.cities[id]?.ownerCivId === civ.id);
    const total = capitals.length, needed = capitalsRequired(total), remaining = Math.max(0, needed - ownedCapitals.length);
    const complete = victoryProgress(state, civ).capitalGoal === 1;
    const metric = ownedCapitals.length + ' / ' + needed + '개 원래 수도' + (needed < total ? ' (전체 ' + total + ')' : '');
    const action = !ownedCapitals.length ? '첫 원래 수도를 건설하거나 점령하세요.' :
      remaining ? '남은 도시 지배: ' + remaining + (remaining === 1 ? '개 원래 수도' : '개 원래 수도') + ' — 정복이나 충성심으로.' :
      end;
    return { metric, action, standing: ownedCapitals.length + (ownedCapitals.length === 1 ? '개 원래 수도 보유' : '개 원래 수도 보유'),
      measure: measure('지배 중인 원래 수도', ownedCapitals.length, needed),
      steps: [requirement(needed < total ? '지배: ' + needed + ' (전체 ' + total + '개 원래 수도' : '모든 원래 수도 지배', total > 0 && !remaining, metric),
        requirement('턴 종료까지 유지', complete, complete ? '확보' : '남은 수도')] };
  }
  if (path === 'tech') {
    const count = MODULES.filter(id => civ.spaceshipModules.includes(id)).length;
    const flight = civ.arrivalTurn !== undefined;
    const hasCapital = ownsOriginalCapital(state, civ);
    const missing = MODULES.filter(id => !civ.spaceshipModules.includes(id)).map(id => BUILDINGS_BY_ID[id]!.name);
    // Modules unlock with different technologies; only name the ones this civ can build now.
    const buildable = MODULES.filter(id => !civ.spaceshipModules.includes(id) && knows(BUILDINGS_BY_ID[id]!.unlockTech!))
      .map(id => BUILDINGS_BY_ID[id]!.name);
    const modules = count + ' / ' + MODULES.length + '개 모듈';
    const eta = flight ? '도착 턴: ' + civ.arrivalTurn : '발사 대기';
    const discoveries = civ.unlockedTechs.length;
    const assembly = count > 0 || knows('space_flight');
    const action = flight ? '원래 수도를 이 턴까지 유지: ' + civ.arrivalTurn + '. 적이 점령하는 동안 우주선은 착륙할 수 없습니다.' :
      !holds('apollo_program') && count < MODULES.length ? (knows('rocketry') ? '한 도시에 아폴로 계획을 지으세요.' : '로켓 공학을 연구해 아폴로 계획을 여세요.') :
      buildable.length ? '건설: ' + buildable.join(', ') + ' — 보유 도시: ' :
      missing.length ? '연구: ' + (knows('computers') ? '우주 비행' : knows('rocketry') ? '컴퓨터와 우주 비행' : 'Rocketry') + ' — 나머지 모듈 해금.' :
      !knows('space_flight') ? '우주 비행을 연구해 발사하세요.' :
      !hasCapital ? '우주선 발사를 위해 원래 수도를 되찾으세요.' :
      '우주선을 발사해 여정을 시작하세요.';
    return { metric: flight ? eta : modules, action, standing: flight ? eta : assembly ? modules :
      discoveries + (discoveries === 1 ? '개 기술 연구 완료' : '개 기술 연구 완료'),
      measure: assembly || flight ? measure('선체 모듈', count, MODULES.length) :
        measure('연구 완료 기술', discoveries, TECH_LIST.length),
      steps: [requirement('아폴로 계획 건설', holds('apollo_program') || count === MODULES.length, holds('apollo_program') ? '건설됨' : count === MODULES.length ? '우주선 조립 완료' : '로켓 공학 필요'),
        requirement('우주 비행 연구 (생명 유지, 발사)', knows('space_flight'), knows('space_flight') ? '연구 완료' : '연구 필요'),
        requirement('우주선 조립', count === MODULES.length, modules),
        requirement('발사와 비행을 위한 원래 수도 확보', hasCapital, hasCapital ? '보유' : '수도 필요'),
        requirement('목적지 도달', flight && state.turn >= civ.arrivalTurn!, flight ? eta : '발사 대기')] };
  }
  if (path === 'economic') {
    const capitals = owned.filter(c => c.isCapital);
    const capital = capitals.find(c => c.wonders?.includes('world_bank')) ??
      capitals.find(c => c.productionQueue[0]?.id === 'world_bank') ?? capitals[0];
    const chartered = hasWorldBank(state, civ.id);
    const building = capital?.productionQueue[0]?.id === 'world_bank';
    const standing = Math.floor(civ.economicStanding ?? 0);
    const target = standingTarget(state);
    const rate = economicStandingRate(state, civ.id);
    const bd = standingBreakdown(state, civ.id);
    const standingReady = standing >= target;
    const standingText = standing.toLocaleString('en-US') + ' / ' + target.toLocaleString('en-US') + ' (+' + rate + '/turn)';
    const needed = branchesRequired(state, civ.id);
    const opened = openBranchCount(state, civ.id);
    const rivals = livingRivals(state, civ.id);
    const knownCapital = capital && knowsCity(viewer, capital, state.map.width);
    const bankStatus = chartered ? (knownCapital ? '설립 인가 도시: ' + capital.name : '설립 인가') : building ? '건설 중' : '미설립';
    const branchLabel = opened + ' / ' + needed + '개 지점';
    const action = !capital ? (state.cities['city_' + civ.templateId + '_1'] ? '세계 은행을 둘 원래 수도를 되찾으세요.' :
      '경제 건설을 시작하려면 수도를 세우세요.') :
      !chartered && !standingReady ? '경제 위상 성장 (+' + rate + '/턴): 해외 교역로, 다양한 자원, 철도 연결 공장, 시장, 은행.' :
      !chartered && !knows('economics') ? '경제학을 연구해 세계 은행을 여세요.' :
      !chartered && building ? '에 세계 은행 완공: ' + capital.name + ' — 은행 설립 인가.' :
      !chartered ? '에 세계 은행 건설: ' + capital.name + ' — 은행 설립 인가.' :
      opened >= needed ? end :
      '개설: ' + (needed - opened) + '개 세계 은행 ' + (needed - opened === 1 ? 'branch' : 'branches') + ' (라이벌 수도, 외교 경유).';

    const breakdownParts = [
      bd.foreignRoutes + bd.partnerBonus ? `Routes +${bd.foreignRoutes + bd.partnerBonus + bd.domesticRoutes}` : bd.domesticRoutes ? `Routes +${bd.domesticRoutes}` : '',
      bd.luxuries + bd.strategics ? `Resources +${bd.luxuries + bd.strategics}` : '',
      bd.industrialCities ? `Industry +${bd.industrialCities}` : '',
      bd.banks + bd.markets ? `Commerce +${bd.banks + bd.markets}` : '',
    ].filter(Boolean);

    const branchSteps = chartered
      ? rivals.map((rival) => {
          const pair = relation(state, civ.id, rival.id);
          const name = pair.met ? CIVS_BY_ID[rival.templateId]!.name : '미접촉 문명';
          const b = branchState(state, civ.id, rival.id);
          if (b?.status === 'open') return requirement('지점 · ' + name, true, '개설');
          if (b?.status === 'opening') {
            const delayed = b.delayTotal ? ` (delayed +${b.delayTotal}t)` : '';
            return requirement('지점 · ' + name, false, '개설 중 · 턴 ' + b.readyTurn + delayed);
          }
          if (!pair.met) return requirement('지점 · ' + name, false, '미접촉');
          if (pair.status === 'war') return requirement('지점 · ' + name, false, '차단됨 (전쟁)');
          if ((pair.branchExpelledUntil?.[civ.id] ?? 0) > state.turn) {
            return requirement('지점 · ' + name, false, '대기 기간, 턴까지: ' + pair.branchExpelledUntil![civ.id]);
          }
          const price = branchPrice(state, civ.id, rival.id).toLocaleString('en-US') + 'g';
          const embargoed = isEmbargoed(state, civ.id, rival.id) ? ' (금수 할증)' : '';
          return requirement('지점 · ' + name, false, '가능 · ' + price + embargoed);
        })
      : [];

    return {
      metric: chartered ? branchLabel : standingText,
      action,
      standing: chartered ? branchLabel + ' · ' + bankStatus : standingText + (breakdownParts.length ? ' · ' + breakdownParts.join(', ') : ''),
      measure: chartered ? measure('세계 은행 지점', opened, needed) : measure('경제 위상', standing, target),
      steps: [
        requirement('달성: ' + target.toLocaleString('en-US') + ' 경제 위상', standingReady || chartered, standingText),
        requirement('수도에 세계 은행 설립 인가', chartered, bankStatus),
        ...(chartered
          ? [requirement('개설: ' + needed + '개 세계 은행 지점 (라이벌 수도)', opened >= needed, branchLabel), ...branchSteps]
          : []),
      ],
    };
  }
  const milestones = civ.culturalMilestones + ' / ' + CULTURAL_TARGET + '개 이정표';
  const achieved = civ.culturalMilestones >= CULTURAL_TARGET, un = holds('united_nations');
  return { metric: milestones, standing: milestones + (un ? ' · 국제 연합 보유' : ''),
    measure: measure('문화 이정표', civ.culturalMilestones, CULTURAL_TARGET), action: !achieved ?
    '불가사의와 문화 업적을 완수하고, 위인을 얻거나, 충성심으로 도시를 얻어 문화 이정표를 쌓으세요.' :
    un ? end : knows('democracy') ? '국제 연합을 짓거나 그것을 보유한 도시를 점령하세요.' :
    '민주주의를 연구해 국제 연합을 짓거나, 그것을 보유한 도시를 점령하세요.',
    steps: [requirement('문화 이정표 획득', achieved, milestones),
      ...achievementProgress(state, civ).map(({achievement, reached, earned}) => requirement(
        '업적 · ' + achievement.name + ': ' + achievementText(achievement), earned,
        earned ? '달성' : reached + ' / ' + achievement.count)),
      requirement('국제 연합 보유', un, un ? '보유' : '미보유')] };
}
