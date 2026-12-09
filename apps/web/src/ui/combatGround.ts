import { POSITION_DEFENSE, TERRAIN_BY_ID } from '@meridian/content';
import type { CombatTerrain } from '@meridian/sim-core';

export function combatGround(terrain: CombatTerrain | null) {
  if (!terrain) return {name:'무저항 점령', effect:'지형은 점령에 영향을 주지 않습니다.', summary:'무저항 점령.'};
  const name = TERRAIN_BY_ID[terrain.id]!.name;
  const bonuses = [];
  if (terrain.attackBonus) bonuses.push('공격자 +' + Math.round(terrain.attackBonus * 100) + '% 전투력');
  if (terrain.otherDefense?.length) {
    const sources = terrain.defenseBonus ? [{label:name, value:terrain.defenseBonus}, ...terrain.otherDefense] : terrain.otherDefense;
    const total = Math.round(sources.reduce((sum, item) => sum + item.value, 0) * 100);
    bonuses.push('방어 +' + total + '%' + (total === POSITION_DEFENSE.maximumPercent ? ' (최대)' : ''));
    bonuses.push(...sources.map(item => item.label + ' +' + Math.round(item.value * 100) + '%'));
  } else if (terrain.defenseBonus) bonuses.push('수비자 +' + Math.round(terrain.defenseBonus * 100) + '% 전투력');
  const effect = bonuses.join(' · ') || '지형 보너스 없음';
  return {name, effect, summary:name + ' · ' + effect};
}
