import { buildThreatMap } from '../ai/tacticalMap.js';
import { availableInsight } from './researchInsights.js';
import { isPlayerSeat } from './treasury.js';
import { isEliminated } from './victory.js';
import {
  BUILDINGS_BY_ID,
  CIVS_BY_ID,
  RESOURCE_LIST,
  TECHS_BY_ID,
  UNITS_BY_ID,
} from '@meridian/content';
import type { PlayerCommand } from '../commands/types.js';
import { getTileMoveCost } from './pathfinding.js';
import { chebyshevDistance, getNeighbors8, getTileIndex } from '../grid/iso.js';
import type { City, GameState } from '../state/types.js';
import { assessDeal, assessPeace, atWar, availableResource, canOfferAlliance, courtActionBlock, DELEGATION_COST, peaceBlock, relation } from './diplomacy.js';
import {
  affordableDefender,
  cityWorkforce,
  growthPlots,
  tileYields,
  getProductionItemCost,
  getAvailableBuilds,
  isProductionAvailable,
  productionGoldPrice,
  computeCityYields,
  computeEmpireIncome,
  getAvailableTechs,
  researchCost,
} from './economy.js';
import { getTileVisibility } from './visibility.js';
import { loyaltyOutlook } from './borders.js';
import { defenseMatters } from './combat.js';

export type AdvisorOffice = 'military' | 'science' | 'trade' | 'foreign' | 'attitude';
export type AdvisorDestination = { cityId: string; section?: 'loyalty' } | { unitId: string } | 'research' | 'diplomacy';
export interface Advice {
  heading: string;
  message: string;
  reply?: { office: AdvisorOffice; message: string };
  order?: { label: string; command: PlayerCommand };
  action?: { label: string; destination: AdvisorDestination };
}

function rankedResearch(state: GameState, civ: GameState['civs'][number]) {
  return getAvailableTechs(state, civ.id).sort(
    (a, b) => researchCost(civ, a, state) - researchCost(civ, b, state),
  );
}

export function researchRecommendations(state: GameState, civId: string) {
  const civ = state.civs.find(c => c.id === civId);
  const available = civ ? rankedResearch(state, civ) : [];
  const picks: { office: AdvisorOffice; techId: string; reason: string }[] = [];
  if (available[0]) picks.push({ office: 'science', techId: available[0].id,
    reason: '지금 우리 학자들이 가장 빨리 이룰 수 있는 발견 중 하나입니다.' });
  for (const office of ['military', 'trade', 'foreign', 'attitude'] as const) {
    const tech = available.find(t => t.advice?.[office]);
    if (tech) picks.push({ office, techId: tech.id, reason: tech.advice![office]! });
  }
  return picks;
}

export function improvementRecommendations(state: GameState, city: City, workforce = cityWorkforce(state, city),
  choices = growthPlots(state, city, workforce.plots), netFood = computeCityYields(state, city, workforce).netFood) {
  const picks = [];
  const civ = state.civs.find(c => c.id === city.ownerCivId)!;
  const candidates = workforce.plots.flatMap(({tile}, i) => {
    const choice = choices.find(p => p.tile === tile);
    if (!choice) return [];
    const {improvement} = choice;
    return [{tile, improvement, extraCopies: tile.connectedResource ? choice.extraCopies : 0,
      worked: i < workforce.workers, after: tileYields({...tile, improvement: improvement.id}, civ, city)[improvement.yield]}];
  });
  for (const [yieldType, office, output] of [
    ['food', 'attitude', 'food'], ['prod', 'military', 'production'], ['trade', 'trade', 'trade'],
  ] as const) {
    const best = candidates.filter(p => p.improvement.yield === yieldType)
      .sort((a,b) => b.extraCopies - a.extraCopies || Number(b.worked) - Number(a.worked) || b.after - a.after)[0];
    if (!best) continue;
    const project = city.productionQueue[0];
    const projectName = project && (project.kind === 'unit' ? UNITS_BY_ID[project.id] : BUILDINGS_BY_ID[project.id])?.name;
    const purpose = yieldType === 'food' ? (netFood < 0 ? city.name + '은(는) 식량이 부족합니다.' : '식량이 넉넉하면 도시가 성장합니다.') :
      yieldType === 'prod' ? (projectName ? projectName + '에 생산력을 더 쏟을 수 있습니다.' : '앞으로의 프로젝트를 위해 생산력을 높입니다.') :
      '교역이 늘면 금고와 연구에 도움이 됩니다.';
    const reason = purpose + ' ' + (best.worked ? '시민이 이미 이 토지에서 일하고 있습니다.' : '여기에 시민을 배치하면') +
      (best.worked ? ' 턴마다 ' : ' 턴마다 ') + best.after + ' ' + ({food:'식량',production:'생산',trade:'교역'} as Record<string,string>)[output] + (best.worked ? '을(를) 얻습니다.' : '을(를) 얻을 수 있습니다.');
    picks.push({office, tile: best.tile, reason});
  }
  const priority = netFood <= 0 || city.focus === 'food' ? 'attitude' : city.focus === 'trade' ? 'trade' :
    city.focus === 'production' || city.productionQueue.length ? 'military' : undefined;
  picks.sort((a,b) => Number(b.office === priority) - Number(a.office === priority));
  return picks;
}

export function productionRecommendations(state: GameState, city: City, builds = getAvailableBuilds(state, city)) {
  const picks: { office: AdvisorOffice; itemId: string; reason: string }[] = [];
  const queued = new Set(city.productionQueue.map(item => item.id));
  const buildings = builds.buildings.filter(b => !queued.has(b.id)).sort((a, b) => a.cost - b.cost);
  const units = builds.units.filter(u => !queued.has(u.id));
  const pick = (office: AdvisorOffice, item: { id: string } | undefined, reason: string) => {
    if (item) picks.push({ office, itemId: item.id, reason });
  };
  const defender = units.filter(u => u.attack > 0 && u.domain === 'land')
    .sort((a, b) => b.defense - a.defense || a.cost - b.cost)[0];
  const civId = city.ownerCivId;
  const walls = buildings.find(b => b.effects.cityDefenseBonus && defenseMatters(state, civId, b, city));
  const guard = Object.values(state.units).some(u => u.ownerCivId === city.ownerCivId && !u.transportId &&
    u.pos.x === city.pos.x && u.pos.y === city.pos.y && UNITS_BY_ID[u.typeId]!.attack > 0);
  if (guard && walls) pick('military', walls, '성벽은 이곳에 주둔한 수비대를 더 강하게 해 줍니다.');
  else pick('military', defender, '도시와 그 접근로를 지킬 수비병을 훈련하세요.');

  const space = buildings.find(b => b.kind === 'module' || b.id === 'apollo_program');
  if (space) pick('science', space, '이 프로젝트는 우리 우주 계획을 앞당깁니다.');
  else {
    const civ = state.civs.find(c => c.id === city.ownerCivId)!;
    const project = buildings.find(b => b.effects.science || b.effects.scienceMultiplier) ??
      buildings.find(b => availableInsight(state, civ, b.id));
    if (project) {
      const insight = availableInsight(state, civ, project.id);
      pick('science', project, insight
        ? project.name + ' 완공으로 ' + insight.tech.name + ' 연구에서 과학 ' + insight.amount + '을(를) 아낄 수 있습니다.'
        : '이곳의 연구자들이 다음 발견을 앞당길 것입니다.');
    }
  }

  const workedTerrain = new Set(state.map.tiles.filter(t => t.ownerCityId === city.id).map(t => t.terrain));
  const localTileBonus = (b: typeof buildings[number]) => b.effects.tileBonus?.terrains.some(t => workedTerrain.has(t));
  const commerce = buildings.find(b => b.id === 'world_bank') ??
    buildings.find(b => b.effects.tradeMultiplier || (b.effects.tileBonus?.trade && localTileBonus(b)));
  const investment = commerce ?? buildings.find(b => b.effects.productionMultiplier) ??
    buildings.find(b => b.effects.happiness || b.effects.foodRetention);
  if (investment) pick('trade', investment, investment === commerce ? investment.description :
    investment.effects.productionMultiplier ? '이곳에서 앞으로 진행할 프로젝트의 산출량을 늘립니다.' :
      '교역을 내는 토지에서 일할 시민을 이 도시가 더 많이 부양하도록 돕습니다.');

  const embassy = buildings.find(b => b.id === 'united_nations');
  if (embassy) pick('foreign', embassy, embassy.description);
  else {
    const ship = units.filter(u => u.domain === 'naval').sort((a, b) => b.move - a.move || a.cost - b.cost)[0];
    if (ship) pick('foreign', ship, '해안을 탐험해 다른 문명에 닿으세요.');
    else if (state.civs.some(c => c.id !== city.ownerCivId && c.templateId !== 'barbarians' && !relation(state, city.ownerCivId, c.id).met)) {
      const scout = units.filter(u => u.domain === 'land' && !u.canFoundCity)
        .sort((a, b) => b.move - a.move || a.cost - b.cost)[0];
      pick('foreign', scout, '국경 너머로 정찰병을 보내 첫 접촉을 시도하세요.');
    }
  }

  const loyalty = buildings.find(b => b.effects.loyaltyPerTurn);
  const growth = buildings.find(b => b.effects.foodRetention || (b.effects.tileBonus?.food && localTileBonus(b)));
  const happy = buildings.find(b => b.effects.happiness);
  const civic = (loyalty && loyaltyOutlook(state, city).loss > 0 ? loyalty : undefined) ??
    (city.population >= computeCityYields(state, city).happyCap ? happy : undefined) ??
    growth ?? happy ?? buildings.find(b => b.effects.culturePerTurn);
  if (civic) pick('attitude', civic, civic.description);
  return picks;
}

/** A briefing uses the player's own records, established contacts, and visible units. */
export function councilBriefing(state: GameState): Record<AdvisorOffice, Advice> {
  const human = state.civs.find((c) => c.isHuman)!;
  const cities = Object.values(state.cities).filter((c) => c.ownerCivId === human.id);
  const units = Object.values(state.units);
  const home = cities.find((c) => c.isCapital) ?? cities[0];
  const threatenedLoyalty = cities.filter(c => !c.isCapital)
    .map(city => ({city, loss: loyaltyOutlook(state, city).loss}))
    .filter(report => report.loss > 0)
    .sort((a,b) => a.city.loyalty - b.city.loyalty)[0];
  const unsteady = threatenedLoyalty?.city;
  const idle = cities.find((c) => !c.productionQueue.length);
  const city = idle ?? home;
  const yields = cities.map((c) => computeCityYields(state, c));
  const income = computeEmpireIncome(state, human, yields);
  const trade: Advice = city
    ? {
        heading: idle
          ? '놀고 있는 작업장'
          : income.gold < 0
            ? '새어 나가는 금고'
            : '수지 균형',
        message: idle
          ? `장부는 맞출 수 있어도 빈 작업대는 팔 수 없습니다. ${city.name}에 다음 일감을 주십시오.`
          : income.gold < 0
            ? `금고에 금화 ${human.gold}이(가) 있고, 턴마다 ${-income.gold}씩 손실이 납니다.` +
              (human.gold + income.gold < 0 ? ' 다음 턴에 금고가 바닥나 유지비를 대려고 가장 비싼 건물이 팔릴 것입니다.' : '') +
              ' 다른 일감을 맡기기 전에 교역 수입부터 점검합시다.'
            : `두 번 세어 봤습니다. 비축 금화 ${human.gold}, 턴당 수입 ${income.gold}입니다. 일부를 ${city.name}에 투자할까요?`,
        action: { label: city.name + ' 확인', destination: { cityId: city.id } },
      }
    : {
        heading: '시장부터 시작하십시오',
        message:
          '제 계산대를 둘 곳을 찾아 주십시오. 첫 정착지가 생기면 거래할 것도 생깁니다.',
      };

  const crowded = cities.find((c, i) => c.population > yields[i]!.happyCap);
  const hungry = cities.find((_, i) => yields[i]!.netFood < 0);
  const town = unsteady ?? hungry ?? crowded ?? home;
  const attitude: Advice = town
    ? {
        heading: unsteady
          ? '술렁이는 도시'
          : hungry
            ? '빈 접시'
            : crowded
              ? '붐비는 광장'
              : '광장의 소식',
        message: unsteady
          ? `${town.name}에서 올라온 최근 청원에는 충성 서명이 줄었습니다. 충성도는 ${town.loyalty}이며 턴마다 ${threatenedLoyalty.loss}씩 떨어지고 있습니다.`
          : hungry
            ? `${town.name}의 곡물 창고는 들어오는 것보다 내주는 것이 많습니다. 식량 생산을 우선해 주십시오.`
            : crowded
              ? `${town.name}의 청원은 모두 과밀을 호소합니다. 새 사치 자원이나 행복 건물이 민심을 달래 줄 것입니다.`
              : `${town.name}의 구역들은 충성도가 100 중 ${town.loyalty}라고 보고합니다. 식량 부족이나 과밀을 호소하는 도시는 없습니다.`,
        action: unsteady ? { label: '국경 영향권 확인', destination: { cityId: town.id, section: 'loyalty' } } :
          { label: town.name + ' 방문', destination: { cityId: town.id } },
      }
    : {
        heading: '첫 청원을 기다리며',
        message: '첫 도시가 세워지면 주민들이 이 평의회에 청원할 것입니다.',
      };
  if (crowded && !unsteady && !hungry)
    attitude.reply = {
      office: 'trade',
      message: '상인들이 들여올 만한 사치 자원을 찾아보겠습니다.',
    };

  const tech = human.activeTechId ? TECHS_BY_ID[human.activeTechId] : undefined;
  const available = rankedResearch(state, human);
  const cost = tech ? researchCost(human, tech, state) : 0;
  const turns =
    income.science > 0 ? Math.ceil(Math.max(0, cost - human.techProgress) / income.science) : 0;
  const science: Advice = {
    heading: tech
      ? tech.name
      : available.length
        ? '다음 연구를 정하십시오'
        : '기록 보관소가 가득 찼습니다',
    message: tech
      ? `학자들이 필요한 연구 ${cost} 중 ${human.techProgress}을(를) 기록했습니다. ${income.science > 0 ? `이 속도라면 ${turns}턴 뒤에 발견이 있을 것입니다.` : '더 나아가려면 과학 수입원이 필요합니다.'}`
      : available.length
        ? `연구가 멈춰 있습니다. ${available[0]!.name}을(를) 연구할 수 있습니다.`
        : '연구할 수 있는 갈래를 모두 마쳤습니다. 기술 트리에 우리의 발견이 기록되어 있습니다.',
    action: {
      label: tech || !available.length ? '연구 확인' : '연구 선택',
      destination: 'research',
    },
  };

  const visibleHostiles = units.filter(
    (u) =>
      !u.transportId && UNITS_BY_ID[u.typeId]!.attack > 0 &&
      atWar(state, human.id, u.ownerCivId) &&
      getTileVisibility(human, u.pos.x, u.pos.y, state.map.width) === 'VISIBLE',
  );
  const danger = buildThreatMap(state, human.id);
  const soldiers = units.filter(u => u.ownerCivId === human.id && !u.transportId &&
    UNITS_BY_ID[u.typeId]!.domain === 'land' && UNITS_BY_ID[u.typeId]!.attack > 0);
  const exposed = cities.find(city => danger[getTileIndex(city.pos.x, city.pos.y, state.map.width)]! > 0 &&
    !soldiers.some(u => u.pos.x === city.pos.x && u.pos.y === city.pos.y));
  const threatened = exposed ?? cities.find((c) =>
    visibleHostiles.some((u) => chebyshevDistance(c.pos, u.pos, state.map.width) <= 2),
  );
  const ready = units.find(
    (u) => u.ownerCivId === human.id && !u.transportId && !u.resting && !u.fortified && u.movesLeft > 0,
  );
  // Rivals who think we are about to win lower their bar for war: the capital needs two defenders.
  const watchers = (human.alarmedRivals ?? []).map(id => state.civs.find(c => c.id === id)).filter(c => c && !isEliminated(state, c));
  const capitalGuards = home ? soldiers.filter(u => u.pos.x === home.pos.x && u.pos.y === home.pos.y).length : 0;
  const military: Advice = threatened
    ? {
        heading: '접근로를 경계하십시오',
        message: `정찰병이 ${threatened.name}에 위협이 있다고 보고합니다. 턴이 끝나기 전에 수비대를 점검하십시오.`,
        action: { label: threatened.name + ' 확인', destination: { cityId: threatened.id } },
      }
    : home && watchers.length && capitalGuards < 2
      ? {
          heading: '라이벌이 지켜보고 있습니다',
          message: `${watchers.map(c => CIVS_BY_ID[c!.templateId]!.name).join(', ')}이(가) 우리를 승리에 가까운 상대로 보고 더 쉽게 전쟁을 일으킬 것입니다. ` +
            `${home.name}에 수비병을 최소 두 명 두십시오. 지금은 ${capitalGuards}명입니다.`,
          action: { label: home.name + ' 확인', destination: { cityId: home.id } },
        }
    : ready
      ? {
          heading: '명령 대기 중',
          message: `${UNITS_BY_ID[ready.typeId]!.name}이(가) (${ready.pos.x}, ${ready.pos.y})에서 명령을 기다립니다. 남은 이동 범위를 지도에 표시해 두었습니다.`,
          action: {
            label: UNITS_BY_ID[ready.typeId]!.name + ' 선택',
            destination: { unitId: ready.id },
          },
        }
      : {
          heading: '대기 중인 명령 없음',
          message: '이번 턴에 명령을 기다리는 이동 가능 유닛이나 미방어 유닛이 없습니다.',
        };

  const contacts = state.civs.filter(
    (c) =>
      c.id !== human.id && c.templateId !== 'barbarians' && !isEliminated(state, c) && relation(state, human.id, c.id).met,
  );
  const rival = contacts.find((c) => atWar(state, human.id, c.id)) ?? contacts[0];
  let foreign: Advice = {
    heading: '첫 접촉',
    message:
      '사절은 아직 다른 문명을 만나지 못했습니다. 국경 너머로 정찰대를 보내면 첫 대사관을 열 수 있습니다.',
  };
  if (rival) {
    const name = CIVS_BY_ID[rival.templateId]!.name;
    const terms = relation(state, human.id, rival.id);
    const deal = terms.deals
      .filter((d) => d.expires > state.turn)
      .sort((a, b) => a.expires - b.expires)[0];
    foreign = {
      heading:
        terms.status === 'war' ? '전쟁 상태' : deal ? '교역 공문' : '대외 관계',
      message:
        terms.status === 'war'
          ? `${name}의 궁정과 아직 전쟁 중입니다. 허락해 주시면 평화 조건을 제시하겠습니다.`
          : deal
            ? `${name}와(과)의 ${terms.status === 'alliance' ? '동맹 및 교역 협정' : '교역 협정'}은 ${deal.expires - 1}턴까지 ${deal.resource}을(를) 다룹니다. 만료되기 전에 다음 조건을 정해 두겠습니다.`
            : terms.status === 'alliance'
              ? `${name}와(과)의 동맹은 유지되고 있습니다. 그쪽 대사관에서 교역 논의를 시작하면 좋겠습니다.`
              : `${name}와(과)는 평화 상태입니다. 그쪽 사절에게 교역을 타진해 볼 것을 권합니다.`,
      action: { label: '외교 열기', destination: 'diplomacy' },
    };
  }
  if (threatened)
    military.reply = {
      office: 'trade',
      message: '접근로를 지키십시오. 성벽 뒤의 모든 작업장이 거기에 달려 있습니다.',
    };
  if (rival && atWar(state, human.id, rival.id))
    foreign.reply = {
      office: 'military',
      message: '전령이 달리는 동안 제가 경계를 서겠습니다.',
    };
  const reports = { military, science, trade, foreign, attitude };
  if (state.winner || state.civs[state.activeCivIndex]?.id !== human.id) return reports;

  function propose(report: Advice, reason: string, label: string, command: PlayerCommand) {
    report.message += ' ' + reason;
    report.order = { label, command };
  }
  if (tech && tech.unlocks.length) {
    const first = tech.unlocks[0]!;
    const benefit = BUILDINGS_BY_ID[first] ?? UNITS_BY_ID[first];
    if (benefit)
      science.message += ` ${benefit.name}을(를) 해금하려면 학자들이 ${tech.name}을(를) 계속 연구해야 합니다.`;
  }
  if (!tech && available.length) {
    const next = available[0]!;
    const unlock = next.unlocks
      .map((id) => BUILDINGS_BY_ID[id]?.name ?? UNITS_BY_ID[id]?.name)
      .filter(Boolean);
    science.message =
      `${next.name}은(는) 연구 ${researchCost(human, next, state)}으로 가장 빨리 끝낼 수 있는 연구입니다.` +
      (unlock.length ? ` ${unlock.join(', ')}(으)로 가는 길이 열립니다.` : '');
    science.order = {
      label: next.name + ' 연구',
      command: { type: 'SELECT_TECH', civId: human.id, techId: next.id },
    };
  }

  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    chebyshevDistance(a, b, state.map.width);
  const post =
    threatened ??
    unsteady ??
    cities.find((c) => !soldiers.some((u) => distance(c.pos, u.pos) === 0));
  if (post) {
    const guard = soldiers.find(
      (u) => distance(u.pos, post.pos) === 0 && !u.resting && !u.fortified && u.movesLeft > 0,
    );
    const reinforcement = soldiers.find(
      (u) =>
        !u.resting && !u.fortified &&
        u.movesLeft > 0 &&
        distance(u.pos, post.pos) === 1 &&
        !cities.some((c) => distance(c.pos, u.pos) === 0),
    );
    const report = post === unsteady ? attitude : military;
    if (post === threatened && guard) {
      propose(
        military,
        `${post.name}에 있는 ${UNITS_BY_ID[guard.typeId]!.name}을(를) 방어 태세로 전환하십시오. 남은 이동력을 소모합니다.`,
        '수비대 방어 태세',
        { type: 'FORTIFY_UNIT', unitId: guard.id },
      );
    } else if (
      reinforcement &&
      getTileVisibility(human, post.pos.x, post.pos.y, state.map.width) === 'VISIBLE' &&
      !units.some((u) => u.ownerCivId !== human.id && distance(u.pos, post.pos) === 0) &&
      getTileMoveCost(
        state.map.tiles[getTileIndex(post.pos.x, post.pos.y, state.map.width)]!,
        UNITS_BY_ID[reinforcement.typeId]!,
        human.unlockedTechs,
      ) !== null
    ) {
      const unit = UNITS_BY_ID[reinforcement.typeId]!.name;
      propose(
        report,
        `(${reinforcement.pos.x}, ${reinforcement.pos.y})의 ${unit}을(를) 이번 턴에 ${post.name}으로 들여 수비대를 강화하십시오.`,
        post.name + ' 주둔',
        { type: 'MOVE_UNIT', unitId: reinforcement.id, path: [{ ...post.pos }] },
      );
    } else if (threatened) {
      const {units} = getAvailableBuilds(state, post);
      const purchase = post === exposed ? affordableDefender(human, units) : undefined;
      if (purchase) {
        const gold = productionGoldPrice(human, { kind: 'unit', id: purchase.id }, 0);
        const consequence = post.productionQueue.length ? '작업장은 현재 명령을 그대로 진행합니다.' : '이 유닛이 이번 턴에 도시를 지킬 수 있습니다.';
        propose(military,
          `${post.name}에서 ${purchase.name}을(를) 금화 ${gold}에 즉시 모집하십시오. ${consequence}`,
          `${purchase.name} 모집 · 금화 ${gold}`,
          { type: 'BUY_UNIT', cityId: post.id, unitTypeId: purchase.id });
      } else if (!post.productionQueue.length) {
        const defender = units.filter(unit => unit.domain === 'land' && unit.attack > 0)
          .sort((a,b) => b.defense - a.defense || a.cost - b.cost)[0];
        if (defender) propose(
          military,
          `작업장이 놀고 있습니다. ${post.name} 방어를 위해 ${defender.name}을(를) 생산하십시오.`,
          defender.name + ' 훈련',
          { type: 'SET_PRODUCTION', cityId: post.id, kind: 'unit', id: defender.id },
        );
      }
    }
  }

  // In quiet turns a ready garrison can prepare in place.
  if (!threatened && !military.order && ready && UNITS_BY_ID[ready.typeId]!.attack > 0) {
    const garrison = cities.find((c) => distance(ready.pos, c.pos) === 0);
    if (garrison)
      propose(
        military,
        `${garrison.name}의 ${UNITS_BY_ID[ready.typeId]!.name}을(를) 그대로 두고 방어 태세로 전환하십시오. 남은 이동력을 소모합니다.`,
        garrison.name + ' 방어 태세',
        { type: 'FORTIFY_UNIT', unitId: ready.id },
      );
  }
  if (!rival && !threatened) {
    const { width, height, tiles } = state.map;
    const scout = soldiers.find(
      (u) => !u.resting && !u.fortified && u.movesLeft > 0 && !cities.some((c) => distance(c.pos, u.pos) === 0),
    );
    if (scout) {
      let best = 0;
      for (const step of getNeighbors8(scout.pos, width, height)) {
        const stepTile = tiles[getTileIndex(step.x, step.y, width)]!;
        if (
          stepTile.hasBarbarianCamp ||
          getTileVisibility(human, step.x, step.y, width) !== 'VISIBLE' ||
          visibleHostiles.some((u) => distance(step, u.pos) <= 1) ||
          units.some((u) => u.ownerCivId !== human.id && distance(step, u.pos) === 0) ||
          Object.values(state.cities).some(
            (c) => c.ownerCivId !== human.id && distance(step, c.pos) === 0,
          ) ||
          getTileMoveCost(
            stepTile,
            UNITS_BY_ID[scout.typeId]!,
            human.unlockedTechs,
          ) === null
        )
          continue;
        let unmapped = 0;
        for (let y = Math.max(0, step.y - 2); y <= Math.min(height - 1, step.y + 2); y++)
          for (let x = step.x - 2; x <= step.x + 2; x++)
            if (getTileVisibility(human, x, y, width) === 'UNEXPLORED') unmapped++;
        if (unmapped <= best) continue;
        best = unmapped;
        foreign.message = `사절은 아직 접촉하지 못했습니다. ${UNITS_BY_ID[scout.typeId]!.name}을(를) (${step.x}, ${step.y})로 보내십시오. 그곳에서 새 땅을 그릴 수 있습니다.`;
        foreign.order = {
          label: `정찰 (${step.x}, ${step.y})`,
          command: { type: 'MOVE_UNIT', unitId: scout.id, path: [step] },
        };
      }
    }
  }

  if (town && !attitude.order) {
    const before = computeCityYields(state, town);
    const food = computeCityYields(state, { ...town, focus: 'food' });
    if (
      food.netFood > before.netFood &&
      (before.netFood < 0 ||
        (food.prod >= before.prod && food.gold >= before.gold && town.population < before.happyCap))
    ) {
      propose(
        attitude,
        `식량 중점으로 바꾸면 도시의 턴당 식량 수지가 ${before.netFood}에서 ${food.netFood}(으)로 바뀝니다.`,
        town.name + ' 식량 우선',
        { type: 'SET_CITY_FOCUS', cityId: town.id, focus: 'food' },
      );
    } else if ((town === crowded || town === unsteady) && !town.productionQueue.length) {
      const effect = town === unsteady ? 'loyaltyPerTurn' : 'happiness';
      const build = getAvailableBuilds(state, town).buildings.find(
        (b) => b.kind === 'building' && b.effects[effect],
      );
      if (build)
        propose(
          attitude,
          `${town.name}에 ${build.name}을(를) 건설하십시오. ${build.description}`,
          build.name + ' 건설',
          { type: 'SET_PRODUCTION', cityId: town.id, kind: 'building', id: build.id },
        );
    }
  }

  if (city) {
    const before = computeCityYields(state, city);
    const commerce = computeCityYields(state, { ...city, focus: 'trade' });
    const active = city.productionQueue[0];
    if (
      commerce.gold > before.gold &&
      commerce.netFood >= Math.max(0, before.netFood) &&
      commerce.prod >= before.prod
    ) {
      propose(
        trade,
        `${city.name}을(를) 교역 중점으로 바꾸면 현재 식량·생산 수준을 유지한 채 턴마다 금화를 ${commerce.gold - before.gold} 더 얻습니다.`,
        city.name + ' 교역 우선',
        { type: 'SET_CITY_FOCUS', cityId: city.id, focus: 'trade' },
      );
    } else if (!active) {
      const recommendation = productionRecommendations(state, city).find(p => p.office === 'trade');
      const build = recommendation && BUILDINGS_BY_ID[recommendation.itemId];
      if (build && recommendation)
        propose(
          trade,
          `${build.name}을(를) 권합니다. ${recommendation.reason} 유지비는 턴당 금화 ${build.maintenance}입니다.`,
          city.name + '에 ' + build.name + ' 건설',
          { type: 'SET_PRODUCTION', cityId: city.id, kind: build.kind === 'module' ? 'wonder' : build.kind, id: build.id },
        );
    } else if (
      active.kind !== 'wonder' &&
      !(active.kind === 'project' && BUILDINGS_BY_ID[active.id]?.program) &&
      income.gold >= 0
    ) {
      const cost = getProductionItemCost(active.kind, active.id, human);
      const price = productionGoldPrice(human, active, city.productionProgress);
      if (price > human.gold)
        trade.message += ` ${city.name}이(가) 현재 일감을 생산력으로 끝내게 두십시오. 서두르면 금화 ${price}가 드는데, 금고보다 ${price - human.gold} 모자랍니다.`;
      const valid = isProductionAvailable(getAvailableBuilds(state, city), active);
      if (
        valid &&
        price > 0 &&
        price <= human.gold &&
        cost - city.productionProgress > before.prod
      ) {
        const item = (
          active.kind === 'unit' ? UNITS_BY_ID[active.id] : BUILDINGS_BY_ID[active.id]
        )!;
        propose(
          trade,
          `${city.name}의 ${item.name}을(를) 금화 ${price}로 지금 완성하십시오. 금고에는 ${human.gold - price}이(가) 남습니다.`,
          `${item.name} 서두르기 · 금화 ${price}`,
          { type: 'RUSH_BUY', cityId: city.id },
        );
      }
    }
  }

  if (rival) {
    const pair = relation(state, human.id, rival.id);
    const parties = { civId: human.id, targetCivId: rival.id };
    const name = CIVS_BY_ID[rival.templateId]!.name;
    const rivalIsHuman = isPlayerSeat(state, rival);
    const terms = pair.status === 'war' && !rivalIsHuman ? assessPeace(state, rival.id, human.id) : undefined;
    const price = terms && !terms.accept && terms.price > 0 && terms.price <= human.gold ? terms.price : 0;
    if (pair.status === 'war' && !peaceBlock(state, human.id, rival.id, price))
      foreign.order = rivalIsHuman
        ? {
            label: name + '에 평화 제안',
            command: { type: 'PROPOSE_DIPLOMACY', civId: human.id, recipientCivId: rival.id, kind: 'peace' },
          }
        : {
            label: price ? name + '에 금화 ' + price + '로 평화 제안' : name + '에 평화 제안',
            command: { type: 'OFFER_PEACE', ...parties, ...(price && { gold: price }) },
          };
    else if (canOfferAlliance(pair, state.turn)) {
      propose(
        foreign,
        '동맹을 맺으면 현재 협정이 끝난 뒤에도 서로의 도시 지도를 계속 볼 수 있습니다.',
        name + '에 동맹 제안',
        { type: 'OFFER_ALLIANCE', ...parties },
      );
    } else {
      const luxury = RESOURCE_LIST.find(
        (r) =>
          r.category === 'luxury' &&
          availableResource(state, human.id, r.id) === 0 &&
          availableResource(state, rival.id, r.id, false) > 0,
      );
      const price = luxury && assessDeal(state, human.id, rival.id, {
        offer: { gold: 0, resources: [] }, request: { gold: 0, resources: [luxury.id] },
      }).shortfall;
      if (luxury && price && human.gold >= price)
        propose(
          foreign,
          `${name}에서 ${luxury.name}을(를) 금화 ${price}에 구입하십시오. 들어오면 모든 도시의 행복 한도가 오릅니다.`,
          luxury.name + ' 구입 · 금화 ' + price,
          { type: 'TRADE_DEAL', ...parties, buy: true, resource: luxury.id, gold: price },
        );
      else if (!courtActionBlock(state, human.id, rival.id, 'DECLARE_FRIENDSHIP'))
        propose(foreign, '우호 선언을 하면 평화가 보장되고 15턴 동안 상대 도시가 드러납니다.',
          name + '에 우호 선언', {type:'DECLARE_FRIENDSHIP', ...parties});
      else if (pair.status === 'peace' && !courtActionBlock(state, human.id, rival.id, 'SEND_DELEGATION'))
        propose(foreign, '사절을 보내면 우리에 대한 상대의 호감을 2만큼 올릴 수 있습니다.',
          '사절단 파견 · 금화 ' + DELEGATION_COST, {type:'SEND_DELEGATION', ...parties});
    }
  }
  return reports;
}
