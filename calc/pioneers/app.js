import { generateMaps, currentSeason, seasonId, eventStatus, seasonAvailability } from './model.js';
import { renderMap, oreAssets } from './render-map.js';
import { setRouteMap } from './optimizer/routePanel.js';

const $ = id => document.getElementById(id);
const names = ['일반','어려움','극한'];
const fmt = value => new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));
let events = [], maps = [], difficulty = 2, selected = null, manualSeason = false, loading = false, fingerprint = '', boundaryTimer;
let checkedAt = null, stale = true;
const master = fetch('../new-world/data.json').then(r => { if(!r.ok) throw new Error('Master unavailable'); return r.json(); });
// Handle early rejection even while the event endpoint is still in flight.
master.catch(() => {});

for (const resource of Object.values(oreAssets)) {
  const span = document.createElement('span'), img = document.createElement('img');
  img.src = `assets/${resource.icon}.png`; img.alt = ''; span.append(img,resource.name); $('legend').append(span);
}

function chooseDifficulty(n, focus = false) {
  difficulty = n;
  setRouteMap(maps[n]);
  document.querySelectorAll('[data-difficulty]').forEach((tab,i) => {
    tab.setAttribute('aria-selected',String(i===n)); tab.tabIndex = i===n ? 0 : -1;
    $('panel-'+i).hidden = i!==n;
    if (focus && i===n) tab.focus();
  });
  $('detail').textContent = '지도의 칸을 누르면 좌표와 지형을 확인할 수 있어요.';
}
document.querySelectorAll('[data-difficulty]').forEach((tab,i) => {
  tab.onclick = () => chooseDifficulty(i);
  tab.onkeydown = e => {
    if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) {
      e.preventDefault(); chooseDifficulty(e.key==='Home'?0:e.key==='End'?2:(i+(e.key==='ArrowRight'?1:2))%3,true);
    }
  };
});
for (const [id, css, invert] of [['assets','plain',true],['coordinates','show-coordinates',false],['fog','show-fog',false]]) {
  $(id).onchange = e => document.body.classList.toggle(css,invert?!e.target.checked:e.target.checked);
}
document.querySelector('main').addEventListener('click', e => { const tile=e.target.closest('.tile'); if(tile) $('detail').textContent=tile.dataset.detail; });
document.querySelector('main').addEventListener('keydown', e => { const tile=e.target.closest('.tile'); if(tile && ['Enter',' '].includes(e.key)) {e.preventDefault();$('detail').textContent=tile.dataset.detail;} });

async function renderSeason() {
  const event = events.find(e => seasonId(e) === selected) || currentSeason(events);
  const availability = seasonAvailability(events);
  $('season-state').hidden = stale || availability === 'active';
  $('season-state').textContent = availability === 'upcoming'
    ? '현재 진행 중인 신세계가 없습니다. 다음 시즌 정보를 미리 확인했으며, 시작 시각에 자동 전환됩니다.'
    : '다음 신세계 공개를 기다리고 있습니다. 자동 확인은 계속되며, 새 시즌 정보가 공개되면 지도가 갱신됩니다.';
  clearTimeout(boundaryTimer);
  const boundaries = events.flatMap(e => [Date.parse(e.startAt),Date.parse(e.endAt)+1]).filter(t=>t>Date.now());
  if(boundaries.length) boundaryTimer = setTimeout(()=>{ if(!manualSeason) selected=null; renderSeason().catch(showMapError); refresh(); },Math.min(2_147_000_000,Math.max(100,Math.min(...boundaries)-Date.now()+100)));
  $('season').replaceChildren(...events.map(e=>new Option(`시즌 ${e.Number} · ${eventStatus(e)}`,seasonId(e))));
  $('season').disabled = !event;
  if(!event) {
    maps=[]; fingerprint=''; $('download').disabled=true;
    setRouteMap(null);
    document.querySelectorAll('.map-frame').forEach(el=>el.replaceChildren());
    $('season-title').textContent=''; $('period').textContent='공개된 신세계 이벤트가 없습니다.'; $('seed').textContent=''; return;
  }
  selected=seasonId(event); $('season').value=selected;
  $('season-title').textContent=`시즌 ${event.Number} · ${eventStatus(event)}`;
  $('period').textContent=`${fmt(event.startAt)} — ${fmt(event.endAt)} · 한국 시간`;
  $('seed').textContent=`Seed ${event.Seed}`;
  const nextFingerprint=JSON.stringify(event);
  if(fingerprint===nextFingerprint) return;
  const generated=generateMaps(await master,event);
  // Ignore a slow render if the user has selected a different season meanwhile.
  if(selected!==seasonId(event)) return;
  maps=generated;
  maps.forEach((map,i)=>{ $('panel-'+i).querySelector('.map-frame').innerHTML=renderMap(map,names[i]); });
  fingerprint=nextFingerprint; $('download').disabled=false;
  setRouteMap(maps[difficulty]);
  $('detail').textContent='지도의 칸을 누르면 좌표와 지형을 확인할 수 있어요.';
}

function showMapError() { $('notice').hidden=false; $('notice').textContent='지도를 생성하지 못했습니다. 잠시 후 새로 확인해 주세요.'; }
async function refresh() {
  if(loading) return;
  loading=true; $('refresh').disabled=true;
  try {
    const response=await fetch('/api/pioneers-events',{cache:'no-store',signal:AbortSignal.timeout(60_000)});
    if(!response.ok) throw new Error('Events unavailable');
    const data=await response.json();
    if(!Array.isArray(data.events) || !data.checkedAt) throw new Error('Invalid event response');
    events=data.events; checkedAt=data.checkedAt; stale=data.stale;
    if(!manualSeason) selected=null;
  } catch {
    stale=true;
    if(!events.length) {
      try { const r=await fetch('fallback.json'); if(!r.ok) throw new Error(); const data=await r.json();events=data.events;checkedAt=data.checkedAt; } catch { events=[]; }
    }
  } finally { loading=false; $('refresh').disabled=false; }
  $('status').textContent=checkedAt?`${stale?'저장된 이벤트':'서버 확인'} · ${fmt(checkedAt)}${stale?'':' · 자동 갱신 중'}`:'이벤트 정보를 가져오지 못했습니다.';
  $('notice').hidden=!stale;
  $('notice').textContent='최신 이벤트를 확인하지 못해 마지막으로 저장된 지도를 보여줍니다. 새 시즌 정보가 늦게 반영될 수 있습니다.';
  await renderSeason().catch(showMapError);
}
$('season').onchange=()=>{selected=$('season').value;manualSeason=true;renderSeason().catch(showMapError);};
$('refresh').onclick=()=>{manualSeason=false;selected=null;refresh();};
$('download').onclick=()=>{
  if(!maps[difficulty]) return;
  const map=maps[difficulty],url=URL.createObjectURL(new Blob([JSON.stringify(map,null,2)],{type:'application/json'}));
  const a=document.createElement('a'); a.href=url;a.download=`pioneers-${map.event.Number}-${map.event.Seed}-${difficulty}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
document.addEventListener('visibilitychange',()=>{if(!document.hidden) refresh();});
setInterval(()=>{if(!document.hidden) refresh();},5*60_000);
refresh();
