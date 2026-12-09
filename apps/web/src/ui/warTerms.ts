import { CIVS_BY_ID, RESOURCES_BY_ID, UNITS_BY_ID } from '@meridian/content';
import {
  aimPeaceBlock, availableResource, getTileVisibility, knowsCity, previewAimPeace, productionBlock, relation, PEACE_TRUCE_TURNS,
  type Civilization, type GameState, type GridCoord, type WarAim,
} from '@meridian/sim-core';
import { orderName } from './cityPlanning.js';
import { missingSupply } from './productionSupply.js';

export function aimName(state: GameState, aim: WarAim) {
  return aim.kind === 'resource' ? RESOURCES_BY_ID[aim.resource]!.name : state.cities[aim.cityId]?.name ?? '지정된 도시';
}

export function aimTerms(state: GameState, aim: WarAim, beneficiary: string, goal = false) {
  const name = aimName(state, aim);
  const terms = aim.kind === 'city' ? '영구 지배: ' + name : '1개: ' + name + ' 기간 ' + PEACE_TRUCE_TURNS + '턴';
  const verb = goal ? '이(가) 요구: ' : aim.kind === 'city' ? '이(가) 획득: ' : '이(가) 수령: ';
  return beneficiary + verb + terms + '.';
}

export function aimMapButton(state: GameState, viewer: Civilization, supplier: string, aim: WarAim, locate: (pos: GridCoord) => void) {
  let pos: GridCoord | undefined;
  if (aim.kind === 'city') {
    const city = state.cities[aim.cityId];
    if (city && knowsCity(viewer, city, state.map.width)) pos = city.pos;
  } else {
    const tech = RESOURCES_BY_ID[aim.resource]!.revealTech;
    if (!tech || viewer.unlockedTechs.includes(tech)) {
      pos = state.map.tiles.find(t => {
        if (t.resource !== aim.resource || t.ownerCivId !== supplier) return false;
        const visibility = getTileVisibility(viewer,t.x,t.y,state.map.width);
        return visibility === 'VISIBLE' || (supplier === viewer.id && visibility === 'EXPLORED');
      });
    }
  }
  if (!pos) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'hud-btn dip-aim-map';
  button.textContent = '지도에서 찾기: ' + aimName(state, aim) + '';
  const location = pos;
  button.onclick = () => locate(location);
  return button;
}

// Both courts read the same transfer terms. Workshop and holdings forecasts belong to the viewing seat.
export function peaceReview(state: GameState, viewer: Civilization, rival: Civilization, aim: WarAim, mode: 'sign' | 'propose' | 'respond',
  blocked: string | undefined, locate: (pos: GridCoord) => void, sign: () => void) {
  const propose = mode === 'propose';
  const proposer = mode === 'respond' ? rival : viewer, recipient = mode === 'respond' ? viewer : rival;
  const pair = relation(state, viewer.id, rival.id);
  const receiving = pair.aggressor === viewer.id;
  const beneficiary = receiving ? viewer : rival;
  const name = aimName(state, aim), nation = CIVS_BY_ID[beneficiary.templateId]!.name;
  const details = document.createElement('details');
  details.className = 'dip-peace-review';
  const heading = document.createElement('summary');
  heading.textContent = '평화 조건 검토 · ' + name;
  details.append(heading);
  details.ontoggle = () => {
    if (!details.open || details.childElementCount > 1) return;
    const reason = blocked ?? aimPeaceBlock(state,proposer.id,recipient.id);
    const content = document.createElement('div');
    content.className = 'dip-peace-terms';
    const line = (copy:string) => {
      const p = document.createElement('p');
      p.textContent = copy;
      content.append(p);
    };
    if (!blocked) line(aimTerms(state,aim,nation));
    const projected = !reason && previewAimPeace(state,proposer.id,recipient.id);
    if (projected) {
      if (aim.kind === 'city') {
        const city = state.cities[aim.cityId]!;
        if (city.ownerCivId === beneficiary.id) {
          line('조약은 점령을 인정합니다. 도시와 주둔군은 그대로 남습니다.');
        } else {
          const queue = city.ownerCivId === viewer.id && city.productionQueue[0];
          line('도시는 인구와 건물을 유지합니다. 작업장 대기열이 비워집니다' +
            (queue ? ', 취소 대상: ' + orderName(queue) : '') + '. 기존 주둔군은 우호 영토로 돌아갑니다.');
          if (city.ownerCivId === viewer.id) {
            const displaced = Object.values(state.units).filter(u => u.ownerCivId === viewer.id && !u.transportId &&
              u.pos.x === city.pos.x && u.pos.y === city.pos.y);
            for (const unit of displaced) {
              const pos = projected.units[unit.id]!.pos;
              const home = Object.values(projected.cities).find(c => c.ownerCivId === viewer.id && c.pos.x === pos.x && c.pos.y === pos.y);
              line(UNITS_BY_ID[unit.typeId]!.name + ' 이동 → ' + (home?.name ?? '(' + pos.x + ', ' + pos.y + ')') + '.');
            }
          }
          const before = state.map.tiles.filter(t=>t.ownerCivId === viewer.id).length;
          const after = projected.map.tiles.filter(t=>t.ownerCivId === viewer.id).length;
          line('당신의 영토: ' + before + ' → ' + after + ' 토지.');
        }
      }
      const stocks = Object.values(RESOURCES_BY_ID).flatMap(resource => {
        if (!resource || resource.category === 'bonus') return [];
        const before = availableResource(state,viewer.id,resource.id), after = availableResource(projected,viewer.id,resource.id);
        if (before === after && (aim.kind !== 'resource' || aim.resource !== resource.id)) return [];
        return [resource.name + ' ' + before + ' → ' + after];
      });
      if (stocks.length) line('사용 가능한 공급: ' + stocks.join(' · ') + '.');
      for (const city of Object.values(state.cities)) {
        const next = projected.cities[city.id], order = city.productionQueue[0];
        if (city.ownerCivId !== viewer.id || next?.ownerCivId !== viewer.id || order?.kind !== 'unit') continue;
        const prior = productionBlock(state,city,order), after = productionBlock(projected,next,order);
        const item = orderName(order) + ' — 도시: ' + city.name;
        if (prior === 'waiting' && !after) line(item + ' 재개됩니다.');
        else if (!prior && after === 'waiting') line(item + ' 일시 중지됩니다.');
        else if (after === 'waiting' && aim.kind === 'resource' && missingSupply(projected,viewer.id,order).includes(aim.resource)) {
          line(item + ' 은(는) 부족으로 계속 중지됩니다: ' + name + '.');
        }
      }
    }
    if (reason) line(reason + ' 일반 평화 조건은 계속 검토할 수 있습니다.');
    const controls = document.createElement('div');
    controls.className = 'dip-buttons';
    const map = aimMapButton(state,viewer,receiving ? rival.id : viewer.id,aim,locate);
    if (map) controls.append(map);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = aim.kind === 'city' && !receiving ? 'dip-danger' : 'hud-btn hud-btn-primary';
    if (reason) button.textContent = '조건 사용 불가';
    else if (aim.kind === 'city' && state.cities[aim.cityId]?.ownerCivId === beneficiary.id) {
      button.textContent = (propose ? '인정 제안: ' : '인정: ') + nation + '의 지배: ' + name + (propose ? ' 평화 대가' : ' 그리고 평화 체결');
    } else if (aim.kind === 'city') {
      button.textContent = propose ? (receiving ? '요청: ' + name + ' 평화 대가' : '제안: ' + name + ' → ' + nation + ' 평화 대가') :
        receiving ? '수락: ' + name + ' 그리고 평화 체결' : '제공: ' + name + ' → ' + nation + ' 그리고 평화 체결';
    } else {
      const verb = receiving ? '수입: ' : '수출: ';
      button.textContent = propose ? '제안: ' + verb.toLowerCase().trim() + ' / ' + name + ' 평화 대가' : verb + name + ' 평화 대가';
    }
    button.disabled = !projected;
    button.onclick = sign;
    controls.append(button);
    content.append(controls);
    details.append(content);
  };
  return details;
}
