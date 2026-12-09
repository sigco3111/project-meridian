import { TECHS_BY_ID } from '@meridian/content';
import { canLaunch, CULTURAL_TARGET, hasWorldBank, researchCost, victoryStageReport, type Civilization, type GameState } from '@meridian/sim-core';
import { campaignPath, nextVictoryResearch, paths, pathStatus, type Path } from './victoryPaths.js';

type Stage = ReturnType<typeof victoryStageReport>[Path][number];
const keys = Object.keys(paths) as Path[];
const count = (n: number) => n.toLocaleString('en-US');
function progress(stage: Stage) {
  if (stage.earned) return '달성';
  if (stage.value >= stage.target) return '기록 준비 완료';
  if (stage.metric === 'cityShare' || stage.metric === 'standingPercent') return stage.value + '% / ' + stage.target + '%';
  return stage.target === 1 ? '미달성' : count(stage.value) + ' / ' + count(stage.target);
}

/** The stage's one-time reward, as the pinned goal mentions it. */
function rewardNote(stage: Stage) {
  const parts = [stage.reward?.gold ? '+' + stage.reward.gold + ' 금' : '', stage.reward?.science ? '+' + stage.reward.science + ' 과학' : ''].filter(Boolean);
  return parts.length ? ' 보상: ' + parts.join(', ') + '.' : '';
}

function currentGoal(stages: Stage[], path: Path, civ: Civilization, state: GameState) {
  if (state.conquestOnly || (path === 'tech' && (canLaunch(state, civ) || civ.arrivalTurn !== undefined)) ||
      (path === 'cultural' && civ.culturalMilestones >= CULTURAL_TARGET) ||
      (path === 'economic' && hasWorldBank(state, civ.id))) return;
  const stage = stages.find(s => !s.earned && s.value < s.target);
  if (!stage) return;
  const target = TECHS_BY_ID[stage.metric];
  if (target) {
    const id = nextVictoryResearch(civ, target.id);
    if (id) {
      const study = TECHS_BY_ID[id]!;
      const tally = civ.activeTechId === id ? ' · ' + count(civ.techProgress) + ' / ' + count(researchCost(civ, study, state)) + ' 과학' : '';
      return { stage, title: '연구: ' + study.name + tally, hint: id === target.id ? stage.hint + rewardNote(stage) :
        study.name + ' — 연구 경로상 가능, 목표: ' + target.name + '.' };
    }
  }
  return {stage, title: stage.label + (stage.target > 1 ? ' · ' + progress(stage) : ''), hint: stage.hint + rewardNote(stage)};
}

export class VictoryTracking {
  private readonly map = document.getElementById('pinned-victories')!;
  private readonly pin = document.querySelector<HTMLButtonElement>('#victory-pin')!;
  private readonly stages = document.querySelector<HTMLDetailsElement>('#victory-stages')!;
  private pinned = new Set<Path>();
  private storageKey = '';
  private selected: Path = 'domination';
  private state?: GameState;
  private report?: ReturnType<typeof victoryStageReport>;
  constructor(private campaignKey: () => string, open: (path: Path, source: HTMLButtonElement) => void) {
    for (const path of keys) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.trackedPath = path;
      button.className = 'hud-btn';
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', 'victory-screen');
      const stepsList = document.createElement('ul');
      stepsList.className = 'pinned-steps';
      button.append(document.createElement('strong'), document.createElement('span'), stepsList);
      button.querySelector('strong')!.textContent = paths[path].name;
      button.onclick = () => open(path, button);
      this.map.append(button);
    }
    this.pin.onclick = () => {
      if (this.pinned.has(this.selected)) this.pinned.delete(this.selected);
      else this.pinned.add(this.selected);
      try { localStorage.setItem(this.storageKey, JSON.stringify([...this.pinned])); } catch { /* Works for this session. */ }
      this.render(this.state!, this.selected);
    };
  }

  firstPin(): Path | undefined { return this.pinned.values().next().value; }

  render(state: GameState, selected?: Path) {
    const human = state.civs.find(c => c.isHuman)!;
    const storageKey = 'meridian.victory-pins.' + this.campaignKey() + '.' + human.id;
    if (this.storageKey !== storageKey) {
      this.storageKey = storageKey;
      this.pinned = new Set();
      try {
        const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
        if (Array.isArray(saved)) this.pinned = new Set(keys.filter(k => saved.includes(k)));
      } catch { /* New campaign or unavailable storage. */ }
    }
    if (this.state !== state) { this.state = state; this.report = undefined; }
    this.map.hidden = !!state.winner || !keys.some(k => this.pinned.has(k) && (!state.conquestOnly || k === 'domination'));
    if (!selected && this.map.hidden) return;
    const report = this.report ??= victoryStageReport(state, human);
    for (const button of this.map.querySelectorAll<HTMLButtonElement>('[data-tracked-path]')) {
      const key = button.dataset.trackedPath as Path;
      button.hidden = !this.pinned.has(key) || (!!state.conquestOnly && key !== 'domination');
      if (button.hidden) continue;
      const status = pathStatus(state, human, key);
      const caption = currentGoal(report[key], key, human, state)?.title ?? status.action;
      const label = button.querySelector('span')!;
      if (label.textContent !== caption) label.textContent = caption;
      const list = button.querySelector<HTMLUListElement>('.pinned-steps')!;
      list.replaceChildren(...status.steps.map(step => {
        const li = document.createElement('li');
        if (step.done) li.dataset.done = '';
        const item = document.createElement('em'), stat = document.createElement('b');
        item.textContent = step.label;
        stat.textContent = step.status;
        li.append(item, stat);
        return li;
      }));
    }
    if (!selected) return;
    this.selected = selected;
    for (const tab of document.querySelectorAll<HTMLButtonElement>('#victory-paths [data-path]')) {
      const pinned = this.pinned.has(tab.dataset.path as Path);
      tab.toggleAttribute('data-pinned', pinned);
      if (pinned) tab.setAttribute('aria-description','지도에 고정됨');
      else tab.removeAttribute('aria-description');
    }
    const stages = report[selected], goal = currentGoal(stages, selected, human, state);
    const pinned = this.pinned.has(selected);
    this.pin.setAttribute('aria-pressed', String(pinned));
    this.pin.setAttribute('aria-label', (pinned ? '고정 해제: ' : '고정: ') + paths[selected].name + (pinned ? ' (지도에서)' : ' (지도에)'));
    this.pin.querySelector('span')!.textContent = pinned ? '지도에 고정됨' : '지도에 고정';
    document.getElementById('victory-goal-label')!.textContent = goal ? '현재 목표' : '최종 목표';
    document.getElementById('victory-goal')!.textContent = goal?.title ?? campaignPath(state, selected).objective;
    document.getElementById('victory-goal-hint')!.textContent = goal?.hint ?? '';
    this.stages.querySelector('summary span')!.textContent = '캠페인 이정표 · ' + stages.filter(s => s.earned).length + ' / ' + stages.length + ' 달성';
    this.stages.querySelector('ol')!.replaceChildren(...stages.map(stage => {
      const row = document.createElement('li'), label = document.createElement('span'), status = document.createElement('strong');
      if (stage.earned) row.dataset.earned = '';
      if (stage === goal?.stage) row.setAttribute('aria-current','step');
      label.textContent = stage.label; status.textContent = progress(stage);
      row.append(label,status);
      return row;
    }));
  }

}
