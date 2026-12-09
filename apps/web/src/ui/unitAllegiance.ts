import { CIVS_BY_ID } from '@meridian/content';
import { atWar, relation, type GameState, type Relation } from '@meridian/sim-core';

export function courtStatus(pair: Relation, turn: number) {
  if (pair.status === 'war') return '전쟁 중';
  if (pair.status === 'alliance') return '동맹';
  if ((pair.friendshipUntil ?? 0) > turn) return '선언된 우호국';
  if ((pair.denouncedUntil ?? 0) > turn) return '규탄 중';
  return '평화';
}

export function unitAllegiance(state: GameState, observerId: string, ownerId: string) {
  const owner = state.civs.find(civ => civ.id === ownerId);
  const civ = owner && CIVS_BY_ID[owner.templateId];
  const pair = relation(state, observerId, ownerId);
  const treaty = atWar(state, observerId, ownerId) ? 'war' : pair.status;
  const stance = treaty === 'war' ? '전쟁 중' : courtStatus(pair, state.turn);
  return { name: civ?.name ?? 'Barbarians', color: civ?.color ?? '#a54e39', treaty, stance };
}
