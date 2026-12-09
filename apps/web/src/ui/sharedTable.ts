import { CIV_LIST, CIVS_BY_ID } from '@meridian/content';
import { applyCommand, isEliminated, seatPerspective, type GameState, type PlayerCommand } from '@meridian/sim-core';
import { startMatch, submitTurn, type Match } from '../sharedMatch.js';
import { deleteCompressedJson, loadCompressedJson, saveCompressedJson } from '../storage/saveStore.js';
import { campaignEvents, type HistoryEntry } from './eventHistory.js';
import type { CartographyDropdown } from './CartographyDropdown.js';
import './sharedTable.css';

interface Table { id:string; token?:string; nations:string[] }
interface LocalMatch extends Match { revision:number }
interface Status {
  revision:number; seat:number; active:number; phase:'lobby'|'playing'|'finished'; turn:number;
  nations:string[]; code:string; state?:GameState; history?:HistoryEntry[]; recapCount?:number;
}
export interface SharedSession {
  id:string;
  takeRecap:() => HistoryEntry[];
  label:string; showRoster:() => void; record:(order:PlayerCommand) => void; finish:() => Promise<void>;
}
type Launch = {state:GameState; history:HistoryEntry[]; shared:SharedSession};
const prefix = 'meridian.table.';
const desktopLauncher = location.hostname === '127.0.0.1' && location.port === '47931' && new URLSearchParams(location.search).has('desktop');
const online = location.protocol === 'https:' || desktopLauncher || (import.meta.env.DEV && import.meta.env.VITE_ROOM_TEST === '1');
const roomsBase = desktopLauncher || (import.meta.env.DEV && import.meta.env.VITE_ROOM_TEST === '1')
  ? '/rooms/v1/'
  : 'https://project-meridian-11s.pages.dev/rooms/v1/';
function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(prefix + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const tables = (): Table[] => {
  const parsed = readJson<unknown>('seats', []);
  return Array.isArray(parsed) ? parsed.filter((t): t is Table => !!t && typeof (t as Table).id === 'string' && Array.isArray((t as Table).nations)) : [];
};
const save = (key:string,value:unknown) => localStorage.setItem(prefix+key,JSON.stringify(value));
const remember = (table:Table) => save('seats',[table,...tables().filter(t => t.id !== table.id)]);
async function loadLocal(id: string): Promise<LocalMatch | null> {
  const stored = await loadCompressedJson<LocalMatch>(id);
  if (stored) return stored;
  const legacy = readJson<LocalMatch | null>(id, null);
  if (legacy) {
    await saveCompressedJson(id, legacy);
    localStorage.removeItem(prefix + id);
  }
  return legacy;
}
async function saveLocal(id: string, match: LocalMatch): Promise<void> {
  await saveCompressedJson(id, match);
  localStorage.removeItem(prefix + id);
}
const name = (nation:string) => CIVS_BY_ID[nation]?.name ?? nation;
const portrait = (nation:string) => '/assets/diplomacy/'+nation+'.webp';
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,'0')).join('');
async function request(path:string,token:string,body?:unknown): Promise<Status> {
  const response = await fetch(roomsBase+path,{method:body ? 'POST':'GET', cache:'no-store', credentials:'omit',
    headers:{Authorization:'Bearer '+token,...(body ? {'Content-Type':'application/json'}:{})},
    body:body ? JSON.stringify(body):undefined, signal:AbortSignal.timeout(12000)});
  const data = await response.json().catch(()=>null);
  if (!response.ok || !data?.code) throw new Error(data?.error || '방 서비스를 사용할 수 없습니다. 잠시 후 다시 시도하세요.');
  return data;
}
async function localStatus(table:Table, includeState:boolean): Promise<Status> {
  const game = await loadLocal(table.id);
  if (!game) throw new Error('이 캠페인은 더는 이 기기에 저장되어 있지 않습니다.');
  const ended = !!game.state.winner || game.state.civs.slice(0,table.nations.length).every(c=>isEliminated(game.state,c));
  const winnerSeat = game.state.civs.findIndex(c => c.id === game.state.winner?.civId);
  const seat = ended ? (winnerSeat >= 0 && winnerSeat < table.nations.length ? winnerSeat : 0) : game.state.activeCivIndex;
  return {code:table.id,seat,active:seat,revision:game.revision,nations:table.nations,turn:game.state.turn,
    phase:ended ? 'finished':'playing',
    ...(includeState ? {state:seatPerspective(game.state,seat),history:game.journals[seat],recapCount:game.recapCounts?.[seat]}:{})};
}

export function bindSharedTable(enter:(game:Launch)=>void) {
  const dialog = document.querySelector<HTMLDialogElement>('#shared-table')!;
  const body = document.getElementById('table-body')!, message = document.getElementById('table-message')!;
  const close = document.getElementById('table-close')!;
  let timer = 0, screen = 0;
  function heading(title:string,kicker='캠페인 테이블',nation?:string) {
    screen++;
    clearTimeout(timer);
    body.replaceChildren();
    message.textContent='';
    document.getElementById('table-kicker')!.textContent=kicker;
    document.getElementById('table-title')!.textContent=title;
    document.querySelector<HTMLImageElement>('#table-portrait')!.src=nation ? portrait(nation):'/assets/title/rose.webp';
  }
  function text(tag:string,copy:string) {
    const el=document.createElement(tag); el.textContent=copy; body.append(el); return el;
  }
  function button(copy:string, work:()=>void|Promise<void>, primary=false) {
    const el=document.createElement('button');
    el.className='hud-btn'+(primary ? ' hud-btn-primary':''); el.textContent=copy;
    el.onclick=async () => {
      if (el.disabled) return;
      el.disabled=true; body.inert=true; close.setAttribute('aria-disabled','true'); message.textContent='';
      try { await work(); } catch(e) {message.textContent=e instanceof Error ? e.message:'다시 시도해 주세요.';}
      finally {el.disabled=false;body.inert=false;close.removeAttribute('aria-disabled');}
    };
    body.append(el); return el;
  }
  function nationField(label:string,exclude:string[] = []) {
    const field=document.createElement('cartography-dropdown') as CartographyDropdown;
    text('strong',label); body.append(field);
    field.configure(label,CIV_LIST.filter(c=>!exclude.includes(c.id)).map(c=>[c.id,c.name,portrait(c.id)]));
    return field;
  }
  function roster(nations:string[], roles?:string[]) {
    const list=document.createElement('ul'); list.className='table-roster'; list.setAttribute('aria-label','착석한 문명');
    nations.forEach((n,i)=>{
      const item=document.createElement('li'),head=document.createElement('img'),copy=document.createElement('span'),role=document.createElement('small');
      head.src=portrait(n);head.alt='';role.textContent=roles?.[i] ?? (i===0 ? '호스트':'플레이어 '+(i+1));
      copy.append(name(n),role);item.append(head,copy);list.append(item);
    });
    body.append(list);
  }
  function launch(table:Table,s:Status) {
    let state=s.state!;
    let history=[...(s.history ?? [])];
    const recapKey=table.id+'.recap.'+s.seat;
    let recap=s.recapCount ? history.slice(-s.recapCount) : [];
    const draftKey=table.id+'.draft.'+s.seat;
    const draft=readJson<{revision?:number; orders?:PlayerCommand[]} | null>(draftKey, null);
    let orders:PlayerCommand[] = draft?.revision === s.revision && Array.isArray(draft.orders) ? draft.orders : [];
    for (const order of orders) {
      const result=applyCommand(state,order);
      if (result.events.some(e=>e.type==='COMMAND_REJECTED')) {
        // Clear stale or incompatible drafts instead of permanently locking the player out of their seat.
        localStorage.removeItem(prefix + draftKey);
        state = s.state!;
        history = [...(s.history ?? [])];
        orders = [];
        break;
      }
      history.push(...campaignEvents(state,result.nextState,result.events).records);
      state=result.nextState;
    }
    const shared:SharedSession={
      id:table.id,
      takeRecap() {
        if (!recap.length || readJson<number>(recapKey,-1) === s.revision) return [];
        const entries = recap;
        recap = [];
        try { save(recapKey,s.revision); } catch { /* Keep the recap available once in this session. */ }
        return entries;
      },
      label:(table.token ? '방 '+table.id : '핫시트')+' · '+name(s.nations[s.seat]!),
      showRoster() {
        heading('캠페인 테이블',table.token ? '방 '+table.id : '핫시트',s.nations[s.seat]);
        const nations=state.civs.filter(c=>c.templateId!=='barbarians');
        roster(nations.map(c=>c.templateId),nations.map((c,i)=>isEliminated(state,c) ? '멸망' :
          i===s.seat ? '내 자리' : i<s.nations.length ? '플레이어 '+(i+1) : 'AI'));
        text('p','턴 종료는 도감을 다음 플레이어에게 넘깁니다. 미완료 명령은 이 브라우저에 남습니다.');
        close.setAttribute('aria-label','캠페인 테이블 닫기');
        dialog.showModal();
      },
      record(order) {
        if (orders.length >= 256) throw new Error('명령서가 가득 찼습니다. 턴을 끝내 보내세요.');
        const updated=[...orders,order];
        if (JSON.stringify(updated).length>90*1024) throw new Error('명령서가 가득 찼습니다. 턴을 끝내 보내세요.');
        save(draftKey,{revision:s.revision,orders:updated});
        orders.push(order);
      },
      async finish() {
        if (table.token) {
          await request(table.id+'/turn',table.token,{revision:s.revision,orders});
        } else {
          await navigator.locks.request(prefix+table.id, async () => {
            const game = await loadLocal(table.id);
            if (!game || game.revision !== s.revision) return;
            await saveLocal(table.id,{...submitTurn(game,s.seat,orders),revision:s.revision+1});
          });
        }
        sessionStorage.setItem(prefix+'handoff',table.id);
        document.body.classList.add('table-handoff');
        location.reload();
      },
    };
    dialog.close();
    enter({state,history,shared});
  }
  async function visit(table:Table) {
    heading(table.token ? '방 '+table.id : '도감 넘기기');
    const generation=screen;
    async function refresh() {
      let s:Status;
      try {s=table.token ? await request(table.id,table.token) : await localStatus(table,false);}
      catch(e) {
        if (screen !== generation) return;
        message.textContent=e instanceof Error ? e.message:'연결이 끊겼습니다.';
        timer=window.setTimeout(refresh,12000);
        return;
      }
      if (screen !== generation || !dialog.open) return;
      const ready=s.phase !== 'lobby' && (s.phase === 'finished' || s.active===s.seat);
      const fingerprint=[s.phase,s.revision,s.active,...s.nations].join('/');
      if (body.dataset.tableState !== fingerprint || !body.children.length) {
        body.replaceChildren();body.dataset.tableState=fingerprint;
        const nation=s.nations[s.seat]!;
        document.querySelector<HTMLImageElement>('#table-portrait')!.src=portrait(nation);
        document.getElementById('table-kicker')!.textContent=table.token ? '비공개 캠페인 · '+name(nation) : '핫시트 · 턴 '+s.turn;
        document.getElementById('table-title')!.textContent=table.token ? '방 '+table.id : '넘기기: '+name(nation);
        if (s.phase==='lobby') {
          text('p','친구들과 코드를 공유하세요. 모두 착석하면 호스트가 시작합니다.');
          text('strong',s.nations.length+' / 6명 착석');
          roster(s.nations);
          button('방 코드 복사',async()=>{await navigator.clipboard.writeText(table.id);message.textContent='방 코드가 복사되었습니다.';});
          if (s.seat===0 && s.nations.length>=2) button('캠페인 시작 · AI '+(6-s.nations.length)+'',async()=>{
            await request(table.id+'/start',table.token!,{}); await visit(table);
          },true);
        } else {
          text('p',s.phase==='finished' ? '캠페인이 끝났습니다.' : ready ? (table.token ?
            '턴 명령 마감: '+s.turn+'.' : '기기를 건넬 플레이어: '+name(nation)+'. 준비되면 지도를 여세요.') :
            name(s.nations[s.active]!)+'이(가) 턴 진행 중: '+s.turn+'. 이 브라우저로 나중에 돌아올 수 있습니다.');
          if (ready) button(s.phase==='finished' ? '결과 보기' : '내 지도 열기',async () => {
            const play=table.token ? await request(table.id+'/play',table.token) : await localStatus(table,true);
            if (!play.state || play.seat !== s.seat || play.revision !== s.revision) return visit(table);
            launch(table,play);
          },true);
        }
      }
      if (!ready && table.token) timer=window.setTimeout(refresh,document.hidden ? 30000:6000);
    }
    await refresh();
  }
  function setup(mode:'local'|'create'|'join') {
    heading(mode==='local' ? '핫시트' : mode==='create' ? '방 만들기':'방 참가');
    text('p',mode==='local' ? '이 기기에 2~6명이 자리합니다. AI가 나머지 문명을 이끕니다.' :
      mode==='create' ? '최대 5명의 친구를 초대하세요. 시작할 때 AI가 빈자리를 채웁니다. 방은 마지막 인계 후 30일간 유지됩니다.' :
      '호스트에게 받은 6자리 코드를 입력하세요. 이 브라우저가 자리를 기억합니다.');
    if (mode==='join') {
      const input=document.createElement('input');
      input.maxLength=6; input.autocomplete='off'; input.spellcheck=false; input.placeholder='방 코드'; input.setAttribute('aria-label','방 코드');
      input.oninput=()=>{input.value=input.value.toUpperCase().replace(/\s/g,'');}; body.append(input);
      const find=button('방 찾기',async()=>{
        const code=input.value.trim().toUpperCase();
        if (!/^[A-Z2-9]{6}$/.test(code)) throw new Error('6자리 방 코드를 입력하세요.');
        const known=tables().find(t=>t.id===code);
        if (known) return visit(known);
        const token=random();
        const listing=await request(code+'/seats',token);
        heading('방 '+code,'자리 선택');
        roster(listing.nations);
        const field=nationField('내 문명',listing.nations);
        button('자리 차지하기',async()=>{
          const s=await request(code+'/join',token,{nation:field.value});
          const table={id:code,token,nations:s.nations};
          remember(table);await visit(table);
        },true);
        button('뒤로',()=>setup('join'));
      },true);
      input.onkeydown=e=>{if(e.key==='Enter')find.click();};
      button('뒤로',home);input.focus();return;
    }
    const first=nationField(mode==='local' ? '플레이어 1':'내 문명');
    const fields=[first];
    if (mode==='local') {
      const second=nationField('플레이어 2');
      second.value=CIV_LIST.find(c=>c.id!==first.value)!.id;
      fields.push(second);
      const add=button('플레이어 추가',()=>{
        const taken=fields.map(f=>f.value);
        const f=nationField('플레이어 '+(fields.length+1));
        f.value=CIV_LIST.find(c=>!taken.includes(c.id))!.id;
        fields.push(f);
        add.before(f.previousElementSibling!,f);
        add.hidden=fields.length===6;
        remove.hidden=false;
      });
      const remove=button('마지막 플레이어 제거',()=>{
        const f=fields.pop()!;
        f.previousElementSibling!.remove();f.remove();add.hidden=false;remove.hidden=fields.length===2;
      });
      remove.hidden=true;
    }
    button(mode==='local' ? '핫시트 시작' : '비공개 방 만들기',async()=>{
      let table:Table;
      if (mode==='local') {
        const nations=fields.map(f=>f.value);
        if (new Set(nations).size!==nations.length) throw new Error('각 플레이어는 서로 다른 문명이 필요합니다.');
        table={id:'local-'+random().slice(0,12),nations};
        await saveLocal(table.id,{...startMatch(crypto.getRandomValues(new Uint32Array(1))[0]!,nations),revision:0});
      } else {
        const token=random();
        const s=await request('create',token,{nation:first.value});
        table={id:s.code,token,nations:s.nations};
      }
      remember(table);await visit(table);
    },true);
    button('뒤로',home);
  }
  function home() {
    heading('Multiplayer');
    text('p',online ? '방 코드로 친구와 플레이하거나, 한 기기에서 돌아가며 플레이하세요.' : '이 기기에서 돌아가며 라이벌 문명을 이끌어 보세요.');
    if (online) {button('방 만들기',()=>setup('create'),true);button('방 참가',()=>setup('join'));}
    button('핫시트',()=>setup('local'),!online);
    const saved=tables().filter(t=>online || !t.token);
    if (saved.length) text('h3','내 캠페인');
    for (const t of saved) {
      const title=t.token ? '방 '+t.id:t.nations.map(name).join(' & ');
      button(title,()=>visit(t));
      const remove=button('잊기',()=>{
        heading('이 캠페인을 잊을까요?');
        text('p',t.token ? '이 브라우저에서 이 자리를 지우면 방 접근이 끊깁니다: '+t.id+'.' : '저장된 핫시트 캠페인을 지웁니다: '+title+'.');
        button('캠페인 유지',home,true);
        button('캠페인 잊기',async()=>{
          save('seats',tables().filter(row=>row.id!==t.id));
          await deleteCompressedJson(t.id).catch(() => undefined);
          for (const key of [t.id,...Array.from({length:6},(_,i)=>[t.id+'.draft.'+i,t.id+'.recap.'+i]).flat()]) localStorage.removeItem(prefix+key);
          home();
        });
      });
      const row=document.createElement('div');row.className='table-saved';row.append(remove.previousElementSibling!,remove);body.append(row);
    }
  }
  close.onclick=()=>{if (!body.inert) dialog.close();};
  dialog.addEventListener('cancel',e=>{if (body.inert) e.preventDefault();});
  dialog.addEventListener('close',()=>{screen++;clearTimeout(timer);});
  document.getElementById('start-shared')!.onclick=()=>{dialog.showModal();home();};
  const id=sessionStorage.getItem(prefix+'handoff');
  sessionStorage.removeItem(prefix+'handoff');
  const previous=id && tables().find(t=>t.id===id);
  if (previous) {dialog.showModal();void visit(previous);}
}
