import { mapRequest, routeOverlay, labelPoint } from './routeRendererAdapter.js';
import { validateResult } from './routeValidator.js';

const $ = id => document.getElementById(id);
const modes = ['min_area', 'min_distance'];
const names = { min_area: '연결로 최소화', min_distance: '이동 거리 최소화' };
const statuses = { optimal: '최적해 증명', feasible: '최적 미증명', timeout: '시간 초과', infeasible: '경로 없음', error: '계산 오류' };
const runButtons = document.querySelectorAll('[data-run]');
const memory = new Map();
let map, active, view, selected, results;

function key(mode) {
  return ['pioneers-v2', map.event.Number, map.event.Seed, map.Difficulty, mode].join(':');
}

function load(mode) {
  const id = key(mode);
  if (memory.has(id)) return memory.get(id);
  try {
    const result = JSON.parse(localStorage.getItem(id));
    if (result?.verified && result.mode === mode && validateResult(mapRequest(map, mode), result)) return result;
  } catch { /* Storage can be unavailable or contain an obsolete result. */ }
}

function draw() {
  const frame = $('panel-' + map.Difficulty).querySelector('svg');
  frame.querySelector('.route-overlay')?.remove();
  const details = $('route-details');
  details.replaceChildren();
  const result = results[view];
  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.disabled = btn.dataset.view !== 'none' && !results[btn.dataset.view];
    btn.setAttribute('aria-pressed', String(btn.dataset.view === view));
  });
  if (!result) return;
  const request = mapRequest(map, view);
  const route = result.mineRoutes.find(r => r.mineId === selected);
  frame.insertAdjacentHTML('beforeend', routeOverlay(request, result, route));
  if (!route) {
    details.textContent = '노란색은 연결로, 하늘색은 광산, 분홍색은 마법진입니다. 광산을 눌러 방문 순서를 확인하세요.';
    return;
  }
  const coord = p => labelPoint(p, map.Size);
  const order = route.magicVisitOrder.map(id => coord(request.magicCircles.find(c => c.id === id)));
  const reset = document.createElement('button');
  reset.textContent = '전체 경로';
  reset.onclick = () => { selected = null; draw(); };
  const steps = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = '이동 경로 전체 보기';
  steps.append(summary, route.path.map(coord).join(' → '));
  details.append(`광산 ${coord(route.path[0])} · ${route.distance}칸 (최단 ${route.minimumDistance}칸) · 마법진 ${order.join(' → ')} `, reset, steps);
}

function display() {
  const available = modes.filter(mode => results[mode]);
  $('route-results').hidden = !available.length;
  const table = $('route-table');
  table.replaceChildren();
  const rows = [
    ['점유 칸', r => r.occupiedTileCount], ['연결로 칸', r => r.roadTileCount],
    ['연결 구간', r => r.physicalEdgeCount], ['총 이동 거리', r => r.totalDistance],
    ['광산당 평균', r => (r.totalDistance / r.mineRoutes.length).toFixed(2)],
    ['최단 대비 증가', r => '+' + r.distanceOverhead],
    ['경로 검증', () => '통과'], ['최적성', r => statuses[r.status]],
    ['계산 시간', r => (r.solver.elapsedMs / 1000).toFixed(2) + '초'],
  ];
  if (available.some(m => results[m].solver.bestBound != null || results[m].solver.mipGap != null)) {
    rows.push(['계산 단계', r => r.solver.stage === 'distance' ? '거리' : '점유 칸'],
      ['하한', r => r.solver.bestBound?.toFixed(2) ?? '—'],
      ['최적해 오차', r => r.solver.mipGap == null ? '—' : (r.solver.mipGap * 100).toFixed(2) + '%']);
  }
  for (const [title, read] of [['지표', r => names[r.mode]], ...rows]) {
    const row = table.insertRow();
    for (const [i, value] of [title, ...available.map(m => read(results[m]))].entries()) {
      const cell = document.createElement(!i || !row.rowIndex ? 'th' : 'td');
      cell.textContent = value;
      row.append(cell);
    }
  }
  draw();
}

function stop() {
  if (!active) return;
  active.worker.terminate();
  clearTimeout(active.timer);
  active = null;
  runButtons.forEach(b => b.disabled = false);
  $('cancel-route').hidden = true;
}

function run([mode, ...rest], previous = '') {
  const request = mapRequest(map, mode);
  const prefix = previous + names[mode] + ' · ';
  const report = msg => $('route-status').textContent = prefix + msg;
  const started = performance.now();
  let incumbent;
  function finish(result, note = '') {
    stop();
    let msg = statuses[result?.status] || statuses.error;
    if (result?.verified && ['optimal','feasible','timeout'].includes(result.status)) {
      try {
        validateResult(request, result);
        if (result.mode !== mode) throw new Error();
        results[mode] = result;
        memory.set(key(mode), result);
        try { localStorage.setItem(key(mode), JSON.stringify(result)); } catch { msg += ' (이번 창에만 저장)'; }
        view = mode;
        selected = null;
        display();
        if (result.status === 'timeout') msg += ' (검증된 경로, 최적 미증명)';
      } catch { msg = '경로 검증 실패'; }
    } else if (results[mode]) msg += ' (이전 결과 유지)';
    msg += note;
    report(msg);
    if (rest.length) run(rest, prefix + msg + ' / ');
  }
  report('계산 중…');
  let worker;
  try { worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); }
  catch { finish({ status: 'error' }); return; }
  active = { worker };
  runButtons.forEach(b => b.disabled = true);
  $('cancel-route').hidden = false;
  function fallback(status) {
    if (worker !== active?.worker) return;
    if (!incumbent) return finish({ status });
    const result = { ...incumbent, status: status === 'timeout' ? status : 'feasible',
      solver: { ...incumbent.solver, elapsedMs: performance.now() - started, secondaryOptimal: false } };
    finish(result, status === 'error' ? ' (계산 오류로 검증된 초기 경로 표시)' : '');
  }
  active.timer = setTimeout(() => fallback('timeout'), request.settings.timeLimitSeconds * 1000 + 500);
  worker.onerror = () => fallback('error');
  worker.onmessage = ({ data }) => {
    if (worker !== active?.worker) return;
    if (data.type === 'progress') report(data.message);
    if (data.type === 'incumbent') incumbent = data.result;
    if (data.type === 'result') {
      if (data.result.status === 'error' || (data.result.status === 'timeout' && !data.result.verified)) fallback(data.result.status);
      else finish(data.result);
    }
  };
  worker.postMessage(request);
}

export function setRouteMap(next) {
  if (next === map) return;
  stop();
  map = next;
  $('routes').hidden = !map;
  $('route-status').textContent = '';
  if (!map) return;
  results = Object.fromEntries(modes.map(mode => [mode, load(mode)]));
  selected = null;
  view = modes.find(mode => results[mode]) || 'none';
  display();
}

runButtons.forEach(btn => btn.onclick = () => {
  const mode = btn.dataset.run;
  if (mode !== 'compare') return run([mode]);
  const missing = [...modes].reverse().filter(m => !results[m]);
  if (missing.length) run(missing);
  else {
    $('route-status').textContent = '저장된 두 결과를 비교합니다.';
    view = 'min_area'; selected = null; display();
  }
});
$('cancel-route').onclick = () => { stop(); $('route-status').textContent = '계산을 중지했습니다.'; };
document.querySelectorAll('[data-view]').forEach(btn => btn.onclick = () => {
  view = btn.dataset.view; selected = null; draw();
});
function inspect(event) {
  const tile = event.target.closest('.tile');
  if (!tile || !map || !results[view]) return;
  const mine = mapRequest(map, view).mines.find(p => p.y * map.Size + p.x === Number(tile.dataset.cell));
  if (mine) { selected = selected === mine.id ? null : mine.id; draw(); }
}
document.querySelector('main').addEventListener('click', inspect);
document.querySelector('main').addEventListener('keydown', e => { if (['Enter',' '].includes(e.key)) inspect(e); });
