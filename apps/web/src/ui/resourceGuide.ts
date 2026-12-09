import { IMPROVEMENTS, RESOURCE_LIST, RESOURCES_BY_ID, UNIT_LIST, type ResourceId } from '@meridian/content';
import { availableResource, TRADE_DURATION, type GameState } from '@meridian/sim-core';

// One plain vocabulary for resources, used by the map, the Codex, the deal table and the resource ledger.

const yieldName: Record<string, string> = { food: 'food', prod: 'production', trade: 'trade' };
const list = (names: string[]) => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' 및 ' + names.at(-1);
const unitsNeeding = (id: string) => UNIT_LIST.filter(u => u.requiredResources.includes(id)).map(u => u.name);

/** What a resource does for you, in a few words. */
export function resourceUse(id: string): string {
  const resource = RESOURCES_BY_ID[id]!;
  if (resource.category === 'luxury') return '모든 도시 행복도 상한 +1';
  if (resource.category === 'strategic') {
    const units = unitsNeeding(id);
    return units.length ? '필요 대상: ' + units.join(', ') : '전략 자원';
  }
  return Object.entries(resource.bonusYields).map(([k, v]) => '+' + v + ' ' + yieldName[k]).join(', ') + ' (작업 시)';
}

/** How many copies the empire needs, and what more copies do. */
export function resourceNeed(id: string): string {
  const resource = RESOURCES_BY_ID[id]!;
  const improvement = IMPROVEMENTS.find(i => (i.resources as string[]).includes(id) && i.extraResourceCopies > 0);
  const extra = improvement ? ' ' + improvement.name + ' — 연결된 매장지에 지으면 공급: ' + (1 + improvement.extraResourceCopies) + '개.' : '';
  if (resource.category === 'luxury')
    return '1개면 충분합니다. 서로 다른 사치품마다 모든 도시의 행복도 상한이 1 오르므로, 도시마다 시민 1명이 더 일할 수 있습니다. ' +
      '같은 사치품의 두 번째는 국내에 아무 도움이 안 됩니다. 교역하세요.' + extra;
  if (resource.category === 'strategic')
    return '1개면 충분합니다. 연결된 1개로 모든 도시가 다음 유닛을 마음껏 생산할 수 있습니다: ' + list(unitsNeeding(id)) + '; ' +
      '없으면 해당 유닛을 생산할 수 없고 대기 항목은 기다립니다. 추가분은 교역용 여분입니다.' + extra;
  return '교역하거나 다른 도시에 공급할 수 없습니다. 이 타일을 작업하는 도시만 얻습니다: ' + resourceUse(id).replace(' (작업 시)', '') + '.';
}

/** What trading a resource is worth. */
export function resourceTrade(id: string): string {
  const resource = RESOURCES_BY_ID[id]!;
  if (resource.category === 'bonus') return '';
  const keep = resource.category === 'strategic'
    ? '1개는 남기세요. 마지막 하나를 팔면 자국 도시가 이 유닛들을 생산할 수 없습니다.'
    : '자국 도시를 위해 1개는 남기고 나머지는 팔거나 선물하세요.';
  return '공급 협정 기간: ' + TRADE_DURATION + '턴. 여분을 팔면 그 자원이 없는 궁정으로부터 금이나 물자를 얻고, ' +
    '유효한 협정은 그 궁정과의 관계를 개선하고 동맹 제안을 가능하게 합니다. 선물하면 호감을 얻는 기간: ' +
    TRADE_DURATION + '턴. 없는 사치품을 사면 모든 도시의 행복도 상한이 한꺼번에 오릅니다. ' + keep;
}

export interface ResourceHolding {
  id: ResourceId;
  /** Copies your connected deposits supply. */
  own: number;
  imported: number;
  exported: number;
  /** Copies in use at home after trade. */
  have: number;
  /** Copies you could export and still keep one. */
  spare: number;
}

export function resourceHolding(state: GameState, civId: string, id: ResourceId): ResourceHolding {
  const own = state.civs.find(c => c.id === civId)?.resources?.[id] ?? 0;
  let imported = 0, exported = 0;
  for (const pair of Object.values(state.diplomacy))
    for (const deal of pair.deals) {
      if (deal.resource !== id || deal.expires <= state.turn) continue;
      if (deal.seller === civId) exported++;
      if (deal.buyer === civId) imported++;
    }
  const have = availableResource(state, civId, id);
  return { id, own, imported, exported, have, spare: Math.max(0, availableResource(state, civId, id, false) - 1) };
}

/** Where you stand on one resource, e.g. "2개 보유: 교역용 여분 1개". */
export function holdingText(h: ResourceHolding): string {
  if (RESOURCES_BY_ID[h.id]!.category === 'bonus') return '이 타일의 도시에만 적용';
  if (h.have < 1) return h.exported ? '유일한 보유분을 수출 중' : '아직 없음';
  const parts = ['보유: ' + h.have + (h.imported ? ' (' + h.imported + ' 수입)' : '')];
  parts.push(h.spare ? h.spare + ' 교역용 여분' : '1개면 충분');
  return parts.join(': ');
}

/** One line for the map: what it is, what it does and where you stand. */
export function resourceSummary(state: GameState, civId: string, id: ResourceId): string {
  const resource = RESOURCES_BY_ID[id]!;
  return resource.name + ' (' + resource.category + ') · ' + resourceUse(id) + ' · ' + holdingText(resourceHolding(state, civId, id));
}

/** Whether a deposit of this resource would give the empire something it lacks. */
export const isNewResource = (state: GameState, civId: string, id: ResourceId) =>
  RESOURCES_BY_ID[id]!.category !== 'bonus' && availableResource(state, civId, id) < 1;

export interface ResourceLedger {
  held: (ResourceHolding & { name: string; category: string; effect: string })[];
  /** Luxuries the empire lacks: each one connected or imported is +1 happiness cap everywhere. */
  missingLuxuries: string[];
  /** Strategic resources the empire has revealed but lacks, with the unlocked units they block. */
  blocked: { name: string; units: string[] }[];
}

export function resourceLedger(state: GameState, civId: string): ResourceLedger {
  const civ = state.civs.find(c => c.id === civId)!;
  const held: ResourceLedger['held'] = [];
  const missingLuxuries: string[] = [];
  const blocked: ResourceLedger['blocked'] = [];
  for (const r of RESOURCE_LIST) {
    if (r.category === 'bonus') continue;
    const h = resourceHolding(state, civId, r.id);
    if (h.own || h.imported) held.push({ ...h, name: r.name, category: r.category, effect: resourceUse(r.id) });
    if (h.have >= 1) continue;
    if (r.category === 'luxury') missingLuxuries.push(r.name);
    else if (!r.revealTech || civ.unlockedTechs.includes(r.revealTech)) {
      const units = UNIT_LIST.filter(u => u.requiredResources.includes(r.id) && (!u.unlockTech || civ.unlockedTechs.includes(u.unlockTech))).map(u => u.name);
      if (units.length) blocked.push({ name: r.name, units });
    }
  }
  return { held, missingLuxuries, blocked };
}
