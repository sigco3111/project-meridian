import { CIVS_BY_ID } from '@meridian/content';
import { economicClock, knowsCity, relation, type Civilization, type GameState, type GridCoord } from '@meridian/sim-core';

export interface RivalDeadline {
  path: 'tech' | 'economic' | 'cultural';
  title: string;
  rule: string;
  turn?: number;
  location?: { name: string; pos: GridCoord };
}

/** Both final projects are announced to every court. Only charted capitals can be located. */
export function rivalDeadlines(state: GameState, viewer: Civilization, includeViewer = false): RivalDeadline[] {
  if (state.scenarioId || state.conquestOnly || state.winner) return [];
  const rows: RivalDeadline[] = [];
  for (const [seat, rival] of state.civs.entries()) {
    if ((!includeViewer && rival.id === viewer.id) || rival.templateId === 'barbarians') continue;
    const name = rival.id === viewer.id || relation(state, viewer.id, rival.id).met ? CIVS_BY_ID[rival.templateId]!.name : '먼 문명';
    const original = state.cities['city_' + rival.templateId + '_1'];
    if (rival.arrivalTurn !== undefined && original?.ownerCivId === rival.id) {
      const delayed = rival.launchDelayTotal ? ` (sabotaged +${rival.launchDelayTotal}t)` : '';
      rows.push({
        path: 'tech', title: name + ' · 우주선 도착 턴 ' + rival.arrivalTurn + delayed, turn: rival.arrivalTurn,
        rule: '도착 전에 발사국의 원래 수도를 점령하거나 간첩으로 발사장을 파괴하세요.',
        location: knowsCity(viewer, original, state.map.width) ? {name: original.name, pos: original.pos} : undefined,
      });
    }
    if (rival.unAssemblyTurn !== undefined) {
      const unCity = Object.values(state.cities).find(c => c.ownerCivId === rival.id && c.wonders?.includes('united_nations'));
      const vetoed = rival.unVetoDelayTotal ? ` (vetoed +${rival.unVetoDelayTotal}t)` : '';
      rows.push({
        path: 'cultural', title: name + ' · UN 총회 투표 턴 ' + rival.unAssemblyTurn + vetoed, turn: rival.unAssemblyTurn,
        rule: '국제 연합 도시를 점령하거나 동맹 궁정으로 총회를 거부하세요.',
        location: unCity && knowsCity(viewer, unCity, state.map.width) ? { name: unCity.name, pos: unCity.pos } : undefined,
      });
    }
    const clock = economicClock(state, rival.id);
    if (!clock || clock.remaining > 2) continue;
    const bank = Object.values(state.cities).find(city => city.ownerCivId === rival.id && city.isCapital &&
      city.wonders?.includes('world_bank'));
    const needLabel = clock.remaining === 1 ? '지점 1개 더 필요' : `지점 ${clock.remaining}개 더 필요`;
    const due = clock.nextReadyTurn !== undefined ? ` · 다음 개설 턴 ${clock.nextReadyTurn}` : '';
    rows.push({
      path: 'economic',
      title: name + ' · 세계 은행 ' + needLabel + due,
      turn: clock.remaining <= 1 ? clock.nextReadyTurn : undefined,
      rule: '세계 은행 수도를 점령하거나, 금수로 개설을 지연하고 지점 가격을 올리거나, 개설 중인 지점을 추방하세요.',
      location: bank && knowsCity(viewer, bank, state.map.width) ? { name: bank.name, pos: bank.pos } : undefined,
    });
  }
  return rows.sort((a,b) => (a.turn ?? Infinity) - (b.turn ?? Infinity));
}
