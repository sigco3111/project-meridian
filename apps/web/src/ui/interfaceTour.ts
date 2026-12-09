const sections = [
  { id: 'overview', title: '제국 한눈에 보기', targets: '.turn-counter, .topbar-stat, #current-research',
    text: '상단 바는 턴과 연도, 금, 턴당 과학 수입을 보여 줍니다. 연구 패널을 선택해 발견을 고르세요.' },
  { id: 'map', title: '세계 지도', targets: '#app canvas',
    text: '마름모 하나가 타일입니다. 조사하면 지형과 산출을 보고, 유닛을 선택해 명령하고, 도시 리본을 선택해 관리합니다. 드래그로 이동, 핀치나 스크롤로 확대·축소합니다.' },
  { id: 'unit', title: '선택한 유닛', targets: '#unit-bar',
    text: '선택한 유닛의 이름·체력·이동력을 확인하세요. 이름 아래 버튼으로 명령을 내립니다.' },
  { id: 'minimap', title: '미니맵과 지도 레이어', targets: '.minimap-dock',
    text: '미니맵은 도시나 먼 군대로 돌아가는 길을 찾게 도와줍니다. 위의 버튼으로 격자·타일 산출·자원·지도 효과를 켜고 끕니다.' },
  { id: 'reference', title: '조언과 참고', targets: '#btn-advisors, #btn-victory, #btn-diplomacy, #btn-codex',
    text: '조언자가 다음 할 일을 제안합니다. 승리는 목표를 추적하고, 외교는 다른 지도자와의 대화를 열며, 대백과는 규칙을 설명합니다.' },
  { id: 'history', title: '사건 기록', targets: '#btn-history',
    text: '연대기를 열어 전투 결과·발견·도시 보고를 다시 읽으세요. 보고는 턴과 연도별로 묶입니다.' },
  { id: 'turn', title: '다음 행동', targets: '#btn-end-turn',
    text: '그림과 라벨을 따라 당신이 필요한 도시·발견·유닛으로 가세요. 명령을 모두 끝내면 모래시계로 턴을 끝낼 수 있습니다. 명령을 선택해 목록을 검토하거나 일찍 끝내세요.' },
];

export async function showInterfaceTour(start: string, save: (progress: string) => Promise<void>) {
  const dialog = document.querySelector<HTMLDialogElement>('#interface-tour')!;
  const card = dialog.querySelector<HTMLElement>('.tour-card')!;
  const outline = dialog.querySelector<HTMLElement>('.tour-outline')!;
  const next = dialog.querySelector<HTMLButtonElement>('#tour-next')!;
  const back = dialog.querySelector<HTMLButtonElement>('#tour-back')!;
  const skip = dialog.querySelector<HTMLButtonElement>('#tour-skip')!;
  const description = dialog.querySelector<HTMLElement>('#tour-description')!;
  // Established and custom starting positions may have no unit to inspect.
  const steps = sections.filter(s => s.id !== 'unit' || document.querySelector('#unit-bar')!.getClientRects().length);
  let index = Math.max(0, steps.findIndex(s => s.id === start));

  function position() {
    const step = steps[index]!;
    const rects = [...document.querySelectorAll<HTMLElement>(step.targets)].filter(el => el.getClientRects().length)
      .map(el => el.getBoundingClientRect());
    let text = step.text;
    if (step.id === 'reference' && !document.getElementById('scenario-tracker')!.hidden)
      text = '지도의 시나리오 추적기를 열어 목표와 첫 명령을 확인하세요. 조언자가 선택지를 설명하고, 외교가 대화를 열며, 대백과가 규칙을 설명합니다.';
    if (step.id === 'reference' && !rects.length) {
      rects.push(document.getElementById('btn-actions')!.getBoundingClientRect());
      text = '메뉴를 열어 이 도구들을 찾으세요. ' + text;
    }
    if (description.textContent !== text) description.textContent = text;
    const w = dialog.clientWidth, h = dialog.clientHeight;
    let x = Math.max(3, Math.min(...rects.map(r => r.left)) - 3);
    let y = Math.max(3, Math.min(...rects.map(r => r.top)) - 3);
    let right = Math.min(w - 3, Math.max(...rects.map(r => r.right)) + 3);
    let bottom = Math.min(h - 3, Math.max(...rects.map(r => r.bottom)) + 3);
    if (step.id === 'map') {
      const landscape = h <= 420 && w > h;
      x = w * (landscape ? .10 : .31); right = w * (landscape ? .35 : .69);
      y = h * .41; bottom = h * .59;
    }
    Object.assign(outline.style, { left: x + 'px', top: y + 'px', width: right - x + 'px', height: bottom - y + 'px' });
    card.style.removeProperty('max-height');
    const cw = card.offsetWidth, ch = card.offsetHeight, gap = 10;
    let left = (x + right - cw) / 2, top = (y + bottom - ch) / 2;
    if (bottom + ch + 2 * gap <= h) top = bottom + gap;
    else if (y >= ch + 2 * gap) top = y - ch - gap;
    else if (right + cw + 2 * gap <= w) left = right + gap;
    else if (x >= cw + 2 * gap) left = x - cw - gap;
    else {
      // On a short display keep the highlighted controls clear and let the note scroll.
      const above = y > h - bottom;
      card.style.maxHeight = Math.max(1, (above ? y : h - bottom) - 2 * gap) + 'px';
      top = above ? gap : bottom + gap;
    }
    card.style.left = Math.max(gap, Math.min(w - cw - gap, left)) + 'px';
    card.style.top = Math.max(gap, Math.min(h - card.offsetHeight - gap, top)) + 'px';
  }

  dialog.showModal();
  window.addEventListener('resize', position);
  try {
    while (index < steps.length) {
      const step = steps[index]!;
      dialog.dataset.section = step.id;
      dialog.querySelector('#tour-position')!.textContent = '지도 둘러보기 · ' + (index + 1) + ' / ' + steps.length;
      dialog.querySelector('#tour-title')!.textContent = step.title;
      next.textContent = index === steps.length - 1 ? '플레이 시작' : '다음';
      back.disabled = index === 0;
      position();
      const decision = new Promise<number>(resolve => {
        next.onclick = () => resolve(index + 1);
        back.onclick = () => resolve(index - 1);
        skip.onclick = () => resolve(steps.length);
        dialog.oncancel = e => { e.preventDefault(); resolve(steps.length); };
      });
      await save('tour:' + step.id);
      index = await decision;
      if (!index) next.focus();
    }
    await save('field:');
  } finally {
    window.removeEventListener('resize', position);
    dialog.close();
  }
}
