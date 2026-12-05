import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEventService, normalizeEvents, seal, unseal, REFRESH_MS } from '../../server/pioneers-events.js';
import { currentSeason, eventStatus, generateMaps, seasonAvailability } from '../../calc/pioneers/model.js';

const seedEvent = JSON.parse(readFileSync(new URL('../../calc/pioneers/fallback.json',import.meta.url))).events[0];
const season6Row = JSON.parse(readFileSync(new URL('./fixtures/season-6-event.json',import.meta.url)));
const row = e => ({category:'NEW_WORLD',eventKey:e.eventKey,startAt:e.startAt,endAt:e.endAt,configData:{Number:String(e.Number),Seed:String(e.Seed)}});
function harness(initial={}) {
  let now=Date.parse('2026-11-30T00:00:00Z'),state=structuredClone(initial), calls=[],fail=false,rows=[row(seedEvent)];
  const store={
    async claim(time,id,lease) {
      if(state.leaseUntil>time || state.nextAttemptAt>time) return {acquired:false,state:structuredClone(state)};
      state={...state,leaseId:id,leaseUntil:time+lease,nextAttemptAt:time+REFRESH_MS};
      return {acquired:true,state:structuredClone(state)};
    },
    async update(id,patch){assert.equal(id,state.leaseId);state={...state,...patch};},
  };
  const fetcher=async(url,options)=>{
    calls.push({url,body:options.body});
    if(fail) throw new Error('sensitive-upstream-message');
    return {ok:true,json:async()=>url.includes('/authentication/')?{idToken:'private-access',sessionToken:'private-session',expiresIn:3599}:rows};
  };
  const get=createEventService({store,secret:'test-key',fetcher,clock:()=>now});
  return {get,calls,advance:ms=>{now+=ms;},fail:()=>{fail=true;},setRows:r=>{rows=r;},state:()=>state};
}

test('normalization accepts seed zero, canonicalizes dates and rejects invalid game inputs',()=>{
  assert.equal(normalizeEvents([row({...seedEvent,Seed:0})])[0].Seed,0);
  assert.deepEqual(normalizeEvents([{category:'OTHER'}]),[]);
  for(const seed of [-(2**31)-1,2**32,'12abc',NaN,'',null,'1.2',true]) assert.throws(()=>normalizeEvents([row({...seedEvent,Seed:seed})]));
  for(const seed of [-1,-(2**31),2**31,2**32-1]) assert.equal(normalizeEvents([row({...seedEvent,Seed:seed})])[0].Seed,seed);
  assert.equal(normalizeEvents([row({...seedEvent,Seed:'12'})])[0].Seed,12);
  assert.throws(()=>normalizeEvents([row({...seedEvent,endAt:seedEvent.startAt})]));
  assert.equal(normalizeEvents([row({...seedEvent,startAt:'2026-11-28T15:00:00Z'})])[0].startAt,seedEvent.startAt);
});
test('encrypted auth rejects tampering and never appears in public event data',async()=>{
  const encrypted=seal({sessionToken:'private-session'},'secret');
  assert.deepEqual(unseal(encrypted,'secret'),{sessionToken:'private-session'});
  assert.throws(()=>unseal(encrypted,'wrong-key'));
  const h=harness(),result=await h.get();
  assert.equal(result.stale,false);assert.equal(result.events[0].Seed,1928226917);
  assert.doesNotMatch(JSON.stringify(result),/private-|Encrypted|leaseId|sessionToken|idToken/);
  assert.doesNotMatch(JSON.stringify(h.state()),/private-session|private-access/);
});
test('concurrent readers share one initialization and cache avoids unnecessary requests',async()=>{
  const h=harness();await Promise.all([h.get(),h.get(),h.get()]);
  assert.equal(h.calls.length,2);await h.get();assert.equal(h.calls.length,2);
});
test('expired access token reuses the saved session without another anonymous signup',async()=>{
  const h=harness();await h.get();h.advance(3600_000);await h.get();
  assert.equal(h.calls.filter(c=>c.url.endsWith('/anonymous')).length,1);
  const refresh=h.calls.find(c=>c.url.endsWith('/session-token'));
  assert.deepEqual(JSON.parse(refresh.body),{sessionToken:'private-session'});
});
test('upstream failure preserves prior seed, retries with backoff and hides raw errors',async()=>{
  const h=harness();const old=await h.get();h.advance(REFRESH_MS+1);h.fail();
  const result=await h.get();assert.equal(result.stale,true);assert.equal(result.checkedAt,old.checkedAt);
  assert.deepEqual(result.events,old.events);assert.doesNotMatch(JSON.stringify(result),/sensitive/);
  const count=h.calls.length;await h.get();assert.equal(h.calls.length,count);
});
test('new seasons and corrected seeds update; empty results retain dated history',async()=>{
  const h=harness();await h.get();h.advance(REFRESH_MS+1);
  const next={...seedEvent,Number:6,Seed:123,startAt:'2026-12-05T15:00:00.000Z',endAt:'2026-12-11T14:59:59.000Z'};
  h.setRows([row(next),row({...seedEvent,Seed:0})]);let result=await h.get();
  assert.equal(result.events.length,2);assert.equal(result.events.find(e=>e.Number===5).Seed,0);
  h.advance(REFRESH_MS+1);h.setRows([]);result=await h.get();assert.equal(result.events.length,2);
  assert.equal(result.stale,false);
});
test('date boundaries select active season without replacing it with an upcoming season early',()=>{
  const next={...seedEvent,Number:6,startAt:'2026-12-05T15:00:00Z',endAt:'2026-12-11T14:59:59Z'};
  assert.equal(currentSeason([next,seedEvent],Date.parse(seedEvent.startAt)).Number,5);
  assert.equal(currentSeason([seedEvent,next],Date.parse(next.startAt)).Number,6);
  assert.equal(eventStatus(seedEvent,Date.parse(seedEvent.endAt)+1),'종료');
  assert.equal(currentSeason([],0),undefined);
});
test('production browser generator reproduces verified season 5 map landmarks',()=>{
  const data=JSON.parse(readFileSync(new URL('../../calc/new-world/data.json',import.meta.url)));
  const maps=generateMaps(data,seedEvent);
  assert.deepEqual(maps.map(m=>m.Size),[9,11,13]);
  const extreme=maps[2];assert.equal(extreme.StartCell,69);
  assert.equal(extreme.Tiles.filter(t=>t.Terrain===1).length,12);
  assert.equal(extreme.Tiles.filter(t=>t.Terrain===3).length,6);
  assert.equal(extreme.Tiles.find(t=>t.X===8&&t.Y===4).OreId,92005);
  assert.equal(extreme.Tiles.find(t=>t.X===6&&t.Y===7).OreId,92004);
  assert.equal(extreme.Tiles.find(t=>t.X===4&&t.Y===2).Terrain,3);
});

test('live season 6 signed seed preserves its bit pattern in every difficulty',()=>{
  const event=normalizeEvents([season6Row])[0];
  assert.equal(event.Seed,-1375504678); assert.equal(event.Number,6);
  const data=JSON.parse(readFileSync(new URL('../../calc/new-world/data.json',import.meta.url)));
  const signed=generateMaps(data,event), unsigned=generateMaps(data,{...event,Seed:event.Seed>>>0});
  for(let i=0;i<3;i++) {
    assert.equal(signed[i].LayoutSeed,unsigned[i].LayoutSeed);
    assert.equal(signed[i].StartCell,unsigned[i].StartCell);
    assert.deepEqual(signed[i].Tiles,unsigned[i].Tiles);
    assert.equal(signed[i].event.Seed,-1375504678);
  }
});
test('empty off-season is healthy, then the next signed-seed season is selected automatically',async()=>{
  const h=harness(); await h.get();
  h.advance(Date.parse('2026-12-05T00:00:00Z')-Date.parse('2026-11-30T00:00:00Z'));
  h.setRows([]); const gap=await h.get();
  assert.equal(gap.stale,false); assert.equal(gap.events.length,1);
  assert.equal(seasonAvailability(gap.events,Date.parse(gap.checkedAt)),'waiting');
  h.advance(REFRESH_MS+1); h.setRows([season6Row]); const upcoming=await h.get();
  assert.equal(upcoming.stale,false);
  assert.equal(seasonAvailability(upcoming.events,Date.parse(upcoming.checkedAt)),'upcoming');
  assert.equal(currentSeason(upcoming.events,Date.parse(upcoming.checkedAt)).Number,6);
  const start=Date.parse(season6Row.startAt);
  assert.equal(seasonAvailability(upcoming.events,start),'active');
  assert.equal(currentSeason(upcoming.events,start).Seed,-1375504678);
});
test('first-ever empty response and recovery after malformed response remain refreshable',async()=>{
  const h=harness(); h.setRows([]); const empty=await h.get();
  assert.equal(empty.stale,false); assert.ok(empty.checkedAt); assert.deepEqual(empty.events,[]);
  h.advance(REFRESH_MS+1); h.setRows([row({...seedEvent,Seed:'bad'})]);
  assert.equal((await h.get()).stale,true);
  h.advance(REFRESH_MS+1); h.setRows([season6Row]); const recovered=await h.get();
  assert.equal(recovered.stale,false); assert.equal(recovered.events[0].Number,6);
});
