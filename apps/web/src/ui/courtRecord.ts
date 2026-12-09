import { CIVS_BY_ID, RESOURCES_BY_ID } from '@meridian/content';
import { aimName, aimTerms } from './warTerms.js';
import type { Civilization, GameState, Relation } from '@meridian/sim-core';
import type { HistoryEntry } from './eventHistory.js';

const byId = (id: string) => document.getElementById(id)!;

// Earlier journals saved titles and participants before exchanges had their own marker.
function isExchange(entry: HistoryEntry, player: string, rival: string, nation: string) {
  if (!entry.civIds?.includes(player) || !entry.civIds.includes(rival)) return false;
  return entry.diplomatic || ['교역 협정 서명', '외교 선물', '사절단 접수',
    '우호: ' + nation, '동맹: ' + nation, '평화: ' + nation, '동맹: ' + nation + ' 해소됨',
    nation + '이(가) 공물 지급', nation + '이(가) 공물 거부', '공물 지급: ' + nation, '거절한 요구: ' + nation + '',
    '선전포고: ' + nation, nation + '이(가) 당신에게 선전포고', '규탄: ' + nation,
    nation + '이(가) 당신을 규탄'].includes(entry.title);
}

function exchange(entry: HistoryEntry) {
  const title = document.createElement('strong'), turn = document.createElement('small'), body = document.createElement('p');
  title.textContent = entry.title;
  turn.textContent = '턴 ' + entry.turn;
  body.textContent = entry.body;
  return [turn,title,body];
}

export function renderCourtRecord(pair: Relation, state: GameState, player: Civilization, rival: Civilization, history: HistoryEntry[]) {
  const turn = state.turn;
  const nation = CIVS_BY_ID[rival.templateId]!.name;
  const rows: HTMLElement[] = [];
  function add(name: string, detail: string) {
    const row = document.createElement('li'), title = document.createElement('strong'), note = document.createElement('span');
    title.textContent = name;
    note.textContent = detail;
    row.append(title,note);
    rows.push(row);
  }
  function duration(end: number) {
    const left = end - turn;
    return left + (left === 1 ? '턴 남음' : '턴 남음') + ' · 종료 턴 ' + end;
  }
  if (pair.status === 'alliance') add('Alliance', '상호방위 조약: 한쪽 궁정이 공격받으면 다른 쪽이 전쟁에 참전합니다. 양 궁정은 도시 위치를 공유합니다.');
  if (pair.status === 'war') {
    if (pair.warAim && pair.aggressor) {
      const beneficiary = pair.aggressor === player.id ? CIVS_BY_ID[player.templateId]!.name : nation;
      add('공표한 전쟁 목표 · ' + aimName(state,pair.warAim), aimTerms(state,pair.warAim,beneficiary,true));
    }
    const ours = pair.warScore?.[player.id] ?? 0, theirs = pair.warScore?.[rival.id] ?? 0;
    add('전쟁 점수', '당신 ' + ours + ' · ' + nation + ' ' + theirs + (pair.aggressor === player.id ? ' · 당신이 시작한 전쟁' :
      pair.aggressor === rival.id ? ' · ' + nation + '이(가) 시작한 전쟁' : '') + '. 이긴 전투와 점령한 도시가 평화 협상에 반영됩니다.');
  }
  else if ((pair.treaty || (pair.truceUntil ?? 0) > turn) && pair.status === 'peace') add('평화 조약', (pair.truceUntil ?? 0) > turn ? duration(pair.truceUntil!) + ' · 양 궁정이 도시 위치를 공유합니다.' : '양 궁정이 도시 위치를 공유합니다.');
  if ((pair.friendshipUntil ?? 0) > turn) add('선언된 우호', duration(pair.friendshipUntil!));
  if (pair.delegations?.includes(player.id)) add('당신의 사절단 상주: ' + nation, '전쟁 전까지 호감 +2 · 장부가 공개됩니다: ' + Math.floor(rival.gold).toLocaleString('en-US') + ' 금, 문화 이정표 ' + rival.culturalMilestones + '개');
  if (pair.delegations?.includes(rival.id)) add(nation + '의 사절단이 당신의 궁정에 상주', '전쟁 전까지 상주 · 그들이 당신의 금고와 이정표를 읽을 수 있어, 큰 비축이나 문화적 앞섬이 경계를 부를 수 있습니다');
  if ((pair.denouncedUntil ?? 0) > turn) add('Denunciation', duration(pair.denouncedUntil!));
  for (const deal of pair.deals.filter(d => d.expires > turn)) {
    const buying = deal.buyer === player.id;
    add((buying ? '수입 중: ' : '수출 중: ') + RESOURCES_BY_ID[deal.resource]!.name,
      (deal.gold ? deal.gold + ' 금 ' + (buying ? 'paid' : 'received') + ' · ' : '') + duration(deal.expires));
  }
  byId('dip-deals').replaceChildren(...rows);
  byId('dip-agreements').hidden = !rows.length;
  const records = history.filter(entry => isExchange(entry,player.id,rival.id,nation)).reverse();
  byId('dip-exchanges').hidden = !records.length;
  byId('dip-latest').replaceChildren(...(records[0] ? exchange(records[0]) : []));
  const earlier = byId('dip-earlier') as HTMLDetailsElement;
  earlier.hidden = records.length < 2;
  earlier.querySelector('summary')!.textContent = '이전 교환 (' + Math.max(0,records.length-1) + ')';
  const list = earlier.querySelector('ol')!;
  const fillEarlier = () => {
    if (!earlier.open) return;
    list.replaceChildren(...records.slice(1).map(entry => {
      const row = document.createElement('li'); row.append(...exchange(entry)); return row;
    }));
  };
  list.replaceChildren();
  earlier.ontoggle = fillEarlier;
  fillEarlier();
  byId('dip-ledger-title').querySelector('span')!.textContent = '궁정 기록 · ' + nation;
  byId('dip-ledger-empty').hidden = !!(rows.length || records.length);
  byId('dip-ledger-empty').textContent = '아직 합의나 교환이 없습니다: ' + nation + '';
}
