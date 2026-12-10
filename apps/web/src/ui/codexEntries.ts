import { programReward, projectArt } from './cityPrograms.js';
import { unitPortrait } from './unitArt.js';
import { mechanicsGuides } from './mechanicsGuides.js';
import { perkSummary } from './perks.js';
import { resourceNeed, resourceTrade, resourceUse } from './resourceGuide.js';
import {
  type CivDef,
  BALANCE,
  BUILDING_LIST,
  CIV_LIST,
  TECHS_BY_ID,
  DISCOVERIES,
  EARTHWORKS_TECH,
  TERRAIN_BY_ID,
  SITE_DEFENSES,
  GOVERNMENTS,
  IMPROVEMENTS,
  RESOURCE_LIST,
  TECH_LIST,
  TERRAIN_LIST,
  UNITS_BY_ID,
} from '@meridian/content';

export const eras = ['Ancient', 'Medieval', 'Industrial', 'Modern'] as const;
export const ERA_KO: Record<string, string> = { Ancient: '고대', Medieval: '중세', Industrial: '산업', Modern: '현대' };
export function eraBonus(nation: CivDef, era: typeof eras[number]) {
  return nation.eraBonuses[era.toLowerCase() as keyof CivDef['eraBonuses']];
}
export const categories = {
  mechanics: '게임 규칙',
  units: '유닛',
  buildings: '건물',
  techs: '기술',
  terrain: '지형과 자원',
  civs: '문명',
};
export type Category = keyof typeof categories;
export function art(set: string, id: string) {
  return '/assets/ui/' + set + '/frames/' + id + '.png';
}
const title = (id: string) =>
  id
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
export const techKey = (id: string) => 'techs/' + id;
const formerGovernmentPages = new Map(GOVERNMENTS.filter(g => g.id === g.civic)
  .map(g => ['unlocks/' + g.id, techKey(g.civic)]));
export const articleKey = (key: string) => formerGovernmentPages.get(key) ?? key;

interface LinkGroup {
  label: string;
  keys: string[];
}
export interface CodexEntry {
  key: string;
  category: Category;
  name: string;
  kind: string;
  image: string;
  description: string;
  sections?: [string, string][];
  facts: [string, string][];
  links: LinkGroup[];
}
export const entries = new Map<string, CodexEntry>();
const byId = (group: string, ids: string[]) => ids.map((id) => group + '/' + id);
const group = (label: string, keys: string[]): LinkGroup => ({ label, keys });
const facts = (values: Record<string, string | number | undefined>): [string, string][] =>
  Object.entries(values)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => [k, String(v)]);
function add(entry: CodexEntry) {
  entries.set(entry.key, entry);
}

for (const [id, name, image, description] of [
  ['village', '마을', '/assets/events/village.webp', '우호적인 마을에 들어가 주민들의 선물을 받으세요.'],
  ['ruins', '고대 유적', '/assets/landmarks/frames/ancient_ruins.png', '유적에 들어가 저장고를 찾거나 남은 기록에서 배우세요.'],
  ['camp', '야만인 야영지', '/assets/landmarks/frames/barbarian_camp.png', `야만인 전사들이 야영지 근처를 순찰하며 인근 유닛을 공격합니다. 그들이 떠나도 방어 ${SITE_DEFENSES.camp.strength}, 체력 ${SITE_DEFENSES.camp.hp}의 경비병이 야영지를 지킵니다. 육상 유닛으로 점령해 금 현상금을 받으세요. 야영지는 보너스 하나를 줄 수 있습니다. 몽골은 도시를 얻을 확률이 ${Math.round(BALANCE.barbarians.mongolSettlementChance * 100)}%이고, 다른 문명은 첫 야영지가 합류할 때까지 ${Math.round(BALANCE.barbarians.campSettlementChance * 100)}%입니다. 새 도시는 기존 모든 도시에서 3타일 이상 떨어져야 합니다. 정착지 대신 야영지는 ${Math.round(BALANCE.barbarians.campResearchChance * 100)}% 확률로 과학을 줍니다. 정착지를 세울 자리가 없거나 연구가 끝났다면 해당 보너스는 사라집니다. 새 야영지는 현대까지 감시되지 않는 황야에 나타나며, 그 약탈자는 마을을 약탈하되 점령하지는 못합니다.`],
] as const) {
  add({ key: 'sites/' + id, name, image, description, category: 'terrain', kind: '탐험지',
    facts: [['가능한 보상', DISCOVERIES[id].map(r => r.kind === 'insight' ? r.percent + '% 할인 (가능한 발견 1개)' : r.amount + ' ' + r.kind).concat(id === 'camp' ? ['새 도시'] : []).join(' · ')],
      ['점령 문명', id === 'camp' ? '점령한 문명은 금을 얻고 보너스를 받을 수 있습니다.' : '가장 먼저 들어간 문명이 얻습니다. 각 탐험지는 보상 하나를 줍니다.']],
    links: [group('야전 안내', id === 'camp' ? ['mechanics/combat', 'mechanics/movement'] : ['mechanics/movement', 'mechanics/research'])],
  });
}

for (const guide of mechanicsGuides) {
  add({
    key: 'mechanics/' + guide.id,
    category: 'mechanics',
    name: guide.name,
    kind: categories.mechanics,
    image: art(...guide.illustration),
    description: guide.introduction,
    sections: guide.sections,
    facts: [],
    links: [group('관련 항목', guide.related)],
  });
}

const units = Object.values(UNITS_BY_ID);
for (const u of units) {
  const next = u.upgradesTo ? UNITS_BY_ID[u.upgradesTo] : undefined;
  const route = [u.name];
  let step = next;
  while (step) {
    route.push(step.name);
    step = step.upgradesTo ? UNITS_BY_ID[step.upgradesTo] : undefined;
  }
  add({
    key: 'units/' + u.id,
    category: 'units',
    name: u.name,
    kind: ERA_KO[eras[u.era - 1]!] + (u.refitOf ? ' 야전 개장' : ' 유닛'),
    image: unitPortrait(u.id),
    description: u.role,
    sections: [['야전에서', u.special], ['업그레이드 경로', u.refitOf ? '최종 야전 개장입니다.' : route.join(' → ')]],
    facts: facts({
      Attack: u.attack,
      '활 사거리': u.rangedShot && u.rangedShot.range + '타일',
      '명중 피해': u.rangedShot && u.rangedShot.damage + ' 체력',
      Defense: u.defense,
      Movement: u.move,
      '산지 이동': u.crossesMountains ? '등반 시 그 턴 이동 종료' : undefined,
      Production: u.refitOf ? undefined : u.cost,
      '다음 업그레이드': next?.unlockTech ? TECHS_BY_ID[next.unlockTech]!.name + ' · ' + (next.cost - u.cost) + ' 금' : undefined,
      '추가 시야': u.sightBonus ? '+' + u.sightBonus : undefined,
      Domain: title(u.domain),
      Withdrawal: u.mounted ? '체력 2 이상의 비기병 수비병 상대 체력 1에서' : undefined,
      '턴당 공격': u.attacksPerTurn,
      '성벽 무시': u.ignoresWalls ? '예' : undefined,
      '연안 지원': u.coastalSupport ? '+' + u.coastalSupport * 100 + '%' : undefined,
      [u.againstWallsOnly ? '성벽 도시 공격' : '도시 공격 보너스']: u.cityAttackBonus ? '+' + u.cityAttackBonus * 100 + '%' : undefined,
      '적재량': u.cargoCapacity,
      '도시 건설 가능': u.canFoundCity ? '예' : undefined,
    }),
    links: [
      group('필요 기술', u.unlockTech ? [techKey(u.unlockTech)] : []),
      group('필요 자원', byId('resources', u.requiredResources)),
      group('업그레이드 →', u.upgradesTo ? ['units/' + u.upgradesTo] : []),
      group('업그레이드 ←', units.filter(source => source.upgradesTo === u.id).map(source => 'units/' + source.id)),
    ],
  });
}
for (const [index, era] of eras.entries()) {
  add({
    key: 'buildings/city_era_' + (index + 1),
    category: 'buildings',
    name: ERA_KO[era] + ' 도시',
    kind: '도시 건축',
    image: '/assets/cities/frames/city_era_' + (index + 1) + '.png',
    description: '도시는 이 건축 양식을 다음 시대에 표시합니다: ' + era + ' 시대. 새 정착지는 인구 3에서 더 풍성한 스카이라인을 얻습니다. 수도는 처음부터 큰 배치를 씁니다.',
    facts: [],
    links: [],
  });
}
for (const b of BUILDING_LIST)
  add({
    key: 'buildings/' + b.id,
    category: 'buildings',
    name: b.name,
    kind: eras[b.era - 1] + ' ' + b.kind,
    image: projectArt(b.id),
    description: b.description,
    facts: facts({
      Production: b.cost,
      ...(b.program ? { '완료 시': programReward(b.id), '공연 후 휴식': b.program.cooldownTurns + ' 턴' } : { '금 유지비': b.maintenance }),
    }),
    links: [group('필요 기술', b.unlockTech ? [techKey(b.unlockTech)] : []),
      ...(b.program ? [group('필요 건물', ['buildings/' + b.program.venue])] : [])],
  });
for (const t of TERRAIN_LIST) {
  add({
    key: 'terrain/' + t.id,
    category: 'terrain',
    name: t.name,
    kind: 'Terrain',
    image: '/assets/terrain_connected/portraits/' + t.id + '.png',
    description: t.notes,
    facts: facts({
      Food: t.food,
      Production: t.prod,
      Trade: t.trade,
      Domain: t.id === 'mountain' ? '고지' : title(t.domain),
      '이동 비용': t.id === 'mountain' ? '등반 시 그 턴 이동 종료' : t.passable ? (t.moveCost ?? '—') : 'Impassable',
      '방어 보너스': 100 * t.defenseBonus + '%',
      '이 지형으로의 기병·전차 공격': t.mountedAttackBonus ? Math.round(100 * t.mountedAttackBonus) + '%' : undefined,
    }),
    links: [
      ...(t.id === 'mountain' ? [group('등반 가능', units.filter(u => u.crossesMountains).map(u => 'units/' + u.id))] : []),
      group(
        '지역 자원',
        byId(
          'resources',
          RESOURCE_LIST.filter((r) => r.validTerrains.includes(t.id)).map((r) => r.id),
        ),
      ),
    ],
  });
}
for (const r of RESOURCE_LIST) {
  const improvement = IMPROVEMENTS.find(i => i.resources.includes(r.id));
  const benefit = Object.entries(r.bonusYields).map(([yieldId, n]) =>
    '+' + n + ' ' + (yieldId === 'prod' ? 'production' : yieldId)).join(' 및 ');
  add({
    key: 'resources/' + r.id,
    category: 'terrain',
    name: r.name,
    kind: title(r.category) + ' 자원',
    image: '/assets/landmarks/frames/' + (r.id === 'iron' ? 'iron_mine' : r.id) + '.png',
    description: '작업 중인 타일에 있으면: ' + r.name + ' 제공: ' + benefit + '. ' +
      (r.category === 'luxury' ? '국내 공급을 연결하거나 수입하면 모든 도시의 행복도 상한이 1 오릅니다. 여분은 교역할 수 있습니다.' :
        r.category === 'strategic' ? '국내 공급 연결이나 교역 협정이 아래 유닛들에 이 자원을 공급합니다.' :
        '혜택은 타일을 작업하는 도시에 돌아갑니다.') +
      (r.category !== 'bonus' && improvement ? ' 건설: ' + improvement.name + ' — 연결된 매장지에 지으면 공급: ' +
        (1 + improvement.extraResourceCopies) + '개 (토지 미작업 시에도).' : ''),
    facts: facts({
      '보너스 식량': r.bonusYields.food ?? 0,
      '보너스 생산': r.bonusYields.prod ?? 0,
      '보너스 교역': r.bonusYields.trade ?? 0,
      Happiness: r.happiness ?? 0,
    }),
    sections: [
      ['효과', resourceUse(r.id).replace(/^./, c => c.toUpperCase()) + '.'],
      ['필요 수량', resourceNeed(r.id)],
      ...(r.category === 'bonus' ? [] : [['Trading', resourceTrade(r.id)] as [string, string]]),
    ],
    links: [
      group('공개 기술', r.revealTech ? [techKey(r.revealTech)] : []),
      group(
        '필요 항목',
        byId(
          'units',
          units.filter((u) => u.requiredResources.includes(r.id)).map((u) => u.id),
        ),
      ),
      group('분포 지형', byId('terrain', r.validTerrains)),
    ],
  });
}
export const wonderKey = (name: string) => 'wonders/' + name;
for (const c of CIV_LIST) {
  const wonders = c.effects.startingWonders ?? [];
  for (const name of wonders) {
    add({
      key: wonderKey(name), category: 'buildings', name, kind: '고대 불가사의',
      image: '/assets/city-ledger/projects/' + name.toLowerCase().replaceAll(' ', '-') + '.webp',
      description: '의 첫 수도와 함께 세울 수 있는 불가사의 중 하나: ' + c.name + '. 그 도시에 턴당 문화 1을 더합니다.',
      facts: [], links: [group('Civilization', ['civs/' + c.id])],
    });
  }
  add({
    key: 'civs/' + c.id,
    category: 'civs',
    name: c.name,
    kind: 'Civilization',
    image: '/assets/diplomacy/' + c.id + '.webp',
    description: c.alwaysOnTrait.name + ' · ' + c.alwaysOnTrait.description,
    facts: facts({
      Leader: c.leader,
      Personality: c.personality.style,
      '기본 관계': c.personality.base,
      '군사 우선도': c.personality.military,
      '확장 우선도': c.personality.expansion,
      '기반시설 우선도': c.personality.infrastructure,
      ...Object.fromEntries(
        Object.entries(c.eraBonuses).map(([era, bonus]) => [title(era), bonus]),
      ),
      Cities: c.cityNames.join(', '),
    }),
    links: [group('시작 기술', c.startingTechs.map(techKey)), group('시작 불가사의', wonders.map(wonderKey))],
  });
}

export const unlocks = new Map<string, string[]>();
/** A government'의 삽화 또는 해당 제도's while the government has none of its own. */
export const governmentArt = (g: { id: string; art?: string }) => g.art ? '/assets/' + g.art : art('techs', GOVERNMENTS.find(x => x.id === g.id)!.civic);
export const governmentBenefit = (g: Pick<typeof GOVERNMENTS[number], 'amount' | 'yieldType' | 'penaltyType' | 'penalty'>) =>
  '+' + g.amount + ' ' + g.yieldType + ', −' + g.penalty + ' ' + g.penaltyType + ' (도시당 매 턴)';
for (const g of GOVERNMENTS) {
  const use = g.yieldType === 'gold' ? '추가 수입으로 건물 유지비를 충당하고 교역비를 치르거나 생산을 앞당기세요.' :
    g.yieldType === 'science' ? '다음 발견을 앞당기고 싶을 때 선택하세요.' : g.yieldType === 'culture' ? '국경을 넓히고 위인을 더 빨리 얻고 싶을 때 선택하세요.' :
    '여러 도시가 유닛을 생산하거나 건물을 지을 때 선택하세요.';
  add({ key: articleKey('unlocks/' + g.id), name: g.name, category: 'techs', kind: '정부 형태',
    image: governmentArt(g),
    description: '채택 효과: ' + g.name + ' — 도시마다 추가: ' + g.amount + ' ' + g.yieldType + ' /턴, 비용: ' + g.penalty + ' ' + g.penaltyType + ' (도시당). ' + use +
      (g.perk ? ' ' + perkSummary(g.perk, g.yieldType) : ''),
    sections: [['채택 방법', '연구: ' + TECHS_BY_ID[g.civic]!.name + ' — 이 정부를 엽니다. 선택지가 뜨면 채택을 고르거나, 기술 트리의 정부에서 나중에 결정하세요. 전환 시 이득과 비용이 모두 바뀝니다.']],
    facts: facts({ '채택 중': governmentBenefit(g) }), links: [group('필요 연구', [techKey(g.civic)])],
  });
}
for (const [id, name, tech] of [['engineering','강변 도로 교역','engineering'], ['rail_network','철도망','railroads']] as const) {
  const discovery = TECH_LIST.find(t => t.id === tech)!;
  add({ key: 'unlocks/' + id, name, kind: 'Infrastructure', category: 'techs', image: art('techs', discovery.id),
    description: discovery.description, facts: [], links: [group('필요 기술', [techKey(discovery.id)]), group('야전 안내', ['mechanics/roads'])] });
}
add({ key: 'unlocks/earthworks', name: 'Earthworks', kind: 'Infrastructure', category: 'techs',
  image: art('techs', EARTHWORKS_TECH.id),
  description: '도시에서 개선을 열고 토목 측량을 선택하세요. 소유 토지를 골라 산출을 미리 보고 영구 변경에 자금을 대세요. 정지 작업은 개선을 없애고 도로·강·자원 매장지는 보존합니다.',
  facts: EARTHWORKS_TECH.earthworks!.map(work => [TERRAIN_BY_ID[work.from]!.name + ' → ' + TERRAIN_BY_ID[work.to]!.name, work.gold + ' 금']),
  links: [group('필요 기술', [techKey(EARTHWORKS_TECH.id)]), group('Terrain', ['terrain/mountain', 'terrain/hills', 'terrain/plains'])] });
add({ key: 'unlocks/ocean_voyages', name: '깊은 대양 항해', kind: 'Movement', category: 'techs',
  image: unitPortrait('galley'), description: '천문 항해술은 기존 갤리선이 깊은 대양을 건너게 합니다. 알파벳 이후 갤리선을 건조하고 문자와 천문 항해술을 연구한 뒤 이동으로 깊은 바다를 건너세요. 병력이나 정착민을 태우려면 옆에 대고 항해 전에 화물칸을 열어 적재하세요.',
  facts: [], links: [group('필요 기술', [techKey('celestial_navigation')]),group('Transport', ['units/galley','mechanics/transport'])] });
add({ key: 'unlocks/coastal_embarkation', name: '연안 승선', kind: 'Movement', category: 'techs',
  image: art('techs', 'navigation'), description: '아무 육상 유닛이나 해안 타일로 옮겨 작은 배를 띄우세요. 승선과 상륙은 그 턴의 나머지를 씁니다. 승선한 유닛은 스스로를 지킬 수 있습니다. 대양을 건너려면 갤리선·카라벨선·수송선에 태우세요.',
  facts: [], links: [group('야전 안내', ['mechanics/transport']), group('필요 기술', [techKey('navigation')])] });
for (const t of TECH_LIST) {
  const civicKey = techKey(t.id);
  const government = entries.get(civicKey);
  const keys = new Set<string>();
  for (const id of t.unlocks) {
    const key = ['units/', 'buildings/', 'resources/', 'unlocks/']
      .map((prefix) => articleKey(prefix + id))
      .find((k) => entries.has(k));
    if (!key) throw new Error('대백과 항목 없음: ' + t.name + ' 해금: ' + id);
    keys.add(key);
  }
  for (const b of BUILDING_LIST) if (b.unlockTech === t.id) keys.add('buildings/' + b.id);
  for (const u of units) if (u.unlockTech === t.id) keys.add('units/' + u.id);
  for (const r of RESOURCE_LIST) if (r.revealTech === t.id) keys.add('resources/' + r.id);
  unlocks.set(t.id, [...keys]);
  add({
    key: civicKey,
    category: 'techs',
    name: t.name,
    kind: eras[t.era - 1] + ' ' + t.kind + (government ? ' 및 정부' : ''),
    image: government?.image ?? art('techs', t.id),
    description: t.description,
    sections: [['연구 시점', t.purpose], ...(t.insight ? [['연구 통찰', t.insight.hint + ' — 절약: ' + t.insight.percent + '% (현재 과학 비용).'] as [string, string]] : []), ...(government ? [['정부 혜택', government.description] as [string, string], ...(government.sections ?? [])] : [])],
    facts: facts({ '기초 과학 비용': t.cost }),
    links: [
      group('Prerequisites', t.prerequisites.map(techKey)),
      group('해금', [...keys].filter(key => key !== civicKey)),
      group(
        '후속 기술',
        TECH_LIST.filter((next) => next.prerequisites.includes(t.id)).map((next) =>
          techKey(next.id),
        ),
      ),
    ],
  });
}

for (const guide of mechanicsGuides) {
  for (const key of guide.related) {
    const entry = entries.get(key)!;
    if (entry.category === 'mechanics') continue;
    let guides = entry.links.find((g) => g.label === categories.mechanics);
    if (!guides) {
      guides = group(categories.mechanics, []);
      entry.links.push(guides);
    }
    guides.keys.push('mechanics/' + guide.id);
  }
}
