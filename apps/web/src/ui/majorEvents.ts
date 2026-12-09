import { BALANCE, BUILDINGS_BY_ID, CIVS_BY_ID, GOVERNMENTS_BY_ID, TECHS_BY_ID, UNITS_BY_ID } from '@meridian/content';
import { achievementText, perkPath } from './perks.js';
import { assessPeace, capitalsRequired, CULTURAL_TARGET, getTileVisibility, greatPersonThreshold, isEliminated, isPlayerSeat, offerBlock, originalCapitalIds, relation, unitUpgradeRoster, type GameState, type SimEvent } from '@meridian/sim-core';
import { art, entries, eraBonus, eras, unlocks } from './codexEntries.js';
import { aimName, aimTerms } from './warTerms.js';
import { diplomaticMotive } from './diplomaticMotive.js';
import { combatGround } from './combatGround.js';
import type { Path } from './victoryPaths.js';

type Illustration = { src: string; caption?: string; key?: string };
export interface EventNotice {
  title: string;
  body: string;
  pictures: Illustration[];
  urgent?: boolean;
  journalOnlyBetweenTurns?: boolean;
  reveal?: '기술 연구 완료' | '사회 제도 완료' | '문명 발견' | '원정 보고';
  rewards?: { label: '해금' | '다음으로 이어짐' | '보상'; items: { key: string; name: string; image: string }[] };
}

const list = new Intl.ListFormat('en');
function nation(state: GameState, id: string) {
  return CIVS_BY_ID[state.civs.find(civ => civ.id === id)!.templateId]!;
}
function portrait(civ: ReturnType<typeof nation>): Illustration {
  return { src: '/assets/diplomacy/' + civ.id + '.webp', caption: civ.leader + ' · ' + civ.name, key: 'civs/' + civ.id };
}
export function wartimeOpponents(state: GameState, playerId: string) {
  return state.civs.filter(civ => civ.id !== playerId && civ.templateId !== 'barbarians' &&
    !isEliminated(state, civ) && relation(state, playerId, civ.id).status === 'war');
}
export function wartimeSummary(state: GameState): EventNotice[] {
  if (state.winner) return [];
  const player = state.civs.find(civ => civ.isHuman)!;
  if (isEliminated(state, player)) return [];
  const opponents = wartimeOpponents(state,player.id);
  const rivals = opponents.map(civ => nation(state,civ.id));
  const aims = opponents.flatMap(civ => {
    const pair = relation(state,player.id,civ.id);
    if (!pair.warAim || !pair.aggressor) return [];
    const prefix = opponents.length > 1 ? nation(state,civ.id).name + ' · ' : '전쟁 목표: ';
    return [prefix + aimTerms(state,pair.warAim,nation(state,pair.aggressor).name,true)];
  });
  return rivals.length ? [{ title: '현재 전쟁 중: ' + list.format(rivals.map(civ => civ.name)),
    body: ['당신의 유닛과 도시가 공격에 노출되어 있습니다.', ...aims].join(' '), pictures: rivals.map(portrait), urgent: true }] : [];
}

export function majorEvents(before: GameState, state: GameState, events: SimEvent[]) {
  const human = state.civs.find(civ => civ.isHuman)!;
  const player = human.id;
  type VictoryNews = { historyOnly?:true; victoryPath?:Path; coversStages?:string[] };
  const notices: (EventNotice & VictoryNews & { civIds: string[]; diplomatic?: true; dispatchFrom?: string })[] = [];
  const report = (title: string, body: string, src: string, urgent = false, civIds = [player], journalOnlyBetweenTurns = false, news:VictoryNews = {}) =>
    notices.push({ title, body, pictures: [{ src }], urgent, civIds, journalOnlyBetweenTurns, ...news });
  for (const offer of before.pendingOffers ?? []) {
    if (!offer.settleAim || !offer.aim || ![offer.fromCivId,offer.toCivId].includes(player) ||
        state.pendingOffers?.some(next => next.id === offer.id) ||
        events.some(e => e.type === 'DIPLOMACY_OFFER_RESOLVED' && e.offerId === offer.id)) continue;
    const other = offer.fromCivId === player ? offer.toCivId : offer.fromCivId;
    if (relation(state,player,other).status !== 'war') continue;
    const reason = offer.expiresTurn < state.turn ? '응답 기한이 지났습니다.' : offerBlock(state,offer);
    if (reason) notices.push({title:'평화 제안 만료', body:aimName(before,offer.aim) + ' · ' + reason +
      ' 궁정을 열어 현재 평화 조건을 검토하세요.', pictures:[portrait(nation(state,other))],
      civIds:[player,other],diplomatic:true,historyOnly:true});
  }
  const rivals = state.civs.filter(civ => civ.id !== player && civ.templateId !== 'barbarians');
  for (const civ of rivals) {
    if (!relation(before, player, civ.id).met && relation(state, player, civ.id).met) {
      const rival = nation(state, civ.id);
      notices.push({ reveal: '문명 발견', title: '첫 접촉: ' + rival.name, body: rival.leader + '와(과) 이제 외교로 접촉할 수 있습니다.', pictures: [portrait(rival)], civIds: [player, civ.id] });
    }
  }
  const advance = events.find(e => e.type === 'ERA_ADVANCED' && e.civId === player);
  const discoveries = events.filter(e => e.type === 'TECH_UNLOCKED' && e.civId === player);
  const people = events.filter(e => e.type === 'GREAT_PERSON').filter(e => e.civId === player);
  const earned = people.reduce((total, e) => total + (e.count ?? 1), 0);
  const stages = events.flatMap(e => e.type === 'VICTORY_STAGES_EARNED' && e.civId === player ? e.stageIds : []);
  for (const event of events) {
    switch (event.type) {
      case 'ERA_ADVANCED': {
        if (event.civId !== player || discoveries.length) break;
        const era = eras[event.era - 1]!;
        report('' + era + ' 시대 개막', '당신의 문명이 새로운 시대에 진입했습니다.', art('eras', 'era_' + era.toLowerCase()));
        break;
      }
      case 'TECH_UNLOCKED': {
        if (event.civId !== player) break;
        const tech = TECHS_BY_ID[event.techId]!;
        const unlocked = unlocks.get(tech.id) ?? [];
        const leadsTo = Object.values(TECHS_BY_ID).filter(next => next.prerequisites.includes(tech.id));
        const keys = unlocked.length ? unlocked : leadsTo.map(next => 'techs/' + next.id);
        const era = eras[tech.era - 1]!;
        const civ = nation(state, player);
        const refits = unitUpgradeRoster(state,player).filter(row => row.target.unlockTech === tech.id);
        const refitTypes = new Set(refits.map(({unit,target}) => UNITS_BY_ID[unit.typeId]!.name + ' → ' + target.name));
        const upgrade = refits.length ? refits.length + (refits.length === 1 ? ' 유닛이' : ' 유닛들이') +
          ' 업그레이드 가능 (' + list.format([...refitTypes]) + '). 위치와 금 비용은 지도의 유닛 업그레이드에서 확인하세요.' : '';
        const entersEra = advance?.type === 'ERA_ADVANCED' && tech.era === advance.era;
        notices.push({
          civIds: [player], reveal: tech.kind === 'civic' ? '사회 제도 완료' : '기술 연구 완료',
          title: tech.name + (tech.kind === 'civic' ? ' 연구 완료: ' : ' 발견: '),
          body: [tech.description, upgrade, tech.governments ? (tech.governments.length === 4 ? 'Four' : 'Three') + ' 정부를 사용할 수 있습니다. 턴이 시작될 때 도시의 체제를 선택하세요.' : '',
            entersEra ? civ.name + ' 시대 진입: ' + era + ' 시대. ' + eraBonus(civ, era) : ''].filter(Boolean).join(' '),
          pictures: [{ src: art('techs', tech.id), key: 'techs/' + tech.id }],
          rewards: { label: unlocked.length ? '해금' : '다음으로 이어짐', items: keys.map(key => {
            const { name, image } = entries.get(key)!;
            return { key, name, image };
          }) },
        });
        break;
      }
      case 'GREAT_PERSON':
        if (event === people[0]) {
          const nextThreshold = greatPersonThreshold(human);
          report(earned === 1 ? '위인 등장' : earned + '위인 복수 등장',
            '도시들의 문화가 ' + (earned === 1 ? '위인을 탄생시켜 문화 이정표를 자동으로 부여했습니다(지도 유닛 아님).' : earned + '위인, 부여: ' + earned + ' 문화 이정표 자동 부여(지도 유닛 아님).') +
            (state.conquestOnly ? '' : ' 보유: ' + human.culturalMilestones + ' 이정표. 문화 승리 요구: ' +
              CULTURAL_TARGET + ' 및 국제 연합 통제. 다음 위인: ' + nextThreshold + ' 제국 문화.'), '/assets/events/great-person.webp',
              false,[player],false,{historyOnly:true,coversStages:['first_milestone','five_milestones','twelve_milestones'],
                ...(stages.includes('twelve_milestones') && {victoryPath:'cultural'})});
        }
        break;
      case 'GOVERNMENT_TRADITION': {
        if (event.civId !== player) break;
        const government = GOVERNMENTS_BY_ID[event.governmentId]!;
        report('전통: ' + government.name, BALANCE.governments.traditionTurns + '통치 턴: ' + government.name + ' 체제가 전통이 되었습니다. 모든 도시가 +' +
          BALANCE.governments.traditionBonus + ' 추가 ' + government.yieldType + '(을)를 집권 동안 매 턴 얻습니다.', '/assets/events/chronicle.webp');
        break;
      }
      case 'GOVERNMENT_ADOPTED': {
        // A met rival's new government shows which victory it is chasing.
        const government = GOVERNMENTS_BY_ID[event.governmentId];
        if (event.civId !== player && government?.perk && relation(state, player, event.civId).met) {
          const rival = nation(state, event.civId);
          notices.push({ title: rival.name + ' 채택: ' + government.name,
            body: rival.leader + ' 채택함: ' + government.name + ': ' +
              (/^[AEIOU]/.test(perkPath(government.perk)) ? '' : '') + perkPath(government.perk) + ' 승리에 맞는 정부. 승리 화면에서 진행을 확인하세요.',
            pictures: [portrait(rival)], diplomatic: true, civIds: [player, event.civId], journalOnlyBetweenTurns: true });
        }
        break;
      }
      case 'CULTURAL_ACHIEVEMENT': {
        const achievement = BALANCE.culture.achievements.find(a => a.id === event.achievementId)!;
        const bonus = event.first ? ' 세계 최초로 달성한 문명입니다.' : '';
        if (event.civId === player) report(achievement.name + ' 달성: ', '목표 달성: ' + achievementText(achievement) + ': 획득 ' + event.milestones + ' 문화 이정표' +
          (event.milestones === 1 ? '' : 's') + '.' + bonus + (state.conquestOnly ? '' : ' 보유: ' + human.culturalMilestones + ' / ' + CULTURAL_TARGET + '.'),
          '/assets/events/great-person.webp');
        else if (event.first && relation(state, player, event.civId).met) {
          const rival = nation(state, event.civId);
          notices.push({ title: rival.name + ' 완료: ' + achievement.name,
            body: rival.name + ' 세계 최초 달성 (' + achievementText(achievement) + '), 획득: ' + event.milestones +
              ' 문화 이정표. 이후 달성자는 ' + BALANCE.culture.achievementMilestones + '.',
            pictures: [portrait(rival)], civIds: [player, event.civId], journalOnlyBetweenTurns: true });
        }
        break;
      }
      case 'RIVALS_ALARMED': {
        if (event.civId !== player) break;
        const watchers = event.rivalIds.map(id => nation(state, id));
        notices.push({ title: list.format(watchers.map(civ => civ.name)) + (watchers.length === 1 ? ' 관찰:' : ' 관찰:') + ' 당신이 승리에 근접함을 포착',
          body: '당신의 ' + list.format(event.triggers) + ' 경계: ' + (watchers.length === 1 ? '한 라이벌 궁정' : '라이벌 궁정들') +
            '. 이제 더 쉽게 전쟁을 걸고, 먼저 규탄할 수도 있습니다. 수도에 주둔군을 두고 동맹을 가까이하세요.',
          pictures: watchers.map(portrait), urgent: true, diplomatic: true, civIds: [player, ...event.rivalIds] });
        break;
      }
      case 'DIPLOMACY_CHANGED': {
        if ((event.civId !== player && event.targetCivId !== player) || event.action === 'TRADE_DEAL') break;
        const rival = nation(state, event.civId === player ? event.targetCivId : event.civId);
        if (event.action === 'SEND_DELEGATION' || event.action === 'DEMAND_TRIBUTE') break; // Chronicle entries.
        const motive = event.targetCivId === player ? diplomaticMotive(event.motive) : '';
        const withMotive = (body: string) => motive ? body + ' ' + motive : body;
        if (event.action === 'CANCEL_ALLIANCE') {
          notices.push({ title: '동맹: ' + rival.name + ' 해소', diplomatic: true, pictures: [portrait(rival)],
            body: withMotive((event.civId === player ? '당신이 종료함' : rival.leader + ' 종료됨') + ' 동맹. 두 궁정은 평화를 유지합니다.'),
            ...(event.targetCivId === player && {dispatchFrom:event.civId}),
            urgent: event.civId !== player, civIds: [event.civId, event.targetCivId] });
          break;
        }
        if (event.action === 'DECLARE_FRIENDSHIP' || event.action === 'DENOUNCE') {
          const friendly = event.action === 'DECLARE_FRIENDSHIP';
          const title = friendly ? '우호: ' + rival.name :
            event.civId === player ? '규탄함: ' + rival.name : rival.name + ' 당신을 규탄';
          const pair = relation(state, player, event.civId === player ? event.targetCivId : event.civId);
          const body = friendly ? '두 궁정이 도시 위치를 공유하고 해당 턴까지 평화를 맹세: ' + pair.friendshipUntil + '.' :
            '호감도 -4. 해당 턴까지 새 협약 불가: ' + pair.denouncedUntil + '.';
          notices.push({title, body:withMotive(body), diplomatic:true, journalOnlyBetweenTurns:true,
            historyOnly:event.civId !== player ? true : undefined,
            pictures:[portrait(rival)], civIds:[event.civId, event.targetCivId]});
          break;
        }
        const war = event.action === 'DECLARE_WAR';
        const alliance = event.action === 'OFFER_ALLIANCE';
        const title = war ? (event.civId === player ? '선전포고: ' + rival.name : rival.name + ' 당신에게 선전포고')
          : (alliance ? '동맹: ' : '평화: ') + rival.name;
        const body = war ? '당신의 유닛과 도시가 공격에 노출되어 있습니다. 다음과의 교역 협정 종료: ' + rival.name + '.'
          : alliance ? '동맹이 지도의 모든 도시 위치를 공유합니다.' : '적대 행위가 끝났습니다. 평화 조약으로 모든 도시 위치를 공유합니다.';
        const claimant = war ? event.civId : relation(before,event.civId,event.targetCivId).aggressor;
        const terms = event.aim && claimant && (war || event.settleAim)
          ? ' ' + (war ? '전쟁 목표: ' : '정착지: ') + aimTerms(state,event.aim,nation(state,claimant).name,war) : '';
        notices.push({ title, body:withMotive(body + terms), diplomatic:true, pictures: [portrait(rival)], urgent: war,
          ...(war && event.targetCivId === player && {dispatchFrom:event.civId}), civIds: [event.civId, event.targetCivId] });
        break;
      }
      case 'CIV_ELIMINATED': {
        if (event.civId === player || !relation(state, player, event.civId).met) break;
        const rival = nation(state, event.civId);
        notices.push({ title: rival.name + ' 멸망', body: rival.name + ' 캠페인에서 탈락했습니다.', journalOnlyBetweenTurns:true, pictures: [portrait(rival)], civIds: [event.civId] });
        break;
      }
      case 'CITY_FLIPPED':
      case 'COMBAT_RESOLVED': {
        const id = event.type === 'CITY_FLIPPED' ? event.cityId : event.capturedCityId;
        if (!id) break;
        const city = state.cities[id];
        const previousOwner = event.type === 'CITY_FLIPPED' ? event.from : before.cities[id]?.ownerCivId;
        const wasYours = previousOwner === player;
        if (!city) break;
        const hasUN = !state.scenarioId && !state.conquestOnly && city.wonders?.includes('united_nations');
        if (!wasYours && city.ownerCivId !== player) {
          const newCourt = state.civs.find(c=>c.id === city.ownerCivId && c.templateId !== 'barbarians');
          if (hasUN && previousOwner && previousOwner !== city.ownerCivId && newCourt &&
              getTileVisibility(human,city.pos.x,city.pos.y,state.map.width) === 'VISIBLE' &&
              relation(state,player,city.ownerCivId).met) {
            const owner = CIVS_BY_ID[newCourt.templateId]!.name;
            report(owner + ' 국제 연합 장악',owner + ' 국제 연합 통제: ' + city.name + '.',
              '/assets/city-ledger/projects/united_nations.webp',false,[city.ownerCivId],false,{historyOnly:true,victoryPath:'cultural'});
          }
          break;
        }
        const peaceful = event.type === 'CITY_FLIPPED';
        const title = city.name + (wasYours ? ' 상실: ' : peaceful ? ' 당신의 문명에 합류' : ' 점령: ');
        const standing = state.conquestOnly
          ? (() => {
              const all = Object.values(state.cities);
              const owned = all.filter(c => c.ownerCivId === player).length;
              return ' 보유 도시: ' + owned + ' / ' + all.length + '. 완전 정복에는 지도의 모든 도시가 필요합니다.';
            })()
          : (() => {
              const capitals = originalCapitalIds(state);
              const owned = capitals.filter(id => state.cities[id]?.ownerCivId === player).length;
              const needed = capitalsRequired(capitals.length);
              return ' 보유 도시: ' + owned + ' / ' + capitals.length + ' 원래 수도. 정복 승리 요구: ' +
                (needed < capitals.length ? needed + '개' : '모든 원래 수도') + '; 일반 도시는 승리를 막지 않습니다.';
            })();
        report(title, city.name + (peaceful ? ' 충성 서약: ' : ' 현재 통제자: ') +
          (nation(state, city.ownerCivId)?.name ?? '야만인') + '.' +
          (event.type === 'COMBAT_RESOLVED' ? ' ' + combatGround(event.terrain).summary : '') + standing +
          (hasUN ? ' 도시와 함께 국제 연합의 통제권이 바뀌었습니다.' : ''), '/assets/events/city-allegiance.webp', wasYours,
          [previousOwner ?? player, city.ownerCivId],false,hasUN ?
            {victoryPath:'cultural',coversStages:city.ownerCivId === player ? ['international'] : []} : {});
        break;
      }
      case 'CITY_FOUNDED':
        if (state.cities[event.cityId]?.ownerCivId === player && !events.some(e =>
          e.type === 'SITE_DISCOVERED' && e.site === 'camp' && e.pos.x === event.pos.x && e.pos.y === event.pos.y))
          report(event.name + ' 건설: ', state.cities[event.cityId]!.isCapital ?
            '수도가 지을 것과 백성이 연구할 발견을 선택하세요. 턴을 마칠 때마다 둘 다 진행됩니다.' :
            '정착민들이 새 도시를 세웠습니다.', art('actions', 'found_city'), false, [player], false, {historyOnly:true});
        break;
      case 'ARMY_FORMED':
        if (state.units[event.armyId]?.ownerCivId === player)
          report('군단 출진', '유닛들이 하나의 군단으로 합쳐졌습니다.', art('actions', 'form_army'));
        break;
      case 'SITE_DISCOVERED': {
        if (event.civId !== player) break;
        const { site, reward, pos } = event;
        const entry = entries.get('sites/' + site)!;
        const title = { camp: '야만인 야영지 소탕', village: '마을 방문', ruins: '고대 유적 탐험' }[site];
        const finding = site === 'camp'
          ? reward.kind === 'settlement' ? '야영지가 문명에 합류' :
            reward.kind === 'gold' ? '원정대가 야영지의 금고를 확보' : '원정대가 연구 기록 회수'
          : site === 'village'
          ? (reward.kind === 'gold' ? '주민들이 교역 수익을 나눔' : '마을 장로들이 지식을 전수')
          : (reward.kind === 'gold' ? '탐험대가 동전 저장고를 발굴' : '탐험대가 고대 문서 모음을 회수');
        let body = finding + ' (' + pos.x + ',\u00a0' + pos.y + ').';
        if (reward.kind === 'science' && !state.civs.find(c => c.id === player)!.activeTechId)
          body += ' 과학은 다음 연구 선택을 위해 저장됩니다.';
        const item = reward.kind === 'settlement'
          ? { key: 'mechanics/growth', name: '새 도시 · ' + reward.name, image: art('actions', 'found_city') }
          : reward.kind === 'insight'
          ? { key: 'techs/' + reward.techId, name: TECHS_BY_ID[reward.techId]!.name + ' 통찰 · ' + reward.amount + ' 과학 저장', image: art('techs', reward.techId) }
          : { key: reward.kind === 'gold' ? 'mechanics/treasury' : 'mechanics/research',
            name: '+' + reward.amount + ' ' + reward.kind, image: art('icons', reward.kind) };
        const items = [item];
        if (event.goldBounty) items.unshift({
          key: 'mechanics/treasury', name: '+' + event.goldBounty + ' 금', image: art('icons', 'gold'),
        });
        notices.push({ title, body, civIds: [player], reveal: '원정 보고', pictures: [{ src: entry.image, key: entry.key }],
          rewards: { label: '보상', items } });
        break;
      }
      case 'PRODUCTION_COMPLETED': {
        if (event.kind === 'unit') break;
        const city = state.cities[event.cityId];
        const project = BUILDINGS_BY_ID[event.id];
        if (!city || !project || (project.kind !== 'wonder' && !(project.kind === 'module' && city.ownerCivId === player))) break;
        const builder = city.ownerCivId === player ? city.name : relation(state, player, city.ownerCivId).met ? nation(state, city.ownerCivId).name : '먼 문명';
        const own = city.ownerCivId === player;
        const was = before.civs.find(c=>c.id === player)!;
        const firstModule = project.kind === 'module' && own && !was.spaceshipModules.length && !was.victoryStages?.includes('first_module') &&
          !notices.some(n=>n.coversStages?.includes('first_module'));
        const path = project.id === 'united_nations' ? 'cultural' : project.id === 'world_bank' ? 'economic' :
          project.id === 'apollo_program' || firstModule ? 'tech' : undefined;
        report(project.name + ' 완료: ', builder + ' 완료: ' + project.name + '.', '/assets/city-ledger/projects/' + project.id + '.webp',
          false, [city.ownerCivId], !own, {
            ...(path && {victoryPath:path}), ...((path || project.kind === 'module') && {historyOnly:true}),
            ...(own && project.id === 'apollo_program' && {coversStages:['apollo']}),
            ...(own && project.id === 'united_nations' && {coversStages:['international']}),
            ...(firstModule && {coversStages:['first_module']}),
          });
        break;
      }
      case 'DIPLOMACY_OFFER_RECEIVED': {
        if (event.offer.toCivId !== player) break;
        const rival = nation(state, event.offer.fromCivId);
        const kindLabel =
          event.offer.kind === 'peace'
            ? 'peace'
            : event.offer.kind === 'alliance'
              ? 'alliance'
              : event.offer.kind === 'friendship'
                ? 'friendship'
                : event.offer.kind === 'tribute'
                  ? 'tribute'
                  : 'trade';
        const demand = event.offer.kind === 'tribute';
        notices.push({
          title: demand ? rival.name + ' 요구: ' + event.offer.terms!.request.gold + ' 금' : rival.name + ' 전송: ' + kindLabel + ' 제안',
          body: demand ? [diplomaticMotive(event.offer.motive), '해당 턴 종료까지 외교에서 응답: ' + event.offer.expiresTurn + '. 거절은 기억됩니다.'].filter(Boolean).join(' ')
            : rival.leader + (event.offer.settleAim && event.offer.aim ? ' 평화 제안: ' + aimName(state,event.offer.aim) + '. 외교에서 조건 검토' : ' 외교에서 응답 대기') +
              ' (만료 턴: ' + event.offer.expiresTurn + ').',
          urgent: demand,
          ...(!demand && {historyOnly:true}),
          pictures: [portrait(rival)],
          civIds: [player, event.offer.fromCivId],
          diplomatic: true,
        });
        break;
      }
      case 'ALLY_JOINED_WAR': {
        if (![event.civId, event.targetCivId, event.allyOfCivId].includes(player)) break;
        const ally = nation(state, event.civId), foe = nation(state, event.targetCivId), friend = nation(state, event.allyOfCivId);
        const title = event.civId === player ? '동맹 이행: ' + friend.name :
          event.targetCivId === player ? ally.name + ' 당신에 대한 전쟁에 참전' : ally.name + ' 당신의 방어에 참전';
        const body = event.civId === player
          ? foe.name + ' 동맹을 공격. 상호방위 조약으로 전쟁 상태: ' + foe.name + '.'
          : event.targetCivId === player ? ally.name + ' 동맹 관계: ' + friend.name + ' 상호방위 조약에 따라 선전포고.'
          : ally.name + ' 동맹을 이행하며 선전포고: ' + foe.name + '.';
        notices.push({ title, body, diplomatic: true, urgent: event.allyOfCivId !== player, pictures: [portrait(event.civId === player ? foe : ally)],
          dispatchFrom: event.civId === player ? event.allyOfCivId : event.civId,
          civIds: [event.civId, event.targetCivId, event.allyOfCivId] });
        break;
      }
      case 'TRIBUTE_RESOLVED': {
        if (event.civId !== player && event.targetCivId !== player) break;
        const rival = nation(state, event.civId === player ? event.targetCivId : event.civId);
        const title = event.civId === player ? (event.paid ? rival.name + ' 공물 지급' : rival.name + ' 공물 거부')
          : event.paid ? '공물 지급: ' + rival.name : '거절: ' + rival.name + '의 요구';
        const body = event.civId === player
          ? (event.paid ? '상대 궁정이 보낸 금: ' + event.gold + ' 금.' : '상대 궁정이 요구를 거절했습니다.')
          : event.paid ? '지급: ' + event.gold + ' 금. ' + rival.leader + ' 당분간 만족.' : rival.leader + ' 이 거절을 기억할 것.';
        notices.push({ title, body, diplomatic: true, urgent: event.targetCivId === player && !event.paid, pictures: [portrait(rival)],
          civIds: [event.civId, event.targetCivId] });
        break;
      }
      case 'WONDER_LOST': {
        const city = state.cities[event.cityId];
        if (city?.ownerCivId !== player) break;
        const wonder = BUILDINGS_BY_ID[event.wonderId]!;
        report(wonder.name + ' 상실: ', '다른 문명이 먼저 완료: ' + wonder.name + '. ' + city.name + ' 보유 유지: ' +
          event.progress + ' 생산은 대기열의 다음 항목으로.', '/assets/city-ledger/projects/' + wonder.id + '.webp', true);
        break;
      }
      case 'BUILDING_SOLD': {
        const city = state.cities[event.cityId];
        if (city?.ownerCivId !== player) break;
        report(BUILDINGS_BY_ID[event.buildingId]!.name + ' 매각: ', '금고가 유지비를 감당하지 못해 매각: ' + city.name + ' 매각: ' +
          BUILDINGS_BY_ID[event.buildingId]!.name + '. 추가 매각을 막으려면 수입을 늘리거나 건물을 줄이세요.', '/assets/events/chronicle.webp', true);
        break;
      }
      case 'SPACESHIP_GROUNDED': {
        const known = event.civId === player || relation(state,player,event.civId).met;
        // Every court could already see the launched ship's deadline.
        if (!known && before.civs.find(c=>c.id === event.civId)?.arrivalTurn === undefined) break;
        const who = event.civId === player ? 'Your' : known ? nation(state,event.civId).name + '’s' : '먼 문명의';
        const knowsAttacker = event.byCivId === player || (known && relation(state,player,event.byCivId).met);
        const attacker = event.byCivId === player ? '당신의 군대' : knowsAttacker
          ? nation(state,event.byCivId)?.name ?? '적' : '정체불명의 세력';
        report(who + ' 우주선 착륙 불가', attacker +
          ' 비행 중 수도를 점령. 궤도에 머물며 소유자가 그 수도를 다시 확보하면 착륙합니다.',
          '/assets/events/defeat.webp', event.civId === player, knowsAttacker ? [event.civId,event.byCivId] : [event.civId],
          false,{historyOnly:true,victoryPath:'tech'});
        break;
      }
      case 'CAPITAL_MOVED': {
        if (event.civId !== player) break;
        const city = state.cities[event.cityId];
        if (!city?.isCapital || city.ownerCivId !== player) break;
        const original = state.cities['city_' + human.templateId + '_1'];
        const displaced = original && original.ownerCivId !== player;
        const rebuilding = displaced ? ' 열기: ' + city.name + '(도시 목록)에서 새 수도를 보강하세요.' : '';
        const launch = displaced && !state.scenarioId && !state.conquestOnly &&
          (human.unlockedTechs.includes('rocketry') || human.spaceshipModules.length)
          ? ' 탈환: ' + original.name + '(을)를 되찾아야 우주선을 발사할 수 있습니다.' : '';
        let peace = '';
        if (displaced && relation(state, player, original.ownerCivId).status === 'war') {
          const rival = state.civs.find(c => c.id === original.ownerCivId)!;
          if (rival.templateId !== 'barbarians' && !isPlayerSeat(state,rival)) {
            const terms = assessPeace(state, rival.id, player);
            if (terms.accept || (terms.price > 0 && terms.price <= human.gold)) {
              const price = terms.accept ? '대가 없이' : '조건: ' + terms.price + ' 금';
              peace = ' ' + nation(state,rival.id).name + ' 현재 평화 서명 가능: ' + price + '(외교에서).';
            }
          }
        }
        report('궁전 이동: ' + city.name, city.name + ' 당신의 수도. 충성심이 확고합니다.' + rebuilding + peace + launch,
          '/assets/events/city-allegiance.webp');
        break;
      }
      case 'GLOBAL_ALERT': {
        const who = event.civId === player ? 'You' : relation(state, player, event.civId).met ? nation(state, event.civId).name : '먼 문명';
        const targetName = event.targetCivId
          ? (event.targetCivId === player ? '당신의 수도' : nation(state, event.targetCivId).name + '의 수도')
          : '라이벌의 수도';
        const title = event.project === 'spaceship'
          ? who + ' 우주선 발사'
          : event.project === 'world_bank'
            ? who + ' 세계 은행 설립'
            : event.project === 'world_bank_branch'
              ? who + ' 세계 은행 지점 개설 시작: ' + targetName
              : who + ' 국제 연합 총회 소집';
        const body = event.project === 'spaceship'
          ? '우주선 도착 예정 턴: ' + event.turn + '.'
          : event.project === 'world_bank'
            ? '이제 라이벌 수도에 세계 은행 지점을 열 수 있습니다.'
            : event.project === 'world_bank_branch'
              ? '지점 개설 예정 턴: ' + event.turn + '.'
              : '문화 투표 비준 턴: ' + event.turn + '.';
        const path = event.project === 'spaceship' ? 'tech' : (event.project === 'world_bank' || event.project === 'world_bank_branch') ? 'economic' : 'cultural';
        report(title, body, art('icons', 'victory'), event.civId !== player, [event.civId], false, { historyOnly: true, victoryPath: path });
        break;
      }
      case 'EMBARGO_DECLARED': {
        if (event.civId !== player && event.targetCivId !== player) break;
        const actor = event.civId === player ? 'You' : nation(state, event.civId).name;
        const target = event.targetCivId === player ? '당신의 제국' : nation(state, event.targetCivId).name;
        report(actor + ' 금수 조치: ' + target,
          '교역로 단절 기한 턴: ' + event.untilTurn + '.',
          art('icons', 'gold'), event.targetCivId === player, [event.civId, event.targetCivId], false, { historyOnly: true, victoryPath: 'economic' });
        break;
      }
      case 'BRANCH_DELAYED': {
        const actor = event.civId === player ? 'Your' : nation(state, event.civId).name + '’s';
        const host = event.targetCivId === player ? '당신의 수도' : nation(state, event.targetCivId).name + '의 수도';
        report(actor + ' 지점 개설 지연',
          '금수로 세계 은행 지점 지연: ' + host + ' 기한 턴: ' + event.newTurn + '.',
          art('icons', 'gold'), event.civId === player, [event.civId, event.targetCivId], false, { historyOnly: true, victoryPath: 'economic' });
        break;
      }
      case 'BRANCH_OPENED': {
        const actor = event.civId === player ? 'You' : nation(state, event.civId).name;
        const host = event.targetCivId === player ? '당신의 수도' : nation(state, event.targetCivId).name + '의 수도';
        report(actor + ' 세계 은행 지점 개설: ' + host,
          '지점이 설립되었습니다.',
          art('icons', 'gold'), event.civId !== player, [event.civId, event.targetCivId], false, { historyOnly: true, victoryPath: 'economic' });
        break;
      }
      case 'BRANCH_CLOSED': {
        const actor = event.civId === player ? 'Your' : nation(state, event.civId).name + '’s';
        const host = event.targetCivId === player ? '당신의 수도' : nation(state, event.targetCivId).name + '의 수도';
        report(actor + ' 개설 중 지점 폐쇄: ' + host,
          event.reason === 'war' ? '전쟁으로 지점 개설이 취소되었습니다.' : '개최국이 개설 중인 지점을 추방했습니다.',
          art('icons', 'gold'), event.civId === player, [event.civId, event.targetCivId], false, { historyOnly: true, victoryPath: 'economic' });
        break;
      }
      case 'UN_VETOED': {
        const actor = event.civId === player ? 'You' : nation(state, event.civId).name;
        const target = event.targetCivId === player ? 'your' : nation(state, event.targetCivId).name + '’s';
        report(actor + ' 거부권 행사: ' + target + ' 국제 연합 투표',
          '국제 연합 총회 투표 지연 턴: ' + event.newTurn + '.',
          art('icons', 'culture'), event.targetCivId === player, [event.civId, event.targetCivId], false, { historyOnly: true, victoryPath: 'cultural' });
        break;
      }
      case 'SPY_RESOLVED': {
        if (!event.success || !event.launchDelayed) break;
        const actor = event.civId === player ? '당신의 간첩' : nation(state, event.civId).name + '의 간첩';
        const target = event.rivalId === player ? 'your' : nation(state, event.rivalId).name + '’s';
        report(actor + ' 방해 공작: ' + target + ' 우주선',
          '비행 지연: ' + event.launchDelayed + '턴.',
          art('icons', 'victory'), event.rivalId === player, [event.civId, event.rivalId], false, { historyOnly: true, victoryPath: 'tech' });
        break;
      }
    }
  }
  return notices;
}
