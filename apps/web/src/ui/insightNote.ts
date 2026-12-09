import { availableInsight, type Civilization, type GameState } from '@meridian/sim-core';

export function insightNote(state: GameState, civ: Civilization, action: string) {
  const insight = availableInsight(state, civ, action);
  return insight ? ' · 절약: ' + insight.amount + ' 과학 — 대상: ' + insight.tech.name : '';
}
