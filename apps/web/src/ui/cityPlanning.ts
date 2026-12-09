import { BUILDINGS_BY_ID, UNITS_BY_ID } from '@meridian/content';
import {
  productionRate, turnsToFinish, caravanDestinations, caravanReturns, caravanService, computeCityYields, foodToGrow, getAvailableBuilds,
  getProductionItemCost, growthPlots, isProductionAvailable, productionBlock, railwayQuote,
  type City, type Civilization, type GameState,
} from '@meridian/sim-core';
import { cityOutlook } from './loyaltySurvey.js';
import { missingSupply, supplyDetails } from './productionSupply.js';

type Order = City['productionQueue'][number];
export type CityPage = 'production' | 'citizens' | 'improvements' | 'loyalty' | 'trade';

export function orderName(order: Order) {
  return (order.kind === 'unit' ? UNITS_BY_ID[order.id] : BUILDINGS_BY_ID[order.id])!.name;
}

export { turnsToFinish, productionRate } from '@meridian/sim-core';

export function inTurns(turns: number) {
  return '' + turns + (turns === 1 ? '턴 후' : '턴 후');
}

export function productionForecast(state: GameState, city: City, civ: Civilization, output: number,
  available = getAvailableBuilds(state,city)) {
  const item = city.productionQueue[0];
  if (!item) return { label:'생산 선택', detail:'대기열 비어 있음', turns:null, needsOrder:true };
  const name = orderName(item);
  if (!isProductionAvailable(available,item)) {
    const unit = item.kind === 'unit' ? UNITS_BY_ID[item.id] : undefined;
    if (unit?.upgradesTo && available.units.some(u => u.id === unit.upgradesTo))
      return {label:name, detail:'변경 → ' + UNITS_BY_ID[unit.upgradesTo]!.name + ' (다음 턴).', turns:null, needsOrder:false};
    const blocked = productionBlock(state,city,item);
    if (blocked === 'unavailable')
      return {label:name, detail:'사용 불가. 이 항목은 다음 턴에 대기열을 떠납니다.', turns:null, needsOrder:true};
    const missing = missingSupply(state,civ.id,item).map(id => supplyDetails(state,civ,id));
    if (missing.length) {
      const reason = ['일시 중지. 필요: ' + missing.map(d=>d.name).join(', ') + '.', ...missing.map(d=>d.cause)].filter(Boolean).join(' ');
      return {label:name, detail:reason, turns:null, needsOrder:true, missing};
    }
    const reason = unit?.canFoundCity && city.population < 2 ? '인구 2가 필요합니다.' :
      unit?.domain === 'naval' ? '비어 있는 출항 타일이 필요합니다.' : '요구 조건이 더는 충족되지 않습니다.';
    return {label:name, detail:'일시 중지. ' + reason, turns:null, needsOrder:true};
  }
  const rate = productionRate(civ,item.id,output);
  const progress = city.productionProgress;
  const cost = getProductionItemCost(item.kind,item.id,civ);
  const turns = turnsToFinish(cost,progress,rate);
  return {label:name, detail:turns === null ? '일시 중지. 이 도시는 생산이 없습니다.' : '',
    turns, needsOrder:turns === null};
}

interface CityPlanItem { page:CityPage; label:string; turns?:number; urgent?:boolean }
export function cityPlans(state: GameState) {
  const player = state.civs.find(c => c.isHuman);
  if (!player) return [];
  return Object.values(state.cities).filter(city => city.ownerCivId === player.id).map(city => {
    const yields = computeCityYields(state,city);
    const project = productionForecast(state,city,player,yields.prod);
    const items:CityPlanItem[] = [];
    if (city.pendingImprovements && growthPlots(state,city).length)
      items.push({page:'improvements',label:city.pendingImprovements === 1 ? '타일 개선 선택' :
        '선택: ' + city.pendingImprovements + '개 타일 개선',urgent:true});
    const loyalty = cityOutlook(state,city);
    if (loyalty.projected < city.loyalty)
      items.push({page:'loyalty',label:'충성심 ' + city.loyalty + '/100 · 하락 ' + (city.loyalty-loyalty.projected) + ' (다음 턴)',urgent:true});
    const growth = turnsToFinish(foodToGrow(city.population),city.foodProgress,yields.netFood);
    if (growth !== null) items.push({page:'citizens',label:'다음 시민',turns:growth});
    else if (yields.netFood < 0) items.push({page:'citizens',label:'식량 부족 · ' + Math.abs(yields.netFood) + ' /턴',urgent:true});
    else items.push({page:'citizens',label:'성장 정체'});
    const routes = city.tradeRoutes ?? [];
    const readyCaravans = (city.caravans ?? 0) - routes.length;
    const assignable = readyCaravans > 0 ? Math.min(readyCaravans,caravanDestinations(state,city).length) : 0;
    if (assignable) items.push({page:'trade',label:assignable === 1 ? '상인 배정' : '배정: ' + assignable + '개 상인',urgent:true});
    for (const route of routes) {
      const destination = state.cities[route.destinationId];
      if (!destination) continue;
      const service = caravanService(state,player.id,route.path,route.step);
      const reward = caravanReturns(route.path.length-1,route.partnerId !== player.id);
      items.push({page:'trade',label:(service.train ? 'Freight' : 'Caravan') + ' → ' + destination.name + ' · ' + (reward.gold ? reward.gold + ' 금' : reward.food + ' 식량'),turns:service.turns});
      if (route.buildingRail) {
        const quote = railwayQuote(state,city,route);
        if (quote.remaining > 0) items.push({page:'trade',label:'철도 → ' + destination.name +
          (quote.reason ? ' 일시 중지. ' + quote.reason : ''),turns:quote.reason ? undefined : quote.remaining,urgent:!!quote.reason});
      }
    }
    items.sort((a,b) => Number(!!b.urgent) - Number(!!a.urgent) || (a.turns ?? Infinity) - (b.turns ?? Infinity));
    const blocked = project.needsOrder && city.productionQueue.length > 0;
    const priority = blocked ? 0 : project.needsOrder ? 1 : items.some(item => item.urgent) ? 2 : 3;
    const nextPayoff = Math.min(project.turns ?? Infinity,...items.map(item => item.turns ?? Infinity));
    return {city, project, items, output:yields.prod, priority, nextPayoff};
  }).sort((a,b) => a.priority-b.priority || a.nextPayoff-b.nextPayoff || a.city.name.localeCompare(b.city.name) || a.city.id.localeCompare(b.city.id));
}
