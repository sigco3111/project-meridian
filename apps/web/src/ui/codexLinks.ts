import { CIV_LIST } from '@meridian/content';
import { art, articleKey, entries } from './codexEntries.js';

const terms = new Map<string, string>();
const researchTerms = new Map<string, string>();
const normalize = (name: string) => name.toLowerCase().replaceAll('’', "'");
function term(name: string, key: string) {
  terms.set(normalize(name), key);
}

for (const entry of entries.values()) {
  const name = normalize(entry.name);
  if (entry.key.startsWith('techs/')) researchTerms.set(name, entry.key);
  // Units, buildings and governments precede their namesake research articles.
  if (!terms.has(name)) term(entry.name, entry.key);
  if (entry.category === 'units' || entry.key.startsWith('buildings/')) {
    for (const name of entry.name.split(' / ')) {
      term(name, entry.key);
      if (name.endsWith('man')) term(name.slice(0, -3) + 'men', entry.key);
      else if (/[^aeiou]y$/i.test(name)) term(name.slice(0, -1) + 'ies', entry.key);
      else if (!name.endsWith('s')) term(name + 's', entry.key);
    }
  }
}
for (const civ of CIV_LIST) {
  term(civ.leader, 'civs/' + civ.id);
  term(civ.alwaysOnTrait.name, 'civs/' + civ.id);
}
for (const [guide, names] of Object.entries({
  groups: ['군단', '군단 편성', '병력 집결', '자리 바꾸기'],
  combat: ['전투', '도시 민병대', '베테랑 계급', '공성', '유닛 업그레이드'],
  healing: ['방어 태세', '치유', '휴식'],
  borders: ['충성심', '충성심 전향', '문화 국경', '위인', '문화 이정표', '문화'],
  roads: ['도로', '철도', '전략 자원', '사치품'],
  diplomacy: ['외교', '교역 협정', '첩보', '전쟁 피로', '전쟁광', '평화 조약', '규탄', '사절단', '우호', '동맹'],
  production: ['즉시 구매', '생산 대기열', '구식 유닛'],
  victory: ['승리', '정복', '우주 비행', '경제 승리', '문화 승리', '도시 프로그램'],
  research: ['연구 통찰', '통찰', '정부', '연구'],
  growth: ['인구 성장', '행복도 상한', '행복도', '타일 개선'],
  transport: ['승선', '상륙', '수송'],
  treasury: ['금고', '유지비'],
})) for (const name of names) term(name, 'mechanics/' + guide);

const pattern = new RegExp('(?<![\\p{L}\\p{N}_])(?:' + [...terms.keys()]
  .sort((a, b) => b.length - a.length)
  .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll("'", "['’]"))
  .join('|') + ')(?![\\p{L}\\p{N}_])', 'giu');

export function* codexMentions(text: string) {
  for (const match of text.matchAll(pattern)) {
    const name = normalize(match[0]);
    let key = terms.get(name)!;
    // Saved chronicles store prose. "University discovered" is the technology,
    // while the University listed among its rewards is the building.
    const research = researchTerms.get(name);
    if (research && research !== key) {
      const before = text.slice(0, match.index);
      const after = text.slice(match.index! + match[0].length);
      if (/(?:연구\S*\s*|후속 기술\s+[^.!?]*)$/i.test(before) ||
        /^\s*(?:발견|연구|통찰)/i.test(after)) key = research;
    }
    yield { key, label: match[0], index: match.index! };
  }
}

export function codexLink(key: string, label = entries.get(key)!.name) {
  const link = document.createElement('a');
  link.className = 'codex-ref';
  link.href = '#codex/' + key.split('/').map(encodeURIComponent).join('/');
  link.dataset.codex = key;
  link.setAttribute('aria-haspopup', 'dialog');
  const {description} = entries.get(key)!;
  link.dataset.tip = description.length <= 180 ? description : description.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? description;
  link.textContent = label;
  return link;
}

export function codexBook(key: string) {
  const link = codexLink(key);
  const icon = document.createElement('img');
  icon.src = art('codex', 'codex_button');
  const name = entries.get(key)!.name;
  icon.alt = '대백과에서 열기: ' + name;
  link.dataset.tip = name + ' · ' + link.dataset.tip;
  link.classList.add('codex-book');
  link.replaceChildren(icon);
  return link;
}

// Action controls keep their primary behavior. Render their article references
// alongside the action (e.g. a research card) or in the selected item's detail.
const skip = 'a,button,input,textarea,select,summary,script,style,svg,canvas,[contenteditable],cartography-dropdown,[role=tooltip],#surprise-war,#tile-readout,#interface-tour,.codex-sidebar,#codex-modal article header,.save-row strong,.dip-good,#city-name,.outcome-hero,#report-nav,#result-nations,#record-legend,#record-table,#nation-table';

function annotate(node: Text) {
  const parent = node.parentElement;
  if (!parent || !/\p{L}/u.test(node.data) || parent.closest(skip)) return;
  const self = parent.closest<HTMLElement>('article[data-entry]')?.dataset.entry;
  const text = node.data;
  let end = 0;
  const fragment = document.createDocumentFragment();
  for (const { key, label, index } of codexMentions(text)) {
    if (key === self) continue;
    fragment.append(text.slice(end, index), codexLink(key, label));
    end = index + label.length;
  }
  if (end) {
    fragment.append(text.slice(end));
    node.replaceWith(fragment);
  }
}

export function bindCodexLinks(open: (key: string) => void) {
  function scan(node: Node) {
    if (!node.isConnected) return;
    if (node instanceof Text) return annotate(node);
    if (!(node instanceof HTMLElement) || node.closest(skip)) return;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    nodes.forEach(annotate);
  }
  scan(document.body);
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') scan(record.target);
      else record.addedNodes.forEach(scan);
    }
  }).observe(document.body, { childList: true, characterData: true, subtree: true });
  document.addEventListener('click', event => {
    const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[data-codex]');
    if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    link.focus({ preventScroll: true });
    open(link.dataset.codex!);
  });
  function readAddress() {
    if (!location.hash.startsWith('#codex/')) return;
    let key: string;
    try { key = articleKey(decodeURIComponent(location.hash.slice(7))); } catch { return; }
    if (entries.has(key)) open(key);
  }
  window.addEventListener('hashchange', readAddress);
  readAddress();
}
