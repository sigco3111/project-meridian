import { CartographyDropdown } from './CartographyDropdown.js';
import { CAMPAIGN_MAP_SIZES, CIV_LIST, CIVS_BY_ID, DIFFICULTIES } from '@meridian/content';
import { DEFAULT_STARTING_FORCES, type CampaignOptions, type Difficulty, type StartingForces, type WorldType } from '@meridian/sim-core';
import { eraBonus, eras } from './codexEntries.js';

export interface CampaignSettings extends CampaignOptions {
  player: string;
  width: number;
  height: number;
  opponents: number;
  difficulty: Difficulty;
  seed: number;
  guided: boolean;
}
const worlds: Record<WorldType, string> = {
  Continents: '탁 트인 대양으로 나뉜 두 개의 큰 대륙.',
  Pangaea: '모든 문명이 함께 쓰는 하나의 거대한 대륙.',
  Archipelago: '바다로 이어진 여섯 개의 주요 섬.',
  Frontier: '시작 지역 주변으로 넓은 땅이 펼쳐집니다.',
};
const openings: Record<StartingForces, string> = {
  Escorted: '정착민으로 수도를 세우세요. 전사는 첫 턴부터 탐험하거나 수도를 지킬 수 있습니다.',
  Settler: '정착민 한 명으로 시작합니다. 수도를 세울 곳을 고르세요.',
  Established: '수도, 전사 3명, 정착민 1명으로 시작합니다.',
};
const rollSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!;
const DIFF_KO: Record<string, string> = {Settler:'정착민', Chieftain:'족장', Warlord:'군벌', Prince:'왕자', King:'왕', Emperor:'황제', Immortal:'불멸자', Deity:'신'};
const leaderPortrait = (id: string) => '/assets/diplomacy/' + id + '.webp';

export class NewGameModal {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#campaign-setup')!;
  private readonly player = this.dialog.querySelector<CartographyDropdown>('#setup-player')!;
  private start?: (settings: CampaignSettings) => void;
  constructor() {
    const form = this.dialog.querySelector('form')!;
    const chart = form.querySelector<HTMLElement>('.setup-chart')!;
    const narrow = matchMedia('(max-width: 600px)');
    const placeWorldPreview = () => {
      if (narrow.matches) form.querySelector('.setup-pair')!.after(chart);
      else form.querySelector('.setup-reference')!.append(chart);
    };
    placeWorldPreview();
    narrow.addEventListener('change', placeWorldPreview);
    const seed = form.querySelector<HTMLInputElement>('[name=seed]')!;
    this.player.configure(
      'Civilization',
      [['', '문명 선택'], ...CIV_LIST.map((civ) => [civ.id, civ.name, leaderPortrait(civ.id)] as const)],
    );
    const size = form.querySelector<CartographyDropdown>('#setup-size')!.configure(
      '지도 크기',
      Object.entries(CAMPAIGN_MAP_SIZES).map(([name, side]) => [name, name + ' · ' + side + ' × ' + side]),
      'Standard',
    );
    const world = form.querySelector<CartographyDropdown>('#setup-world')!.configure(
      '세계 유형', Object.keys(worlds).map(name => [name, name]), 'Continents',
    );
    const forces = form.querySelector<CartographyDropdown>('#setup-forces')!.configure(
      '시작 병력', [['Escorted', '정착민과 전사'], ['Settler', '정착민 단독'], ['Established', '이미 세워진 수도']],
      DEFAULT_STARTING_FORCES,
    );
    const opponents = form.querySelector<CartographyDropdown>('#setup-opponents')!.configure(
      'AI 상대',
      ['1', '2', '3', '4', '5'].map((n) => [n, n]),
      '5',
    );
    const difficulty = form.querySelector<CartographyDropdown>('#setup-difficulty')!.configure(
      '난이도',
      Object.keys(DIFFICULTIES).map((d) => [d, DIFF_KO[d] ?? d]),
      'Prince',
    );
    difficulty.trigger.setAttribute('aria-describedby', 'difficulty-help');
    world.trigger.setAttribute('aria-describedby', 'world-help');
    forces.trigger.setAttribute('aria-describedby', 'forces-help');
    const describe = () => {
      const level = DIFFICULTIES[difficulty.value as Difficulty];
      const opening = level.cityYield ? ', +' + level.cityYield + ' 도시당 과학과 생산' : '';
      form.querySelector('#difficulty-help')!.textContent = level.beneficiary !== 'none'
        ? (level.beneficiary === 'player' ? '당신이 받는 보너스: ' : '각 라이벌이 받는 보너스: ') +
          level.startingGold + ' 추가 시작 금' + opening + ', +' + level.yieldPercent +
          '% 도시 생산·과학·금, 그리고 +' + level.strengthPercent + '% 유닛 전투력.'
        : '당신과 라이벌은 동등한 조건에서 시작합니다.';
      form.querySelector('#forces-help')!.textContent = openings[forces.value as StartingForces];
      form.querySelector('#world-help')!.textContent = worlds[world.value as WorldType];
      form.querySelector<HTMLImageElement>('.world-plate')!.src = '/assets/worlds/' + world.value.toLowerCase() + '.webp';
    };
    difficulty.onchange = world.onchange = forces.onchange = describe;
    describe();
    this.player.onchange = () => this.preview();
    this.dialog.querySelector<HTMLButtonElement>('[data-roll]')!.onclick = () => {
      seed.value = String(rollSeed());
      seed.dispatchEvent(new Event('input', {bubbles:true}));
      seed.focus();
    };
    this.dialog.querySelector<HTMLButtonElement>('[data-close]')!.onclick = () =>
      this.dialog.close();
    for (const label of this.dialog.querySelectorAll<HTMLElement>('.setup-label[data-dropdown]')) {
      label.onclick = () => this.dialog.querySelector<CartographyDropdown>('#' + label.dataset.dropdown)?.trigger.click();
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      if (!this.player.value) { this.player.trigger.focus(); return; }
      const side = CAMPAIGN_MAP_SIZES[size.value as keyof typeof CAMPAIGN_MAP_SIZES];
      this.dialog.close();
      this.start?.({
        guided: form.querySelector<HTMLInputElement>('#setup-tutorial')!.checked,
        player: this.player.value, width: side, height: side, opponents: Number(opponents.value),
        startingForces: forces.value as StartingForces, worldType: world.value as WorldType,
        difficulty: difficulty.value as Difficulty, seed: seed.value === '' ? rollSeed() : seed.valueAsNumber,
      });
    };
  }
  open(start: (settings: CampaignSettings) => void, defaultGuided = false) {
    this.start = start;
    this.player.value = '';
    this.dialog.querySelector<HTMLInputElement>('#setup-tutorial')!.checked = defaultGuided;
    this.preview();
    this.dialog.showModal();
    this.player.trigger.focus();
  }
  private preview() {
    const civ = CIVS_BY_ID[this.player.value];
    this.dialog.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled = !civ;
    const hint = this.dialog.querySelector<HTMLElement>('#setup-hint');
    if (hint) hint.textContent = civ ? '' : '시작하려면 문명을 선택하세요.';
    this.dialog.querySelector<HTMLElement>('.setup-preview')!.hidden = !civ;
    if (!civ) return;
    this.dialog.querySelector<HTMLImageElement>('.civ-portrait')!.src = leaderPortrait(civ.id);
    this.dialog.querySelector('.civ-name')!.textContent = civ.name;
    this.dialog.querySelector('.civ-leader')!.textContent = civ.leader;
    this.dialog.querySelector('.civ-trait')!.textContent = civ.alwaysOnTrait.name;
    this.dialog.querySelector('.civ-description')!.textContent = civ.alwaysOnTrait.description;
    const list = this.dialog.querySelector('dl')!;
    list.replaceChildren();
    for (const era of eras) {
      const term = document.createElement('dt'),
        value = document.createElement('dd');
      term.textContent = era;
      value.textContent = eraBonus(civ, era);
      list.append(term, value);
    }
  }
}
