import { openScenarioAtlas } from './scenarioAtlas.js';
import { createScenarioGame, createSoloCampaign, DEFAULT_STARTING_FORCES, type GameState } from '@meridian/sim-core';
import { listSaves, loadCampaign, newSlot, saveGameState, type CampaignSave, type SaveInfo } from '../storage/saveStore.js';
import { openSaveLibrary } from './saveLibrary.js';
import { openingHistory } from './eventHistory.js';
import type { CodexModal } from './CodexModal.js';
import type { NewGameModal } from './NewGameModal.js';
import { bindSharedTable, type SharedSession } from './sharedTable.js';

type Campaign = CampaignSave & {campaignId:string; autosaveReady:boolean; isNew:boolean; shared?:SharedSession};
export async function chooseCampaign(setup: NewGameModal, codex: CodexModal, resumeId?: string): Promise<Campaign> {
  const choices = document.getElementById('campaign-choices')!;
  const status = document.getElementById('start-status')!;
  const resume = document.querySelector<HTMLButtonElement>('#start-continue')!;
  const guidedStart = document.querySelector<HTMLButtonElement>('#start-guided')!;
  let latest: SaveInfo | undefined;
  async function refresh() {
    try {
      latest = (await listSaves()).find(s => s.id === s.campaignId && s.turn > 0);
      resume.hidden = !latest;
      guidedStart.hidden = !!latest;
      if (latest) resume.querySelector('small')!.textContent = (latest.scenarioName ?? latest.civilization) + ' · 턴 ' + latest.turn;
      status.textContent = '';
    } catch { status.textContent = '저장된 게임을 사용할 수 없습니다. 새 캠페인은 시작할 수 있습니다.'; }
  }
  await refresh();
  if (resumeId) {
    try {
      const saved = await loadCampaign(resumeId);
      if (!saved) throw new Error('캠페인 없음');
      status.dataset.opening = '';
      status.textContent = '도감 여는 중…';
      return {...saved, campaignId:resumeId, autosaveReady:true, isNew:false};
    } catch {
      status.textContent = '저장된 캠페인을 다시 열 수 없습니다. 불러오기를 선택해 돌아가세요.';
    }
  }
  choices.inert = false;
  return new Promise<Campaign>(resolve => {
    bindSharedTable(game=>{
      choices.inert=true;
      resolve({...game,campaignId:'shared',autosaveReady:true,isNew:false});
    });
    const enter = (game: CampaignSave, campaignId: string, autosaveReady = true, isNew = false) => {
      choices.inert = true;
      status.dataset.opening = '';
      status.textContent = '도감 여는 중…';
      resolve({...game, campaignId, autosaveReady, isNew});
    };
    resume.onclick = async () => {
      if (!latest) return;
      choices.inert = true;
      try {
        const game = await loadCampaign(latest.id);
        if (!game) throw new Error('저장 파일 없음');
        enter(game, latest.campaignId);
      } catch {
        await refresh();
        choices.inert = false;
        status.textContent = '이 캠페인을 열 수 없습니다. 불러오기에서 다른 저장을 고르세요.';
      }
    };
    document.getElementById('start-manual')!.onclick = async () => {
      const {choice} = await openSaveLibrary('load');
      choices.inert = true;
      if (choice) {
        const {info, game} = choice;
        // Continue reopens the chosen position, even when switching campaigns from the title.
        const ready = await saveGameState(info.campaignId, game.state, game.history, game.tutorial)
          .then(() => true, () => false);
        enter(game, info.campaignId, ready);
        return;
      }
      await refresh();
      choices.inert = false;
    };
    document.getElementById('start-codex')!.onclick = () => codex.open();
    const start = async (state:GameState, tutorial?: string) => {
      choices.inert = true;
      status.textContent = '세계 지도 그리는 중…';
      const history = openingHistory(state);
      const id = newSlot('campaign');
      const ready = await saveGameState(id, state, history, tutorial).then(() => true, () => false);
      enter({state, history, tutorial}, id, ready, true);
    };
    guidedStart.onclick = () => {
      const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
      return start(createSoloCampaign(seed, 36, 36, 4, 'rome', 'Settler', { worldType: 'Continents', startingForces: DEFAULT_STARTING_FORCES }), 'first:');
    };
    document.getElementById('start-scenarios')!.onclick = () => openScenarioAtlas({start:id => start(createScenarioGame(id))});
    document.getElementById('start-new')!.onclick = () => setup.open(s => start(createSoloCampaign(
      s.seed, s.width, s.height, s.opponents + 1, s.player, s.difficulty,
      {worldType:s.worldType, startingForces:s.startingForces}), s.guided ? 'welcome' : undefined), !latest);
  });
}
