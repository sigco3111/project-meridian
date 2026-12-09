import { BALANCE, BUILDINGS_BY_ID, GOVERNMENTS, GOVERNMENTS_BY_ID, TECHS_BY_ID, type GovernmentPerk } from '@meridian/content';

const PATH_NAMES: Record<GovernmentPerk['path'], string> = {
  domination: 'Domination', tech: 'Spaceflight', economic: 'Economic', cultural: 'Cultural',
};

const nameOf = (id: string) => BUILDINGS_BY_ID[id]?.name ?? id;
const article = (word: string) => (/^[AEIOU]/.test(word) ? '' : '') + word;
const list = (names: string[]) => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' 및 ' + names.at(-1);

/** Plain-language effects of a government perk, read from the government data. */
export function perkBenefits(perk: GovernmentPerk, kind?: string): string[] {
  const lines: string[] = [];
  if (perk.tallCityBonus) lines.push('+' + perk.tallCityBonus + ' 추가 ' + (kind ?? 'yield') + ' — 도시: ' + BALANCE.governments.tallPopulation + '+ 인구');
  if (perk.goldPercent) lines.push('+' + perk.goldPercent + '% 모든 도시의 교역 금');
  if (perk.sciencePercent) lines.push('+' + perk.sciencePercent + '% 모든 도시의 과학');
  if (perk.unitDiscountPercent) lines.push('유닛 비용 ' + perk.unitDiscountPercent + '% 생산 절감');
  const discounts = Object.entries(perk.buildingDiscountPercent ?? {});
  for (const percent of new Set(discounts.map(([, p]) => p)))
    lines.push(list(discounts.filter(([, p]) => p === percent).map(([id]) => nameOf(id))) + ' 비용 ' + percent + '% 절감');
  for (const [id, turns] of Object.entries(perk.programRestReduction ?? {}))
    lines.push('' + nameOf(id) + '의 휴식: ' + turns + '턴 단축' + (turns === 1 ? '' : 's') + ' (공연 사이)');
  return lines;
}

export const perkPath = (perk: GovernmentPerk) => PATH_NAMES[perk.path];

/** One sentence naming the victory path a government suits and what its perk does. */
export function perkSummary(perk: GovernmentPerk, kind?: string): string {
  return '적합: ' + article(perkPath(perk)) + ' 승리: ' + perkBenefits(perk, kind).join('; ') + '.';
}

/** Tradition and reform status of the government in power, for the Technology Tree and the Victory screen. */
export function governmentStanding(state: { turn: number }, civ: { governmentId?: string; governmentSince?: number }): string {
  const government = civ.governmentId ? GOVERNMENTS_BY_ID[civ.governmentId] : undefined;
  if (!government || civ.governmentSince === undefined) return '';
  const { traditionTurns, traditionBonus, reformTurns } = BALANCE.governments;
  const held = state.turn - civ.governmentSince;
  const parts = [held >= traditionTurns ? '전통 +' + traditionBonus + ' ' + government.yieldType :
    '전통: ' + (traditionTurns - held) + '턴' + (traditionTurns - held === 1 ? '' : 's')];
  if (held < reformTurns) parts.push('개혁 정착: ' + (reformTurns - held) + '턴' + (reformTurns - held === 1 ? '' : 's'));
  return parts.join(' · ');
}

type Achievement = (typeof BALANCE)['culture']['achievements'][number];

/** What a cultural achievement asks for, from the balance data. */
export function achievementText(a: Achievement): string {
  if (a.kind === 'wondersInCity') return '보유: ' + a.count + '개 불가사의 (한 도시)';
  if (a.kind === 'festivals') return '보유: ' + nameOf('arts_festival') + ' ' + a.count + '회';
  return '건설: ' + article(nameOf(a.building!)) + ' — ' + a.count + '개 도시';
}

/** The newest government the civilization can adopt whose perk suits the path, or the first one it could research. */
export function suitedGovernment(civ: { unlockedTechs: string[] }, path: string) {
  const suited = GOVERNMENTS.filter(g => g.perk?.path === path);
  const open = suited.filter(g => civ.unlockedTechs.includes(g.civic)).sort((a, b) => b.era - a.era)[0];
  return { open, next: open ? undefined : suited.sort((a, b) => a.era - b.era)[0] };
}

/** One line for the Victory screen: whether the government in power speeds the path on view, and which one would. */
export function governmentLine(civ: { governmentId?: string; unlockedTechs: string[] }, path: string): string {
  const current = civ.governmentId ? GOVERNMENTS_BY_ID[civ.governmentId] : undefined;
  if (current?.perk?.path === path) return '정부 · ' + current.name + ' 이 경로를 가속: ' + perkBenefits(current.perk, current.yieldType).join('; ') + '.';
  const { open, next } = suitedGovernment(civ, path);
  if (open) return '정부 · ' + open.name + ' 채택 시 이 경로 가속: ' + perkBenefits(open.perk!, open.yieldType).join('; ') + '.';
  if (next) return '정부 · 연구: ' + TECHS_BY_ID[next.civic]!.name + ' — 해금: ' + next.name + ' (이 경로 가속).';
  return '';
}
