import { diplomaticMotive } from './diplomaticMotive.js';
import { aimMapButton, aimName, aimTerms, peaceReview } from './warTerms.js';
import { renderCourtRecord } from './courtRecord.js';
import type { HistoryEntry } from './eventHistory.js';
import { renderEspionage } from './espionage.js';
import { insightNote } from './insightNote.js';
import { BALANCE, CIVS_BY_ID } from '@meridian/content';
import {
  assessPeace, assessTribute, branchBlock, branchPrice, branchState, canOfferAlliance, closeBranchBlock, embargoBlock, hasWorldBank, isEmbargoed, offerBlock, peaceBlock, tributeAmount, courtActionBlock, DELEGATION_COST, isEliminated, isPlayerSeat, relation, relationshipFactors, sharesCityLocations, TRADE_DURATION, vetoUnBlock, warAimOptions,
  type Civilization, type CourtAction, type GameCommand, type GameState, type GridCoord, type SimEvent,
} from '@meridian/sim-core';
import { describeSide, renderDealTable } from './dealTable.js';
import { eras, ERA_KO } from './codexEntries.js';
import { courtStatus } from './unitAllegiance.js';
import './diplomacy.css';

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const signed = (n: number) => n > 0 ? '+' + n : String(n);
const portrait = (civ: Civilization) => '/assets/diplomacy/' + civ.templateId + '.webp';

export class DiplomacyScreen {
  private readonly dialog = byId<HTMLDialogElement>('diplomacy');
  private selected = '';
  private lastState?: GameState;
  private openedFromInbox = false;
  private locating = false;

  constructor(private readonly state: () => GameState, private readonly history: () => HistoryEntry[], private readonly dispatch: (cmd: GameCommand) => SimEvent[] | undefined,
    private readonly locate: (pos: GridCoord) => void) {
    byId('dip-close').onclick = () => this.dialog.close();
    this.dialog.onclick = e => { if (e.target === this.dialog) this.dialog.close(); };
    this.dialog.onclose = () => {
      const toggle = byId('btn-diplomacy');
      toggle.setAttribute('aria-expanded', 'false');
      const inbox = byId('btn-diplomacy-inbox');
      if (this.locating) document.querySelector<HTMLCanvasElement>('#app canvas')?.focus({preventScroll:true});
      else if (this.openedFromInbox && inbox.getClientRects().length) inbox.focus();
      else (toggle.getClientRects().length ? toggle : byId('btn-actions')).focus();
      this.locating = false;
      this.openedFromInbox = false;
    };
    byId('dip-view-record').onclick = () => {
      byId('dip-response').hidden = true;
      const record = byId('dip-ledger-title');
      record.scrollIntoView({block:'center'});
      record.focus({preventScroll:true});
    };
    byId('dip-cancel').onclick = () => {
      this.reviewWar(false);
      byId('dip-war').focus();
    };
    byId('dip-war').onclick = () => {
      this.reviewWar(true);
      byId('dip-cancel').focus();
    };
  }

  private get incomingOffers() {
    const state = this.state();
    const recipient = state.civs[state.activeCivIndex];
    if (!state.pendingOffers?.length || state.winner || !recipient?.isHuman || isEliminated(state, recipient)) return [];
    return state.pendingOffers.filter(offer =>
      offer.toCivId === recipient.id && offer.expiresTurn >= state.turn && relation(state, recipient.id, offer.fromCivId).met);
  }

  get actionableOffers() {
    const state = this.state();
    return this.incomingOffers.filter(offer => !offerBlock(state, offer));
  }

  openInbox() {
    const first = this.actionableOffers[0];
    if (!first) return;
    this.open(first.fromCivId);
    this.openedFromInbox = true;
    const heading = byId('dip-inbox-title');
    heading.scrollIntoView({block: 'center'});
    heading.focus({preventScroll: true});
  }

  open(id = this.selected) {
    this.dialog.showModal();
    byId('btn-diplomacy').setAttribute('aria-expanded', 'true');
    this.showCourt(id);
    byId('dip-close').focus({ preventScroll: true });
    this.dialog.querySelector('.dip-book')!.scrollTop = 0;
  }

  openTradeFor(partner:string, resource:string) {
    this.open(partner);
    const request = this.dialog.querySelector<HTMLInputElement>('#dip-ask [data-resource="' + resource + '"]');
    if (!request || request.disabled) return;
    request.checked = true;
    request.dispatchEvent(new Event('input',{bubbles:true}));
    request.focus();
  }

  private showCourt(id: string) {
    this.selected = id;
    this.lastState = undefined;
    byId('dip-receipt').textContent = '';
    byId('dip-response').hidden = true;
    byId<HTMLDetailsElement>('dip-earlier').open = false;
    byId('spy-report').textContent = '';
    byId<HTMLDetailsElement>('dip-espionage').open = false;
    byId<HTMLDetailsElement>('dip-relations').open = false;
    byId<HTMLDetailsElement>('dip-atlas').open = false;
    this.reviewWar(false);
    this.render();
  }

  private reviewWar(open: boolean) {
    byId('dip-war-review').hidden = !open;
    byId('dip-war').setAttribute('aria-expanded', String(open));
  }

  private issue(cmd: GameCommand, message: string, focusId: string) {
    const sender = cmd.type === 'RESPOND_DIPLOMACY_OFFER'
      ? this.incomingOffers.find(offer => offer.id === cmd.offerId)?.fromCivId : undefined;
    const events = this.dispatch(cmd);
    const rejection = events?.find(e => e.type === 'COMMAND_REJECTED');
    const completed = events?.some(e => e.type === 'DIPLOMACY_CHANGED' || e.type === 'DIPLOMACY_OFFER_RESOLVED');
    const sent = events?.some(e => e.type === 'DIPLOMACY_OFFER_RECEIVED');
    if (completed && sender && sender !== this.selected) this.showCourt(sender);
    const response = byId('dip-response');
    response.hidden = false;
    response.dataset.result = sent ? 'sent' : completed ? 'signed' : 'unissued';
    byId('dip-view-record').hidden = !completed;
    byId('dip-receipt').textContent = completed || sent ? message : rejection ? '명령이 거절되었습니다. ' + rejection.reason : '자신의 턴까지 기다려야 이 명령을 내릴 수 있습니다.';
    const next = byId<HTMLButtonElement>(focusId);
    (next.disabled || !next.getClientRects().length ? byId('dip-close') : next).focus({ preventScroll: true });
  }

  render() {
    const state = this.state();
    if (!this.dialog.open || state === this.lastState) return;
    this.lastState = state;
    const human = state.civs.find(c => c.isHuman)!;
    const locate = (pos: GridCoord) => { this.locating = true; this.dialog.close(); this.locate(pos); };
    const met = state.civs.filter(c => c.id !== human.id && c.templateId !== 'barbarians' && !isEliminated(state, c) && relation(state, human.id, c.id).met);
    const rival = met.find(c => c.id === this.selected) ?? met[0];
    if (rival?.id !== this.selected) {
      byId('dip-response').hidden = true;
      byId<HTMLDetailsElement>('dip-earlier').open = false;
    }
    byId('dip-content').hidden = !rival;
    byId('dip-empty').hidden = !!rival;
    byId('dip-date').textContent = ERA_KO[eras[human.era - 1]!] + ' · 턴 ' + state.turn;
    const incoming = this.incomingOffers;
    const inbox = byId('dip-inbox'), list = byId('dip-inbox-list');
    const dispatch = rival && [...this.history()].reverse().find(entry => entry.dispatchFrom === rival.id);
    inbox.hidden = !incoming.length && !dispatch;
    byId('dip-inbox-title').textContent = dispatch ? '외교 수신함' : '받은 제안';
    if (!incoming.length) list.replaceChildren();
    if (!rival) {
      this.selected = '';
      byId('dip-contacts').replaceChildren();
      byId('dip-portrait').removeAttribute('src');
      return;
    }
    this.selected = rival.id;
    if (incoming.length) {
      list.replaceChildren(
        ...incoming.map((offer) => {
          const sender = state.civs.find((c) => c.id === offer.fromCivId);
          const senderName = sender ? CIVS_BY_ID[sender.templateId]?.name ?? sender.templateId : offer.fromCivId;
          const row = document.createElement('div');
          row.className = 'dip-offer-card';
          const text = document.createElement('p');
          const summary =
            offer.kind === 'peace'
              ? sender && offer.settleAim && offer.aim
                ? senderName + '이(가) 평화를 제안했습니다. 지급 금액: ' + aimName(state,offer.aim) + '.'
                : senderName + '이(가) 평화 조약(10턴 휴전)을 제안했습니다.'
              : offer.kind === 'alliance'
                ? `${senderName}이(가) 정식 동맹을 제안합니다.`
                : offer.kind === 'friendship'
                  ? `${senderName}이(가) 우호 선언을 제안합니다.`
                  : offer.kind === 'tribute'
                    ? `${senderName}이(가) 공물로 금 ${offer.terms!.request.gold}을 요구합니다. 거절하면 그 궁정의 호감을 잃습니다.`
                  : `${senderName}이(가) 교역을 제안합니다: 상대 제공 ${describeSide(offer.terms!.offer)}, 요구 ${describeSide(offer.terms!.request)}.`;
          text.textContent = [summary, diplomaticMotive(offer.motive), '턴 종료까지 응답하세요: ' + offer.expiresTurn + '.'].filter(Boolean).join(' ');
          const btns = document.createElement('div');
          btns.className = 'dip-buttons';
          const acceptBtn = document.createElement('button');
          acceptBtn.type = 'button';
          acceptBtn.className = 'hud-btn hud-btn-primary';
          acceptBtn.textContent = '수락';
          const blocked = offerBlock(state, offer) ?? (offer.kind === 'tribute' && offer.terms!.request.gold > human.gold
            ? '지금은 이 공물을 지급할 수 없습니다.' : undefined);
          if (blocked) { acceptBtn.disabled = true; acceptBtn.title = blocked; text.append(' ' + blocked); }
          acceptBtn.onclick = () =>
            this.issue(
              { type: 'RESPOND_DIPLOMACY_OFFER', civId: human.id, offerId: offer.id, accept: true },
              `${senderName}의 ${offer.kind} 제안을 수락했습니다.`,
              'dip-receipt',
            );
          const declineBtn = document.createElement('button');
          declineBtn.type = 'button';
          declineBtn.className = 'hud-btn';
          declineBtn.textContent = '거절';
          declineBtn.onclick = () =>
            this.issue(
              { type: 'RESPOND_DIPLOMACY_OFFER', civId: human.id, offerId: offer.id, accept: false },
              `${senderName}의 ${offer.kind} 제안을 거절했습니다.`,
              'dip-receipt',
            );
          row.append(text);
          if (offer.settleAim && offer.aim && sender) {
            row.append(peaceReview(state,human,sender,offer.aim,'respond',blocked,locate,() => this.issue(
              {type:'RESPOND_DIPLOMACY_OFFER',civId:human.id,offerId:offer.id,accept:true},
              '평화 협정 체결: ' + senderName + ', 지급 금액 ' + aimName(state,offer.aim!) + '.', 'dip-receipt')));
          } else btns.append(acceptBtn);
          btns.append(declineBtn);
          row.append(btns);
          return row;
        }),
      );
    }
    if (dispatch) {
      const row = document.createElement('div');
      row.className = 'dip-dispatch';
      const title = document.createElement('strong'), detail = document.createElement('p');
      title.textContent = '턴 ' + dispatch.turn + ' · ' + dispatch.title;
      detail.textContent = dispatch.body;
      row.append(title, detail);
      list.append(row);
    }
    const nav = byId('dip-contacts');
    nav.replaceChildren(...met.map(c => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.court = c.id;
      btn.setAttribute('aria-pressed', String(c.id === rival.id));
      const img = document.createElement('img');
      img.src = portrait(c);
      img.alt = '';
      const name = document.createElement('strong'), status = document.createElement('small');
      name.textContent = CIVS_BY_ID[c.templateId]!.name;
      status.textContent = courtStatus(relation(state, human.id, c.id), state.turn);
      const copy = document.createElement('span');
      copy.append(name, status);
      btn.append(img, copy);
      btn.onclick = () => {
        this.showCourt(c.id);
        nav.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true });
      };
      return btn;
    }));
    const def = CIVS_BY_ID[rival.templateId]!;
    const pair = relation(state, human.id, rival.id);
    const deals = pair.deals.filter(d => d.expires > state.turn);
    const war = pair.status === 'war';
    const parties = { civId: human.id, targetCivId: rival.id };
    byId<HTMLImageElement>('dip-portrait').src = portrait(rival);
    byId('dip-nation').textContent = def.name;
    byId('dip-leader').textContent = def.leader;
    byId('dip-style').textContent = def.personality.style + ' · ' + ERA_KO[eras[rival.era - 1]!] + ' 시대 · ' + def.agenda.likeLabel + '; ' + def.agenda.dislikeLabel;
    byId('dip-trait').querySelector('b')!.textContent = def.alwaysOnTrait.name;
    byId('dip-trait').querySelector('span')!.textContent = def.alwaysOnTrait.description;
    const friends = (pair.friendshipUntil ?? 0) > state.turn;
    const denounced = (pair.denouncedUntil ?? 0) > state.turn;
    byId('dip-status').textContent = courtStatus(pair, state.turn);
    byId('dip-status').dataset.status = pair.status;
    const factors = relationshipFactors(state, rival.id, human.id);
    const score = Object.values(factors).reduce((sum, n) => sum + n, 0);
    const mood = score > 0 ? '우호적' : score < 0 ? '비우호적' : '중립';
    const reasons: Record<keyof typeof factors, string> = {
      'Base Personality': def.leader + (factors['Base Personality'] > 0 ? '협력을 선호합니다.' : '외세를 경계합니다.'),
      'Leader Agenda': factors['Leader Agenda'] > 0 ? def.agenda.likeLabel + '.' : def.agenda.dislikeLabel + '.',
      'Close Borders Tension': '국경이 타일을 놓고 다툽니다: ' + pair.contested + '개',
      'Active Trade': '양 궁정이 활성 공급 협정을 유지하고 있습니다.',
      'Captured Spy': '상대의 감시망이 간첩을 잡았습니다. 이 원한은 턴까지 지속: ' + pair.caughtSpiesUntil?.[human.id] + '.',
      'Recent Gift': '선물이 기억되는 남은 턴: ' + ((pair.giftTurns?.[human.id] ?? state.turn) + TRADE_DURATION - state.turn) + '턴',
      'Surprise Wars': (pair.warReactions ?? []).filter(r => r.aggressor === human.id && r.until > state.turn).map(r =>
        '당신의 기습 공격: ' + CIVS_BY_ID[state.civs.find(c => c.id === r.victim)!.templateId]!.name +
        (r.change > 0 ? ' — 이 궁정은 환영했다' : ' — 이 궁정은 분노했다') + ' (턴까지: ' + r.until + '.').join(' '),
      'Delegation': '당신의 사절단이 이 궁정에 상주 중입니다.',
      'Declared Friendship': '우호 선언이 지속되는 턴: ' + pair.friendshipUntil + '.',
      'Denunciation': '공개 규탄이 양 궁정에 남는 턴: ' + pair.denouncedUntil + '.',
      'Military Strength': '당신의 군대는 상대 전력의 절반에 미치지 못합니다.',
      'Peace Treaty / Shared War': pair.status === 'alliance' ? '두 문명은 동맹입니다.' : (pair.treaty || (pair.truceUntil ?? 0) > state.turn) ? '평화 조약을 체결했습니다.' : '공통의 적이 있습니다.',
      'Shared Threat': '양측 모두 폭주하는 선두와 마주하고 있습니다.',
      'Runaway Leader': '승리를 향한 당신의 빠른 속도가 이 궁정을 불안하게 합니다.',
      'Victory Threat': '승리 진행이 이 궁정을 걱정하게 합니다. 상대는 배와 불가사의는 볼 수 있지만, 금고와 이정표는 사절단이나 동맹을 통해서만 파악합니다.',
      'Past War': '두 문명은 전쟁을 치렀습니다. 원한은 시간이 지나며 옅어집니다.',
      'Declared War on Us': '이 궁정에 선전포고했습니다. 상대는 잊지 않았습니다.',
      'Holds Our Cities': '이 궁정이 세운 도시를 점령 중입니다. 상대는 되찾고 싶어합니다.',
      'Past Dealings': (pair.memories?.[rival.id] ?? []).filter(m => m.until > state.turn).map(m => ({
        refused_tribute: '공물 요구를 거절함',
        paid_tribute: '공물을 지급함',
        extorted: '공물을 갈취함',
        honored_pact: '상호방위 조약을 지킴',
        betrayed: '조약을 배신함',
        embargoed: '무역 금수를 가함',
        vetoed_un: 'UN 총회 투표를 거부함',
        refused_ally: '동맹 지원 요청을 거절함',
        expelled_branch: '개설 중인 세계 은행 지점을 추방함',
      })[m.kind] + ' (턴까지: ' + m.until + ').').join(' '),
    };
    const active = (Object.keys(reasons) as (keyof typeof factors)[]).filter(key => factors[key])
      .sort((a, b) => Math.abs(factors[b]) - Math.abs(factors[a]) ||
        Number(a === 'Base Personality') - Number(b === 'Base Personality'));
    byId('dip-viewpoint').textContent = active.length ? reasons[active[0]!] : def.leader + '은(는) 아직 당신의 문명에 별다른 감정이 없습니다.';
    byId('dip-score').textContent = mood + ' (' + signed(score) + ')';
    byId('dip-factors').replaceChildren(...active.flatMap(label => {
      const key = document.createElement('dt'), amount = document.createElement('dd');
      key.textContent = reasons[label];
      amount.textContent = signed(factors[label]);
      return [key, amount];
    }));
    if (!active.length) byId('dip-factors').textContent = '활성 관계 수정치가 없습니다.';
    const atlas = byId<HTMLDetailsElement>('dip-atlas');
    atlas.hidden = !sharesCityLocations(pair, state.turn);
    const cities = atlas.hidden ? [] : Object.values(state.cities).filter(c => c.ownerCivId === rival.id)
      .sort((a,b) => Number(b.isCapital) - Number(a.isCapital) || a.name.localeCompare(b.name));
    atlas.querySelector('summary')!.textContent = '조약 지도 · ' + cities.length + (cities.length === 1 ? '개 도시' : '개 도시');
    byId('dip-cities').replaceChildren(...cities.map(city => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'hud-btn';
      button.textContent = city.name + (city.isCapital ? ' · 수도' : '');
      button.setAttribute('aria-label', '지도에서 찾기: ' + city.name + '');
      button.onclick = () => locate(city.pos);
      return button;
    }));
    renderEspionage(state, human, rival, this.dispatch);
    const rivalIsHuman = isPlayerSeat(state, rival);
    const actions: [CourtAction,string,string,string][] = [
      ['SEND_DELEGATION','사절단 파견',DELEGATION_COST + '금 · 전쟁 전까지 호감 +2' + insightNote(state, human, 'delegation'),def.name + '이(가) 사절단을 받았습니다. ' + DELEGATION_COST + '금 지급 완료.'],
      ['DECLARE_FRIENDSHIP', rivalIsHuman ? '우호 제안' : '우호 선언',
        rivalIsHuman ? '쌍방향 우호 제안 보내기 (' + TRADE_DURATION + '턴, 도시 지도 공유)' : '호감 +3 · 도시 지도 공유 및 평화 서약 ' + TRADE_DURATION + '턴',
        rivalIsHuman ? '우호 제안 전송: ' + def.name + '.' : def.name + '이(가) 우호를 수락했습니다. 종료 턴: ' + (state.turn + TRADE_DURATION) + '.'],
      ['DENOUNCE','Denounce','호감 −4 · 새 협정 차단 ' + TRADE_DURATION + '턴','규탄 대상: ' + def.name + ' 발표됨.'],
    ];
    byId('dip-envoys').replaceChildren(...(war ? [] : actions.map(([type,label,effect,receipt]) => {
      const row = document.createElement('div'), button = document.createElement('button'), note = document.createElement('small');
      const blocked =
        rivalIsHuman && type === 'DECLARE_FRIENDSHIP'
          ? pair.status === 'alliance'
            ? '이미 동맹입니다.'
            : friends
              ? '우호 종료 턴: ' + pair.friendshipUntil + '.'
              : denounced
                ? '규탄 종료 턴: ' + pair.denouncedUntil + '.'
                : undefined
          : courtActionBlock(state, human.id, rival.id, type);
      button.id = 'dip-' + type.toLowerCase(); button.className = 'hud-btn'; button.type = 'button';
      button.disabled = !!blocked;
      const icon = document.createElement('img');
      icon.alt = ''; icon.src = '/assets/diplomacy/' + type.toLowerCase() + '.webp';
      const caption = document.createElement('span');
      caption.textContent = type === 'SEND_DELEGATION' && pair.delegations?.includes(human.id) ? '사절단 상주 중' :
        type === 'DECLARE_FRIENDSHIP' && friends ? '선언된 우호 관계' :
        type === 'DENOUNCE' && denounced ? '규탄 활성' : label;
      button.append(icon, caption);
      note.id = button.id + '-note'; note.textContent = blocked ?? effect;
      button.setAttribute('aria-describedby', note.id);
      const begin = () => {
        if (type === 'DENOUNCE') {
          caption.textContent = '규탄 확정';
          const cancel = document.createElement('button');
          cancel.type = 'button'; cancel.className = 'hud-btn'; cancel.textContent = '취소';
          cancel.onclick = () => { cancel.remove(); caption.textContent = label; button.onclick = begin; button.focus(); };
          row.append(cancel);
          button.onclick = () => this.issue({ ...parties, type }, receipt, 'dip-receipt');
          cancel.focus();
        } else if (rivalIsHuman && type === 'DECLARE_FRIENDSHIP') {
          this.issue({ type: 'PROPOSE_DIPLOMACY', civId: human.id, recipientCivId: rival.id, kind: 'friendship' }, receipt, 'dip-receipt');
        } else this.issue({ ...parties, type }, receipt, 'dip-receipt');
      };
      button.onclick = begin;
      row.append(button,note); return row;
    })));
    if (!war && !rivalIsHuman) {
      const gold = tributeAmount(state, rival);
      const verdictT = assessTribute(state, human.id, rival.id, gold);
      const row = document.createElement('div'), button = document.createElement('button'), note = document.createElement('small');
      button.id = 'dip-demand_tribute'; button.className = 'hud-btn'; button.type = 'button';
      button.textContent = '공물 요구: ' + gold + '금';
      const cooling = (human.lastTributeDemand ?? -Infinity) + BALANCE.tribute.cooldownTurns > state.turn;
      button.disabled = gold < 1 || cooling || pair.status !== 'peace' || friends || (pair.truceUntil ?? 0) > state.turn;
      note.id = button.id + '-note';
      note.textContent = button.disabled ? (cooling ? '너무 최근에 공물을 요구했습니다.' : '현재 관계에서는 불가능합니다.')
        : (verdictT.accept ? '상대가 당신의 군대를 두려워해 지급할 가능성이 높습니다. ' : verdictT.reason + ' ') + '거절은 당신의 궁정을, 지급은 상대 궁정을 격노케 합니다.';
      button.setAttribute('aria-describedby', note.id);
      button.onclick = () => this.issue({ ...parties, type: 'DEMAND_TRIBUTE', gold }, '공물 요구 전송: ' + def.name + '.', 'dip-receipt');
      row.append(button, note);
      byId('dip-envoys').append(row);
    }
    if (!war) {
      const embBlocked = embargoBlock(state, human.id, rival.id);
      const row = document.createElement('div'), button = document.createElement('button'), note = document.createElement('small');
      button.id = 'dip-embargo'; button.className = 'hud-btn'; button.type = 'button';
      button.textContent = (pair.embargoes?.[human.id] ?? 0) > state.turn ? '금수 조치 활성' : '금수 조치 부과';
      button.disabled = !!embBlocked;
      note.id = button.id + '-note';
      note.textContent = embBlocked ?? ('교역로 차단 ' + BALANCE.embargo.durationTurns + '턴, 상대 교역 수입 삭감, 지점 가격 인상, 개설 중인 세계 은행 지점 지연.');
      button.setAttribute('aria-describedby', note.id);
      button.onclick = () => this.issue({ ...parties, type: 'EMBARGO' }, '무역 금수 부과: ' + def.name + '.', 'dip-receipt');
      row.append(button, note);
      byId('dip-envoys').append(row);
    }
    if (hasWorldBank(state, human.id)) {
      const existing = branchState(state, human.id, rival.id);
      const blocked = branchBlock(state, human.id, rival.id);
      const price = branchPrice(state, human.id, rival.id);
      const row = document.createElement('div');
      row.className = 'dip-envoy-row';
      const button = document.createElement('button');
      const note = document.createElement('p');
      button.id = 'dip-open-branch';
      button.type = 'button';
      button.textContent = existing?.status === 'open'
        ? '세계 은행 지점 개설됨'
        : existing?.status === 'opening'
          ? '지점 개설 중 (턴 ' + existing.readyTurn + ')'
          : '세계 은행 지점 개설 · ' + price.toLocaleString('en-US') + 'g';
      button.disabled = !!blocked;
      note.id = button.id + '-note';
      const surcharge = isEmbargoed(state, human.id, rival.id) ? ' 금수 할증 포함.' : '';
      note.textContent = blocked ?? ('에 상설 세계 은행 지점 개설: ' + def.name + '의 수도, 기간 ' + BALANCE.branch.openTurns + '턴.' + surcharge);
      button.setAttribute('aria-describedby', note.id);
      button.onclick = () => this.issue({ ...parties, type: 'OPEN_BRANCH' }, '의 수도에 세계 은행 지점 개설 중.' + def.name + '', 'dip-receipt');
      row.append(button, note);
      byId('dip-envoys').append(row);
    }
    const rivalBranch = branchState(state, rival.id, human.id);
    if (rivalBranch) {
      const expelBlocked = closeBranchBlock(state, human.id, rival.id);
      const row = document.createElement('div');
      row.className = 'dip-envoy-row';
      const button = document.createElement('button');
      const note = document.createElement('p');
      button.id = 'dip-close-branch';
      button.type = 'button';
      button.textContent = rivalBranch.status === 'open' ? '라이벌 세계 은행 지점 개설됨' : '개설 중 지점 추방';
      button.disabled = !!expelBlocked;
      note.id = button.id + '-note';
      note.textContent = expelBlocked ?? ('취소: ' + def.name + '의 개설 중인 세계 은행 지점을 취소하고 재개설 차단 ' + BALANCE.branch.expelCooldownTurns + '턴 (호감 소모).');
      button.setAttribute('aria-describedby', note.id);
      button.onclick = () => this.issue({ ...parties, type: 'CLOSE_BRANCH' }, '추방 완료: ' + def.name + '의 개설 중인 세계 은행 지점.', 'dip-receipt');
      row.append(button, note);
      byId('dip-envoys').append(row);
    }
    if (rival.unAssemblyTurn !== undefined) {
      const vetoBlocked = vetoUnBlock(state, human.id, rival.id);
      const row = document.createElement('div'), button = document.createElement('button'), note = document.createElement('small');
      button.id = 'dip-veto_un'; button.className = 'hud-btn'; button.type = 'button';
      button.textContent = 'UN 총회 거부';
      button.disabled = !!vetoBlocked;
      note.id = button.id + '-note';
      note.textContent = vetoBlocked ?? ('지연: ' + def.name + '의 UN 투표 ' + BALANCE.culture.vetoDelayTurns + '턴 (동맹 궁정 필요).');
      button.setAttribute('aria-describedby', note.id);
      button.onclick = () => this.issue({ ...parties, type: 'VETO_UN' }, '거부 완료: ' + def.name + '의 UN 총회 투표.', 'dip-receipt');
      row.append(button, note);
      byId('dip-envoys').append(row);
    }
    const treaty = byId<HTMLButtonElement>('dip-treaty-action');
    const allied = pair.status === 'alliance';
    // A computer court weighs the war before it signs; show its terms up front.
    const verdict = war && !rivalIsHuman ? assessPeace(state, rival.id, human.id) : undefined;
    const price = verdict && !verdict.accept && verdict.price > 0 ? verdict.price : 0;
    const peaceRefusal = war && !rivalIsHuman ? peaceBlock(state, human.id, rival.id, price) : undefined;
    treaty.hidden = false;
    treaty.disabled = war ? !!peaceRefusal : !allied && !canOfferAlliance(pair, state.turn);
    treaty.textContent = war ? (price ? '제안: ' + price + '금과 평화 교환' : '평화 제안') : allied ? '동맹 해소' : '동맹 제안';
    treaty.onclick = () => allied
      ? this.issue({ ...parties, type: 'CANCEL_ALLIANCE' }, '동맹: ' + def.name + ' 해소됨.', 'dip-war')
      : rivalIsHuman
      ? this.issue(
          { type: 'PROPOSE_DIPLOMACY', civId: human.id, recipientCivId: rival.id, kind: war ? 'peace' : 'alliance' },
          (war ? 'Peace' : 'Alliance') + ' 제안 전송: ' + def.name + '.',
          'dip-war',
        )
      : this.issue(war ? { ...parties, type: 'OFFER_PEACE', ...(price && { gold: price }) } : { ...parties, type: 'OFFER_ALLIANCE' },
          war ? '평화 합의: ' + def.name + (price ? ' 대가 ' + price + '금.' : '.') : '동맹 체결: ' + def.name + '.', 'dip-war');
    byId('dip-treaty-note').textContent = war ? (peaceRefusal ?? (price ? verdict!.reason + ' 지급 시 적대 행위가 끝납니다.' :
      '평화는 적대 행위를 끝내고 교역을 재개하며 양측의 도시를 공개합니다.')) :
      allied ? '동맹 궁정은 모든 도시 위치를 공유하고 서로를 방어합니다: 한쪽이 공격받으면 다른 쪽이 전쟁에 참전합니다.' :
      denounced ? '동맹은 턴까지 기다려야 합니다: ' + pair.denouncedUntil + '.' :
      friends || deals.length ? '이제 양 궁정은 동맹을 체결하고 도시 지도를 계속 공유할 수 있습니다.' : '동맹을 열려면 우호를 선언하거나 공급 협정에 서명하세요.';
    const settlement = byId('dip-settlement');
    const statedAim = pair.warAim;
    settlement.replaceChildren();
    if (war && statedAim && pair.aggressor) {
      settlement.append(peaceReview(state,human,rival,statedAim,rivalIsHuman ? 'propose' : 'sign',undefined,locate,() => {
        const subject = aimName(state,statedAim);
        if (rivalIsHuman) this.issue(
          {type:'PROPOSE_DIPLOMACY',civId:human.id,recipientCivId:rival.id,kind:'peace',settleAim:true},
          '평화 제안 전송(지급 금액 ' + subject + '): ' + def.name + ' 응답 대기 중.', 'dip-receipt');
        else this.issue({...parties,type:'OFFER_PEACE',settleAim:true},
          '평화 협정 체결: ' + def.name + ', 지급 금액 ' + subject + '.', 'dip-receipt');
      }));
    }
    byId('dip-war').hidden = war;
    byId<HTMLButtonElement>('dip-war').disabled = friends;
    if (war || friends) this.reviewWar(false);
    const defenders = state.civs.filter(c => c.id !== rival.id && c.id !== human.id && c.templateId !== 'barbarians' &&
      !isEliminated(state, c) && relation(state, c.id, rival.id).status === 'alliance' &&
      relation(state, c.id, human.id).status !== 'alliance' && relation(state, c.id, human.id).status !== 'war');
    byId('dip-war-terms').textContent = '선전포고: ' + def.name + '? ' +
      (pair.status === 'alliance' ? '동맹에 대한 배신이며, 모든 궁정이 기억할 것입니다. ' : '') +
      (defenders.length ? '그들의 동맹인 ' + defenders.map(c => CIVS_BY_ID[c.templateId]!.name).join('와(과) ') + '이(가) 당신에 대한 전쟁에 참전합니다. ' : '') +
      (deals.length ? '모든 ' + (deals.length === 1 ? '이 궁정과의 교역 종료' : deals.length + '건의 교역 협정 종료') + ' 즉시.' : '양측 유닛이 즉시 서로를 공격할 수 있습니다.');
    byId('dip-confirm').onclick = () => {
      this.reviewWar(false);
      this.issue({ ...parties, type: 'DECLARE_WAR' }, '선전포고 완료: ' + def.name + '.', 'dip-treaty-action');
    };
    const aim = !war && !friends ? warAimOptions(state,human.id,rival.id)[0] : undefined;
    const aimText = byId('dip-aim-terms'), aimButton = byId<HTMLButtonElement>('dip-confirm-aim');
    aimText.hidden = aimButton.hidden = !aim;
    aimText.replaceChildren();
    if (aim) {
      aimText.textContent = '권장 전쟁 목표: ' + aimTerms(state,aim,CIVS_BY_ID[human.templateId]!.name,true);
      const map = aimMapButton(state,human,rival.id,aim,locate);
      if (map) aimText.append(' ',map);
      aimButton.textContent = '선전포고 비용: ' + aimName(state,aim);
      aimButton.onclick = () => {
        this.reviewWar(false);
        this.issue({...parties,type:'DECLARE_WAR',aim},'선전포고 완료: ' + def.name + ' 대가 ' + aimName(state,aim) + '.', 'dip-treaty-action');
      };
    }
    renderCourtRecord(pair,state,human,rival,this.history());
    renderDealTable(state, human, rival, war, terms => {
      if (rivalIsHuman) {
        this.issue(
          { type: 'PROPOSE_DIPLOMACY', civId: human.id, recipientCivId: rival.id, kind: 'trade', terms },
          '교역 제안 전송: ' + def.name + '.',
          'dip-receipt',
        );
        return;
      }
      const offered = describeSide(terms.offer), requested = describeSide(terms.request);
      const message = requested ? def.name + '이(가) 거래를 수락했습니다. ' +
        [offered && '지급: ' + offered + '.', '수령: ' + requested + '.'].filter(Boolean).join(' ') :
        def.name + '이(가) 당신의 선물을 받았습니다: ' + offered + '.';
      this.issue({ ...parties, type: 'TRADE_DEAL', ...terms }, message, 'dip-receipt');
    });
  }
}
