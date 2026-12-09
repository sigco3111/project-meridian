import { CIVS_BY_ID, ESPIONAGE as rules } from '@meridian/content';
import { knowsCity, SPY_MISSIONS, spyPreview, type Civilization, type GameCommand, type GameState, type SimEvent, type SpyMission } from '@meridian/sim-core';

const operations: Record<SpyMission, { name: string; icon: string; effect: (n: number) => string }> = {
  payroll: { name: '급여 가로채기', icon: 'ui/yields/trade.webp', effect: n => '가로채기: ' + n + ' 금 (이 도시 수입을 당신의 금고로)' },
  research: { name: '연구 복제', icon: 'diplomacy/survey-charts.webp', effect: n => '추가: ' + n + ' 과학 (당신의 발견에)' },
  sabotage: { name: '작업장 교란', icon: 'ui/yields/production.webp', effect: n => '제거: ' + n + ' 투입된 생산' },
};

type Report = Extract<SimEvent, { type: 'SPY_RESOLVED' }>;
export function spyReport(state: GameState, event: Report, viewer: string) {
  const city = state.cities[event.cityId]!.name;
  if (viewer === event.civId) {
    if (!event.success) return '간첩이 붙잡혔습니다: ' + city + '. 그 궁정은 원한을 품습니다. 기간 ' + rules.grievanceTurns + '턴.';
    const result = { payroll: '회수: ' + event.amount + ' 금', research: '복제: ' + event.amount + ' 과학',
      sabotage: '제거됨: ' + event.amount + ' 생산' };
    return result[event.mission] + ' — 도시: ' + city + '.';
  }
  if (viewer !== event.rivalId) return '';
  if (!event.success) {
    const actor = state.civs.find(c => c.id === event.civId)!;
    return '감시망 위치: ' + city + ' — 붙잡은 간첩의 출신: ' + CIVS_BY_ID[actor.templateId]!.name + '.';
  }
  const loss = { payroll: event.amount + ' 금이 사라졌습니다.', research: '외국 첩자가 당신의 기록 보관소에서 연구를 베껴 갔습니다.',
    sabotage: '작업장 파괴로 잃은 생산: ' + event.amount + ' production.' };
  return city + ' · ' + loss[event.mission];
}

export function renderEspionage(state: GameState, human: Civilization, rival: Civilization,
  dispatch: (order: GameCommand) => SimEvent[] | undefined) {
  const cities = Object.values(state.cities).filter(c => c.ownerCivId === rival.id && knowsCity(human, c, state.map.width))
    .sort((a,b) => Number(b.isCapital) - Number(a.isCapital) || a.name.localeCompare(b.name));
  const choices = document.getElementById('spy-cities')!;
  const actions = document.getElementById('spy-orders')!;
  const brief = document.getElementById('spy-brief')!;
  const report = document.getElementById('spy-report')!;
  const choose = (id?: string) => {
    const city = cities.find(c => c.id === id) ?? cities[0];
    choices.dataset.city = city?.id ?? '';
    choices.replaceChildren();
    actions.replaceChildren();
    brief.textContent = '';
    if (!human.unlockedTechs.includes(rules.unlockTech)) { brief.textContent = '간첩을 모집하려면 문자를 연구하세요.'; return; }
    if (!city) { brief.textContent = '작전을 계획하려면 지도에서 이 궁정의 도시를 찾으세요.'; return; }
    for (const target of cities) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'hud-btn';
      button.textContent = target.name;
      button.setAttribute('aria-pressed', String(target === city));
      button.onclick = () => { report.textContent = ''; choose(target.id); choices.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus(); };
      choices.append(button);
    }
    const orders = SPY_MISSIONS.map(mission => {
      const order = { type: 'SPY_MISSION' as const, civId: human.id, rivalId: rival.id, cityId: city.id, mission };
      return { order, preview: spyPreview(state, order) };
    });
    const reason = orders[0]!.preview.reason;
    if (reason && orders.every(o => o.preview.reason === reason)) { brief.textContent = reason; return; }
    const odds = orders.find(o => !o.preview.reason)?.preview.odds;
    brief.textContent = odds === undefined ? '이번 턴에는 이곳에서 가능한 작전이 없습니다.' : rules.fee + ' 금 /시도 · 성공률 ' + odds + '%' +
      (city.buildings.includes(rules.defenseBuilding) ? ' (법원이 감시 중일 때).' : '.') +
      ' 붙잡히면 호감 감소: ' + rules.grievance + ' — 기간 ' + rules.grievanceTurns + '턴. 첩보 기관은 행동 주기: ' + rules.recoveryTurns + '턴.';
    for (const { order, preview } of orders) {
      const op = operations[order.mission];
      const row = document.createElement('div'), btn = document.createElement('button'), detail = document.createElement('small');
      btn.type = 'button'; btn.className = 'hud-btn'; btn.disabled = !!preview.reason;
      const icon = document.createElement('img'); icon.alt = ''; icon.src = '/assets/' + op.icon;
      btn.append(icon, op.name);
      detail.id = 'spy-' + order.mission + '-effect';
      detail.textContent = preview.reason || op.effect(preview.amount) + '.';
      btn.setAttribute('aria-describedby', detail.id);
      btn.onclick = () => {
        const events = dispatch(order);
        const result = events?.find(e => e.type === 'SPY_RESOLVED');
        report.textContent = result ? spyReport(state, result, human.id) :
          events?.find(e => e.type === 'COMMAND_REJECTED')?.reason ?? '자신의 턴을 기다리세요.';
        report.focus({ preventScroll: true });
      };
      row.append(btn, detail); actions.append(row);
    }
  };
  choose(choices.dataset.city);
}
