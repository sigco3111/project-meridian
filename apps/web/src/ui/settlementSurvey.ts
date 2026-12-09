import { BALANCE, RESOURCES_BY_ID, TERRAIN_BY_ID } from '@meridian/content';
import { resourceUse } from './resourceGuide.js';
export { resourceUse } from './resourceGuide.js';
import {
  chebyshevDistance, foundingSiteBlock, getTileIndex, getTileVisibility, knowsCity, rankedCitizenPlots,
  type GameState, type SiteSurvey, type Tile, type Unit,
} from '@meridian/sim-core';

export function settlementSurvey(state: GameState, settler: Unit) {
  const civ = state.civs.find(c => c.id === settler.ownerCivId)!;
  const { width, height, tiles } = state.map;
  const { x, y } = settler.pos;
  const visible = (tile: Tile) => getTileVisibility(civ, tile.x, tile.y, width) === 'VISIBLE';
  const center = tiles[getTileIndex(x, y, width)]!;
  if (!visible(center)) return { blocked: false, description: '이 타일을 정찰해 도시 부지를 조사하세요.' };

  const known = Object.values(state.cities).filter(city => knowsCity(civ, city, width));
  const reason = foundingSiteBlock(center, civ.id, known, width);
  if (reason) {
    const description = reason === 'Too close to an existing city'
      ? '기존 도시와 너무 가깝습니다. 대각선을 포함해 3칸 이상 떨어진 곳에 정착하세요.'
      : reason === 'Foreign territory'
        ? '외국 영토입니다. 도시를 세우려면 정착민을 외국 국경 밖으로 옮기세요.'
        : '도시에는 땅이 필요합니다. 물이나 산에서 정착민을 옮겨 도시를 세우세요.';
    return { blocked: true, description };
  }

  // A new city's first border reaches the eight neighboring plots. An existing
  // city's row order for ties.
  const candidates: { tile: Tile }[] = [];
  for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tile = tiles[getTileIndex(x + dx, row, width)]!;
      if (tile !== center && visible(tile) && !tile.ownerCivId) candidates.push({ tile });
    }
  }
  const [first] = rankedCitizenPlots(candidates, civ);
  const settlement = known.some(city => city.ownerCivId === civ.id) ? '도시' : '당신의 수도';
  const survey = first
    ? `첫 시민이 ${TERRAIN_BY_ID[first.tile.terrain]!.name.toLowerCase()}에서 일하면 턴당 식량 ${first.yields.food}, 생산 ${first.yields.prod}을 얻습니다.`
    : '첫 시민이 쓸 수 있는 보이는 인접 토지가 없습니다.';
  return { blocked: false, description: `도시 건설: 여기에 ${settlement}을(를) 세웁니다. ${survey}` };
}

/** Up to three suggested sites, best first, at least three tiles apart so each pin offers a different choice. */
export function suggestedSites(sites: SiteSurvey[], width: number, limit = 3): SiteSurvey[] {
  const picks: SiteSurvey[] = [];
  for (const site of sites) {
    if (picks.length >= limit) break;
    // A site that cannot feed its first citizens is never suggested.
    if (site.feeding < 2 || site.score <= 0) continue;
    if (picks.every(p => chebyshevDistance(p.pos, site.pos, width) >= 3)) picks.push(site);
  }
  return picks;
}

const names = (ids: string[]) => [...new Set(ids)].map(id => RESOURCES_BY_ID[id]!.name);
const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');

/** The plain reasons behind a suggested city site, for the map's hover line. */
export function siteReasons(site: SiteSurvey, rank: number): string {
  const parts = ['추천 도시 부지 ' + rank];
  const feeding = Math.floor(site.feeding);
  parts.push(feeding >= BALANCE.settlement.feedingPlots ? plural(feeding, 'plot') + ' (시민을 먹일 수 있음)' : '단 ' + plural(feeding, 'plot') + ' (시민을 먹일 수 있음)');
  if (site.river) parts.push('river');
  if (site.coast) parts.push('항구와 배를 위한 해안');
  for (const id of site.newResources) parts.push('첫 ' + RESOURCES_BY_ID[id]!.name + ' (' + resourceUse(id) + ')');
  const known = names([...site.luxuries, ...site.strategics].filter(id => !site.newResources.includes(id)));
  const bonuses = names(site.bonuses);
  if (known.length || bonuses.length) parts.push([...known, ...bonuses].join(', '));
  if (site.shared) parts.push('공유: ' + plural(site.shared, 'plot') + ' (인접 도시와)');
  if (site.unexplored) parts.push(plural(site.unexplored, 'plot') + ' 미탐험');
  if (site.danger) parts.push('근처에 적대 유닛이나 야영지');
  parts.push(site.distance ? plural(site.distance, 'tile') + ' 떨어짐' : '여기에 정착');
  return parts.join(' · ');
}
