import { TECHS_BY_ID, TERRAIN_BY_ID, UNITS_BY_ID, type UnitDef } from '@meridian/content';
import type { Civilization, GameState, Unit } from '@meridian/sim-core';

export function foundingSettler(state: GameState) {
  const human = state.civs.find(c => c.isHuman);
  if (!human || Object.values(state.cities).some(c => c.ownerCivId === human.id)) return;
  return Object.values(state.units).find(u => u.ownerCivId === human.id && UNITS_BY_ID[u.typeId]?.canFoundCity);
}

export function describeRefit(current: UnitDef, target: UnitDef, army: boolean) {
  const multiplier = army ? 3 : 1;
  return '공격: ' + current.attack * multiplier + ' → ' + target.attack * multiplier +
    ' · 방어 ' + current.defense * multiplier + ' → ' + target.defense * multiplier +
    (current.move !== target.move ? ' · 이동 ' + current.move + ' → ' + target.move : '') +
    (current.sightBonus !== target.sightBonus ? ' · 추가 시야 ' + (current.sightBonus ?? 0) + ' → ' + (target.sightBonus ?? 0) : '') +
    ((current.cargoCapacity ?? 0) !== (target.cargoCapacity ?? 0)
      ? ' · 적재 ' + (current.cargoCapacity ?? 0) + ' → ' + (target.cargoCapacity ?? 0) + (target.cargoCapacity ? '' : ', 병력 수송 불가') : '') +
    (current.rangedShot && !target.rangedShot ? ' · 활 사격 불가' : '');
}

export function oceanResearch(civ: Civilization) {
  const required = TERRAIN_BY_ID.ocean!.navalTech;
  if (!required || civ.unlockedTechs.includes(required)) return;
  const tech = TECHS_BY_ID[required]!;
  const missing = tech.prerequisites.filter(id => !civ.unlockedTechs.includes(id));
  return '연구: ' + [...missing.map(id => TECHS_BY_ID[id]!.name),tech.name].join(', 그다음 ') + ' (깊은 대양 항해용)';
}

export function unitStatus(unit: Unit) {
  if (unit.transportId) return '승선 중';
  if (unit.resting) return '휴식 중';
  if (unit.autoExplore) return 'Auto-exploring';
  if (unit.march) return '행군 중';
  if (unit.fortified) return '방어 태세';
  if (unit.skippedMoves) return '이번 턴 건너뜀';
  return unit.movesLeft > 0 ? 'Ready' : '이동력 소진';
}

export function awaitsOrders(unit: Unit | undefined) {
  return !!unit && unitStatus(unit) === 'Ready';
}

export function nextReadyUnit(state: GameState, afterId: string | null, order = Object.keys(state.units)) {
  const player = state.civs[state.activeCivIndex];
  if (!player?.isHuman || state.winner) return;
  const start = afterId ? order.indexOf(afterId) + 1 : 0;
  for (let i = 0; i < order.length; i++) {
    const unit = state.units[order[(start + i) % order.length]!];
    if (unit?.ownerCivId === player.id && awaitsOrders(unit)) return unit;
  }
}
