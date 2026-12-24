import { searchLabels } from './search-labels.js';
import { getStatLabel, getItemLabel } from './stat-labels.js';
import { formatSnapshotValue, itemValue, extraItemValues, snapshotCounts } from './snapshot-view.js';
import { showGrowth, clearGrowth } from './growth-ui.js';
import { initContentUI, setContentAccount } from './content-ui.js';
import { initStateInputs, setStateAccount } from './state-inputs.js';
import { initSpecEfficiency } from './spec-efficiency-ui.js';
import { initUnifiedGrowth, setUnifiedAccount } from './unified-growth-ui.js';

const $ = id => document.getElementById(id);
let account = null;
let master = null;
let requestNumber = 0;
let controller;
const labelsReady = fetch('../new-world/data.json').then(response => response.ok ? response.json() : null).then(data => { master = data; }).catch(() => {});

function element(tag, text, className = '') {
  return Object.assign(document.createElement(tag), { textContent: text, className });
}
function clearAccount() {
  clearGrowth();
  setContentAccount(null);
  void setStateAccount(null);
  void setUnifiedAccount(null);
  account = null;
  $('account').hidden = true;
  $('snapshot-view').hidden = true;
  $('empty-state').hidden = false;
  $('export-snapshot').disabled = true;
}
function table(target, headings, rows) {
  const node = document.createElement('table');
  const head = document.createElement('thead'); const headingRow = document.createElement('tr');
  headings.forEach(title => { const cell = element('th', title); cell.scope = 'col'; headingRow.append(cell); });
  head.append(headingRow); node.append(head);
  const body = document.createElement('tbody');
  rows.forEach(values => { const row = document.createElement('tr'); values.forEach(value => row.append(element('td', String(value)))); body.append(row); });
  node.append(body);
  $(target).replaceChildren(rows.length ? node : element('p', '해당 항목이 없습니다.', 'empty'));
}
function showGroup() {
  if (!account) return;
  const key = $('group-select').value;
  const search = $('item-search').value.trim().toLowerCase();
  const entries = Object.entries(account.snapshot.g[key] || {});
  const rows = entries.map(([id, item]) => ({ id, item, name: getItemLabel(key, id, master) }))
    .filter(row => searchLabels(row.id, row.name).includes(search));
  $('group-count').textContent = `${rows.length} / ${entries.length}개`;
  $('group-note').textContent = '일부 항목은 현재 레벨이 아닌 최고 기록입니다. 표시된 상한은 서버 통계 기준이며, 생략된 값은 미제공으로 표시합니다. 추가 값은 원본 키와 함께 표시하며 필드 의미를 임의로 해석하지 않습니다.';
  table('group-table', ['항목', '항목 ID', '기본 수치·완료 상태', '상한', '추가 값 (원본 키)'], rows.map(({ id, item, name }) => [
    name, id, itemValue(item), formatSnapshotValue(item.c), extraItemValues(item),
  ]));
}
function renderAccount(data) {
  account = data;
  setContentAccount(data);
  void setStateAccount(data);
  void setUnifiedAccount(data);
  const snapshot = data.snapshot;
  const counts = snapshotCounts(snapshot);
  $('account-name').textContent = data.nickname || data.communityId;
  $('account-id').textContent = `커뮤니티 ID ${data.communityId} · 통계 버전 ${snapshot.v}`;
  const at = new Date(data.snapshotAt);
  const ageMinutes = Math.max(0, Math.floor((Date.now() - at.getTime()) / 60000));
  const dateOptions = { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' };
  $('snapshot-time').textContent = `통계 갱신 ${at.toLocaleString('ko-KR', dateOptions)} KST · ${ageMinutes}분 전`;
  $('snapshot-time').classList.toggle('stale', ageMinutes > 60);
  $('retrieved-time').textContent = `조회 ${new Date(data.retrievedAt).toLocaleString('ko-KR', dateOptions)} KST${ageMinutes > 60 ? ' · 1시간 이상 지난 통계입니다.' : ''}`;
  $('coverage').replaceChildren(...[
    ['재화', counts.currencies], ['보너스', counts.bonuses], ['기록', counts.records], ['분야', counts.groups], ['육성 항목', counts.items],
  ].map(([title, count]) => { const box = document.createElement('div'); box.append(element('strong', count.toLocaleString('ko-KR')), element('span', title)); return box; }));
  $('currency-cards').replaceChildren(...['Power', 'Gold', 'SciencePoint', 'Ether'].map(key => {
    const card = document.createElement('div'); card.className = 'stat-card';
    card.append(element('span', getStatLabel('c', key)), element('strong', formatSnapshotValue(snapshot.c[key])), element('small', key));
    return card;
  }));
  table('currency-table', ['재화', '보유량', '원본 키'], Object.entries(snapshot.c).map(([key, value]) => [getStatLabel('c', key), formatSnapshotValue(value), key]));
  table('bonus-table', ['보너스', '서버 값', '원본 키'], Object.entries(snapshot.b).map(([key, value]) => [getStatLabel('b', key), formatSnapshotValue(value), key]));
  table('record-table', ['진행 기록', '기본 수치·완료 상태', '추가 값 (원본 키)', '원본 키'], Object.entries(snapshot.r).map(([key, value]) => [getStatLabel('r', key), itemValue(value), extraItemValues(value, ['n', 'w', 'd']), key]));
  $('record-count').textContent = `${counts.records}개`;
  $('bonus-count').textContent = `${counts.bonuses}개`;
  $('group-select').replaceChildren(...Object.keys(snapshot.g).map(key => new Option(`${getStatLabel('g', key)} (${Object.keys(snapshot.g[key]).length})`, key)));
  if (Object.hasOwn(snapshot.g, 'weapon_levels')) $('group-select').value = 'weapon_levels';
  $('item-search').value = '';
  $('unlock-list').replaceChildren(element('p', `해금: ${(snapshot.u || []).join(', ') || '미제공'}`), element('p', `확장: ${(snapshot.x || []).join(', ') || '미제공'}`));
  $('account').hidden = false; $('snapshot-view').hidden = false; $('empty-state').hidden = true;
  $('export-snapshot').disabled = false;
  showGroup();
  void showGrowth(data);
}

$('lookup-form').addEventListener('submit', async event => {
  event.preventDefault();
  const id = $('community-id').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(id)) return;
  const sequence = ++requestNumber;
  controller?.abort(); controller = new AbortController();
  const currentController = controller;
  const timer = setTimeout(() => currentController.abort(), 60000);
  clearAccount();
  $('lookup-button').disabled = true;
  $('lookup-status').className = '';
  $('lookup-status').textContent = `${id}의 공개 통계를 불러오는 중입니다…`;
  $('community-id').value = id;
  try {
    const response = await fetch(`/api/community-stats?id=${encodeURIComponent(id)}`, { signal: currentController.signal, cache: 'no-store' });
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) throw new Error('현재 주소에는 자동 조회 서버가 연결되어 있지 않습니다. 조회 서버가 실행 중인지 확인하세요.');
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.message || '통계를 가져오지 못했습니다.');
    await labelsReady;
    if (sequence !== requestNumber) return;
    renderAccount(data);
    $('lookup-status').textContent = `${data.communityId} · 실제 서버 통계를 불러왔습니다.`;
    const url = new URL(location.href); url.searchParams.set('id', id); history.replaceState(null, '', url);
  } catch (error) {
    if (sequence !== requestNumber) return;
    $('lookup-status').className = 'error';
    $('lookup-status').textContent = error.name === 'AbortError' ? '조회 시간이 초과되었습니다. 잠시 후 다시 시도하세요.' : error.message;
  } finally {
    clearTimeout(timer);
    if (sequence === requestNumber) $('lookup-button').disabled = false;
  }
});
$('community-id').addEventListener('input', () => {
  ++requestNumber; controller?.abort(); clearAccount();
  $('lookup-button').disabled = false;
  $('lookup-status').className = '';
  $('lookup-status').textContent = '입력한 ID의 스펙을 불러오세요.';
});
$('group-select').addEventListener('change', showGroup);
$('item-search').addEventListener('input', showGroup);
$('export-snapshot').addEventListener('click', () => {
  if (!account) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(account, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = `brick-${account.communityId}-${account.snapshotAt.slice(0, 10)}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

initContentUI();
// Overrides in the optional legacy forge tool belong to that tool only.
// Shared recommendation/comparison inputs are owned by unified-growth-ui.
initStateInputs(data => { void showGrowth(data); });
initSpecEfficiency();
initUnifiedGrowth();
const initialId = new URLSearchParams(location.search).get('id');
if (initialId && /^[A-Za-z0-9]{6}$/.test(initialId)) {
  $('community-id').value = initialId.toUpperCase();
  $('lookup-form').requestSubmit();
}
