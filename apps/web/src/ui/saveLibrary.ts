import {
  civilizationName, deleteSave, importSaveFile, listSaves, loadCampaign, newSlot,
  saveFile, saveGameState, type CampaignSave, type SaveInfo,
} from '../storage/saveStore.js';

export type LibraryChoice = { info: SaveInfo; game: CampaignSave };

export function openSaveLibrary(mode: 'save' | 'load', campaignId?: string, current?: CampaignSave) {
  const dialog = document.querySelector<HTMLDialogElement>('#save-library')!;
  const body = dialog.querySelector<HTMLElement>('.folio-body')!;
  const form = dialog.querySelector<HTMLFormElement>('#new-save')!;
  const input = dialog.querySelector<HTMLInputElement>('#save-name')!;
  const list = dialog.querySelector<HTMLUListElement>('#save-list')!;
  const message = dialog.querySelector<HTMLElement>('#save-message')!;
  const file = dialog.querySelector<HTMLInputElement>('#save-file')!;
  let choice: LibraryChoice | undefined;
  let saved = false;
  const saving = mode === 'save' && !!current;
  dialog.querySelector('h2')!.textContent = saving ? '게임 저장' : '게임 불러오기';
  form.hidden = !saving;
  input.value = current ? civilizationName(current.state) + ' · 턴 ' + current.state.turn : '';
  input.oninput = () => input.setCustomValidity('');
  input.setCustomValidity('');
  list.replaceChildren();
  message.textContent = '';
  const close = dialog.querySelector<HTMLButtonElement>('[data-close]')!;
  close.onclick = () => dialog.close();

  // Keep the dialog open while IndexedDB commits, including on slow or full storage.
  async function run(action: () => Promise<void>, failure: string) {
    if (body.inert) return;
    body.inert = true;
    message.textContent = '';
    try { await action(); }
    catch { message.textContent = failure; }
    finally { body.inert = false; }
  }

  function button(text: string, action: () => void, className = 'hud-btn') {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = className;
    el.textContent = text;
    el.onclick = action;
    return el;
  }

  async function write(id: string, name: string, previous?: SaveInfo) {
    await saveGameState(id, current!.state, current!.history, current!.tutorial, campaignId, name, previous);
    saved = true;
    dialog.close();
  }

  async function refresh() {
    const entries = (await listSaves()).filter(s => !saving || s.campaignId !== s.id);
    list.replaceChildren();
    for (const info of entries) {
      const auto = info.id === info.campaignId;
      const row = document.createElement('li');
      row.className = 'save-row';
      row.dataset.kind = auto ? 'auto' : 'manual';
      const details = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = info.name;
      const meta = document.createElement('small');
      meta.textContent = [auto ? (info.id === campaignId ? '현재 자동 저장' : '자동 저장') : '수동',
        info.civilization, info.turn ? '턴 ' + info.turn : '읽기 불가', auto && info.seed !== undefined ? '시드 ' + info.seed : '',
        info.updated ? new Date(info.updated).toLocaleString(undefined, {dateStyle:'short', timeStyle:'short'}) : '']
        .filter(Boolean).join(' · ');
      details.append(name, meta);
      const actions = document.createElement('div');
      actions.className = 'save-actions';
      function confirm(label: string, perform: () => Promise<void>) {
        const yes = button(label, () => void run(perform, '이 저장을 갱신할 수 없습니다. 목록을 다시 열고 시도하세요.'));
        const cancel = button('취소', () => { row.replaceChildren(details, actions); actions.querySelector('button')?.focus(); });
        row.replaceChildren(details, yes, cancel);
        cancel.focus();
      }
      const load = async () => {
        const game = await loadCampaign(info.id);
        if (!game) throw new Error('저장 파일 없음');
        return game;
      };
      actions.append(saving
        ? button('덮어쓰기', () => confirm('덮어쓰기 확인', () => write(info.id, info.name, info)))
        : button('불러오기', () => void run(async () => {
          choice = {info, game: await load()};
          dialog.close();
        }, '이 저장을 읽을 수 없습니다. 다른 것을 고르세요.')));
      if (!saving) actions.append(button('내보내기', () => void run(async () => {
        const url = URL.createObjectURL(saveFile(info, await load()));
        const link = document.createElement('a');
        link.href = url;
        link.download = (info.name.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 80) || 'campaign') + '.meridian.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }, '이 저장을 내보낼 수 없습니다.'), 'save-tool'));
      if (info.id !== campaignId) actions.append(button('삭제', () => confirm('삭제 확인', async () => {
        await deleteSave(info);
        await refresh();
        message.textContent = '저장이 삭제되었습니다.';
        close.focus();
      }), 'save-tool'));
      row.append(details, actions);
      list.append(row);
    }
    if (!entries.length) message.textContent = saving ? '수동 저장이 아직 없습니다.' : '저장된 게임이 아직 없습니다.';
  }

  form.onsubmit = event => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) { input.setCustomValidity('저장 이름을 입력하세요.'); input.reportValidity(); return; }
    void run(() => write(newSlot('save'), name), '저장에 실패했습니다. 저장 공간을 확인하고 다시 시도하세요.');
  };
  dialog.querySelector<HTMLButtonElement>('#save-import')!.onclick = () => file.click();
  file.onchange = () => {
    const selected = file.files?.[0];
    file.value = '';
    if (selected) void run(async () => {
      await importSaveFile(selected);
      await refresh();
      message.textContent = '저장을 가져왔습니다.';
    }, '이 파일을 가져올 수 없습니다. 프로젝트 메리디안 저장 파일을 고르세요.');
  };
  dialog.oncancel = e => { if (body.inert) e.preventDefault(); };
  const result = new Promise<{choice?: LibraryChoice; saved: boolean}>(resolve => {
    dialog.addEventListener('close', () => resolve({choice, saved}), {once:true});
  });
  dialog.showModal();
  void run(refresh, '저장된 게임을 읽을 수 없습니다. 로컬 저장소를 확인하세요.').then(() => {
    if (saving) { input.focus(); input.select(); }
    else (list.querySelector('button') ?? close).focus();
  });
  return result;
}
