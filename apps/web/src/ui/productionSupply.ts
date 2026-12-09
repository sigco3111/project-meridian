import { CIVS_BY_ID, RESOURCES_BY_ID, UNITS_BY_ID } from '@meridian/content';
import {
  availableResource, blocksDeposit, getTileIndex, getTileVisibility, isEliminated, isPlayerSeat, productionBlock, relation,
  type City, type Civilization, type GameState, type ResourceId,
} from '@meridian/sim-core';

export function missingSupply(state: GameState, civId: string, order: City['productionQueue'][number]) {
  const resources = order.kind === 'unit' ? UNITS_BY_ID[order.id]?.requiredResources ?? [] : [];
  return (resources as ResourceId[]).filter(id => availableResource(state, civId, id) < 1);
}

export function supplyDetails(state: GameState, civ: Civilization, resource: ResourceId) {
  const def = RESOURCES_BY_ID[resource]!;
  // A known deposit does not make its current occupant visible through fog.
  const occupier = (!def.revealTech || civ.unlockedTechs.includes(def.revealTech)) && Object.values(state.units).find(unit => {
    const {x,y} = unit.pos;
    if (getTileVisibility(civ, x, y, state.map.width) !== 'VISIBLE') return false;
    const tile = state.map.tiles[getTileIndex(x, y, state.map.width)]!;
    return tile.ownerCivId === civ.id && tile.resource === resource && !tile.connectedResource && blocksDeposit(state,civ.id,unit);
  });
  const cause = occupier ? '적 ' + UNITS_BY_ID[occupier.typeId]!.name.toLowerCase() + '이(가) 당신의 매장지를 점령: ' +
    def.name + ' 위치 (' + occupier.pos.x + ', ' + occupier.pos.y + ').' :
    (civ.resources?.[resource] ?? 0) > 0 ? '연결된 ' + def.name + '은(는) 수출에 묶여 있습니다.' : '';
  return {resource, name:def.name, cause, location:occupier ? occupier.pos : undefined};
}

export function supplyPartner(state: GameState, civId: string, resource: ResourceId) {
  // The negotiating table shows domestic copies after contact. An AI court keeps its last strategic copy.
  return state.civs.find(other => {
    if (other.id === civId || other.templateId === 'barbarians') return false;
    const pair = relation(state,civId,other.id);
    return pair.met && pair.status !== 'war' && !isEliminated(state,other) &&
      availableResource(state,other.id,resource,false) >= (isPlayerSeat(state,other) ? 1 : 2);
  });
}

export function supplyChanges(before: GameState, state: GameState, civ: Civilization) {
  const changes: {title:string; body:string; cityId:string}[] = [];
  for (const city of Object.values(state.cities)) {
    const previous = before.cities[city.id], order = city.productionQueue[0];
    if (city.ownerCivId !== civ.id || previous?.ownerCivId !== civ.id || order?.kind !== 'unit' ||
        previous.productionQueue[0]?.id !== order.id || !UNITS_BY_ID[order.id]?.requiredResources.length) continue;
    const prior = missingSupply(before,civ.id,order), missing = missingSupply(state,civ.id,order);
    if (!!prior.length === !!missing.length) continue;
    const name = UNITS_BY_ID[order.id]!.name;
    const block = productionBlock(state,city,order);
    if (missing.length && block === 'waiting') {
      const details = missing.map(id => supplyDetails(state,civ,id));
      const endedImports = Object.values(before.diplomacy).flatMap(pair=>pair.deals).filter(deal =>
        deal.buyer === civ.id && deal.expires > before.turn && missing.includes(deal.resource) &&
        !relation(state,civ.id,deal.seller).deals.some(current=>current.buyer === civ.id &&
          current.resource === deal.resource && current.expires > state.turn));
      const reasons = details.map(d=>d.cause).filter(Boolean);
      for (const deal of endedImports) {
        const supplier = before.civs.find(c=>c.id === deal.seller)!;
        const note = '당신의 ' + RESOURCES_BY_ID[deal.resource]!.name + ' 수입 (출처: ' + CIVS_BY_ID[supplier.templateId]!.name + ') 종료.';
        if (!reasons.includes(note)) reasons.push(note);
      }
      changes.push({cityId:city.id, title:city.name + ' 일시 중지: ' + name, body:'필요: ' + details.map(d=>d.name).join(', ') + '. ' +
        reasons.concat('도시 작업장에서 항목을 검토하세요.').join(' ')});
    } else if (!missing.length && !block && productionBlock(before,previous,order) === 'waiting') {
      const resources = new Intl.ListFormat('en').format(prior.map(id=>RESOURCES_BY_ID[id]!.name));
      changes.push({cityId:city.id, title:city.name + ' 재개: ' + name, body:resources + (prior.length === 1 ? '' : '') +
        ' 다시 사용 가능. 기존 항목을 계속할 수 있습니다.'});
    }
  }
  return changes;
}
