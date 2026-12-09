import { CIVS_BY_ID } from '@meridian/content';
import {
  getNeighbors8,
  getTileIndex,
  getTileVisibility,
  knowsCity,
  loyaltyOutlook,
  type City,
  type GameState,
  type Tile,
} from '@meridian/sim-core';

export function frontierClaims(state: GameState, city: City) {
  const viewer = state.civs.find((c) => c.isHuman)!;
  const { width, height, tiles } = state.map;
  const groups = new Map<
    string,
    { name: string; nation: string; color: string; mark: string; source?: City; plots: Tile[] }
  >();
  for (const p of getNeighbors8(city.pos, width, height)) {
    const tile = tiles[getTileIndex(p.x, p.y, width)]!;
    if (getTileVisibility(viewer, p.x, p.y, width) === 'UNEXPLORED') continue;
    const candidate = tile.ownerCityId ? state.cities[tile.ownerCityId] : undefined;
    const source = candidate && knowsCity(viewer, candidate, width) ? candidate : undefined;
    const civ = state.civs.find((c) => c.id === tile.ownerCivId);
    const def = civ && CIVS_BY_ID[civ.templateId];
    const key = source?.id ?? tile.ownerCivId ?? 'unclaimed';
    let group = groups.get(key);
    if (!group) {
      group = {
        source,
        name: source?.name ?? (civ ? '미확인 정착지' : '무주지'),
        nation: def?.name ?? '',
        color: def?.color ?? '#817762',
        mark: String.fromCharCode(65 + groups.size),
        plots: [],
      };
      groups.set(key, group);
    }
    group.plots.push(tile);
  }
  return [...groups.values()];
}
// A rendered snapshot can be painted many times while the camera moves.
const forecasts = new WeakMap<GameState, Map<string, ReturnType<typeof loyaltyOutlook>>>();
export function cityOutlook(state: GameState, city: City) {
  let cities = forecasts.get(state);
  if (!cities) forecasts.set(state, (cities = new Map()));
  let report = cities.get(city.id);
  if (!report) cities.set(city.id, (report = loyaltyOutlook(state, city)));
  return report;
}
function node(tag: string, text: string) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
export function renderLoyalty(state: GameState, city: City, onMap: (target: City) => void) {
  const outlook = cityOutlook(state, city);
  const groups = frontierClaims(state, city);
  const viewer = state.civs.find((c) => c.isHuman)!;
  const nation = (id: string) => CIVS_BY_ID[state.civs.find((c) => c.id === id)!.templateId]!.name;
  const delta = outlook.projected - city.loyalty;
  const rival = outlook.rival && nation(outlook.rival);
  const turns = outlook.loss ? Math.ceil(city.loyalty / outlook.loss) : 0;
  const summary = document.getElementById('loyalty-outlook')!;
  summary.replaceChildren(
    node(
      'strong',
      city.isCapital
        ? '수도 보호'
        : delta < 0
          ? '충성심 하락'
          : delta > 0
            ? '충성심 회복'
            : '충성심 유지',
    ),
    node(
      'p',
      city.isCapital
        ? '수도는 소유자에게 충성을 유지합니다. 영유 주장은 다른 도시 주변에서 여전히 계산됩니다.'
        : '다음 충성심 확인 · ' +
            city.loyalty +
            ' → ' +
            outlook.projected +
            ' / 100' +
            (outlook.loss
              ? '. 이 속도면 도시가 합류합니다: ' +
                rival +
                ' — 소요: ' +
                turns +
                (turns === 1 ? '턴.' : '턴.')
              : '.'),
    ),
  );
  const factors = document.getElementById('loyalty-factors')!;
  factors.replaceChildren();
  if (!city.isCapital) {
    const leading = outlook.contenders[0];
    factors.append(
      node(
        'p',
        rival
          ? rival +
              '이(가) 지배: ' +
              leading![1] +
              ' 인접 토지. 인근 도시들이 투사하는 문화: ' +
              outlook.rivalCulture +
              ' — 이 마을에 가해지며, 당신 쪽은 ' +
              outlook.homeCulture +
              '입니다.'
          : leading
            ? nation(leading[0]) +
              '이(가) 지배: ' +
              leading[1] +
              ' 인접 토지. 라이벌 하나가 충성심 압박을 가하려면 3개가 필요합니다(동맹과 선언된 우호국은 하지 않습니다).'
            : '인접 토지를 가진 라이벌이 없습니다. 라이벌 하나가 충성심 압박을 가하려면 3개가 필요합니다(동맹과 선언된 우호국은 하지 않습니다).',
      ),
    );
    if (rival)
      factors.append(
        node(
          'p',
          '문화 압박 · ' +
            Math.max(0, outlook.culturalPressure) +
            ' (방어 전). 주둔 전투 유닛 하나당 3 상쇄(최대 6). 손실은 건물 보호 전 15로 제한됩니다.',
        ),
      );
    factors.append(
      node(
        'p',
        '주둔 · ' +
          outlook.garrison +
          ' 전투 ' +
          (outlook.garrison === 1 ? 'unit' : 'units') +
          ' (' +
          outlook.garrisonProtection +
          ' 보호). 건물 · ' +
          outlook.buildingProtection +
          ' 보호.',
      ),
    );
    if (outlook.loss)
      factors.append(
        node(
          'p',
          '압박을 상쇄하려면 전투 유닛을 주둔시키세요.' +
            (city.buildings.includes('courthouse') ? '' : ' 법원도 도시 보호에 도움이 됩니다.'),
        ),
      );
  }
  const chart = document.getElementById('loyalty-chart')!;
  chart.replaceChildren();
  function plot(tile: Tile, mark: string, color: string, label: string) {
    const width = state.map.width;
    const dx = tile.x - city.pos.x - Math.round((tile.x - city.pos.x) / width) * width,
      dy = tile.y - city.pos.y;
    const cell = node('div', '');
    cell.className = 'loyalty-plot';
    cell.style.left = ((dx - dy + 2) * 100) / 6 + '%';
    cell.style.top = ((dx + dy + 2) * 100) / 6 + '%';
    cell.style.backgroundImage = 'url(/assets/terrain_connected/portraits/' + tile.terrain + '.png)';
    const seal = node('b', mark);
    seal.style.setProperty('--claim', color);
    cell.append(seal);
    cell.title = label;
    cell.setAttribute('role', 'img');
    cell.setAttribute('aria-label', label);
    chart.append(cell);
  }
  plot(
    state.map.tiles[getTileIndex(city.pos.x, city.pos.y, state.map.width)]!,
    '◆',
    '#493719',
    city.name + ' · 도심',
  );
  const legend = document.getElementById('loyalty-claims')!;
  legend.replaceChildren();
  for (const g of groups) {
    const label = g.name + (g.nation ? ' · ' + g.nation : '');
    for (const tile of g.plots) plot(tile, g.mark, g.color, label);
    const row = node('li', ''),
      mark = node('b', g.mark);
    mark.style.setProperty('--claim', g.color);
    row.append(
      mark,
      node('span', label),
      node('strong', g.plots.length + ' ' + (g.plots.length === 1 ? 'plot' : 'plots')),
    );
    legend.append(row);
  }
  const locate = document.getElementById('loyalty-locate')!;
  locate.onclick = () => onMap(city);
  const reach = document.getElementById('loyalty-reach')!;
  reach.replaceChildren();
  for (const target of Object.values(state.cities)) {
    if (target.ownerCivId === city.ownerCivId || !knowsCity(viewer, target, state.map.width)) continue;
    const claims = frontierClaims(state, target);
    const count = claims.find((g) => g.source?.id === city.id)?.plots.length;
    if (!count) continue;
    const total = claims
      .filter((g) => g.plots[0]?.ownerCivId === city.ownerCivId)
      .reduce((n, g) => n + g.plots.length, 0);
    const button = document.createElement('button');
    button.className = 'hud-btn';
    button.textContent = '지도에서 찾기: ' + target.name;
    button.onclick = () => onMap(target);
    const condition = target.isCapital ? '이 수도는 보호받고 있습니다.' :
      total >= 3 ? '이 주장들은 충성심 압박의 3토지 조건을 충족합니다.' :
      '충성심 압박에는 당신 제국의 영유 주장 3개가 필요합니다.';
    const footprint = `${city.name}이(가) ${target.name} 인접 토지 ${count}개를 주장합니다.`;
    reach.append(node('p', `${footprint} 제국이 시야에 둔 것: ${total}. ${condition}`), button);
  }
  if (!reach.children.length)
    reach.append(node('p', '이 도시에는 아는 외국 도시 옆의 답사된 토지가 없습니다.'));
}
