import test from 'node:test';
import assert from 'node:assert/strict';
import { brotliCompressSync } from 'node:zlib';
import { createCommunityFirestoreStore, createPublicCommunityService, sealCommunitySession, openCommunitySession } from '../../server/community-public.js';
import { createCommunityHandler } from '../../api/community-stats.js';
import { CommunityError } from '../../server/community-client.js';

function harness(initial = {}) {
  let time = 1800000000000, state = structuredClone(initial), tail = Promise.resolve(), failStats = false;
  const calls = [];
  const db = { collection: () => ({doc: () => 'state'}), runTransaction(fn) {
    const result = tail.then(async () => {
      let patch = {};
      const value = await fn({get: async()=>({data:()=>structuredClone(state)}),set:(_ref,value)=>{patch={...patch,...value};}});
      state = {...state,...patch}; return value;
    });
    tail = result.catch(()=>{}); return result;
  }};
  const store = createCommunityFirestoreStore(db,()=>time);
  const json = (data,status=200) => new Response(JSON.stringify(data),{status});
  const fetchImpl = async (url,options) => {
    calls.push({url,options});
    if (url.includes('/authentication/')) return json({idToken:`private-access-${calls.length}`,sessionToken:`private-session-${calls.length}`,expiresIn:3599});
    if (url.endsWith('/profile')) return json({status:'SUCCESS',communityId:url.split('/').at(-2),nickname:'테스트'});
    if (failStats) return json({secret:'must-not-return'},403);
    const snapshot = {v:1,t:1796042507,g:{},r:{},c:{},b:{}};
    return json({status:'SUCCESS',stats:brotliCompressSync(Buffer.from(JSON.stringify(snapshot))).toString('base64')});
  };
  return {store,calls,service:()=>createPublicCommunityService({store,secret:'test-key',fetchImpl,clock:()=>time}),
    state:()=>state,advance:ms=>{time+=ms;},clock:()=>time,failStats:()=>{failStats=true;}};
}

test('public cold starts reuse encrypted access and refresh the persistent session only on expiry',async()=>{
  const h=harness(); const first=await h.service()('N3S0OQ');
  assert.equal(first.communityId,'N3S0OQ');
  assert.doesNotMatch(JSON.stringify(first),/private-|Encrypted|lease|Token/);
  assert.doesNotMatch(JSON.stringify(h.state()),/private-access|private-session/);
  await h.service()('ABC123');
  assert.equal(h.calls.filter(row=>row.url.includes('/authentication/')).length,1);
  h.advance(3600_000); await h.service()('N3S0OQ');
  assert.equal(h.calls.filter(row=>row.url.endsWith('/anonymous')).length,1);
  assert.equal(h.calls.filter(row=>row.url.endsWith('/session-token')).length,1);
  assert.equal(JSON.parse(h.calls.find(row=>row.url.endsWith('/session-token')).options.body).sessionToken,'private-session-1');
});

test('same-instance requests coalesce while independent instances cannot rotate one session concurrently',async()=>{
  const h=harness(), lookup=h.service();
  const [a,b]=await Promise.all([lookup('N3S0OQ'),lookup('n3s0oq')]);
  assert.equal(a,b); assert.equal(h.calls.length,3);
  const outcomes=await Promise.allSettled([h.service()('ABC123'),h.service()('DEF456')]);
  assert.equal(outcomes.filter(row=>row.status==='fulfilled').length,1);
  assert.equal(outcomes.find(row=>row.status==='rejected').reason.code,'community-busy');
});

test('store lease ownership and global request limit persist across instances',async()=>{
  const h=harness();
  assert.equal((await h.store.claim(h.clock(),'owner')).acquired,true);
  await assert.rejects(h.store.update('other',{authEncrypted:'bad'}),/lease-lost/);
  h.advance(90001); await h.store.claim(h.clock(),'new-owner');
  await assert.rejects(h.store.update('owner',{authEncrypted:'bad'}),/lease-lost/);
  await h.store.update('new-owner',{leaseUntil:0});
  for(let i=1;i<30;i++){assert.equal((await h.store.claim(h.clock(),String(i))).acquired,true);await h.store.update(String(i),{leaseUntil:0});}
  assert.equal((await h.store.claim(h.clock(),'limited')).reason,'rate');
  h.advance(60001); assert.equal((await h.store.claim(h.clock(),'later')).acquired,true);
});

test('failed or corrupted saved authentication never creates anonymous replacement accounts',async()=>{
  for(const initial of [{initializing:true},{authEncrypted:'broken'}]){
    const h=harness(initial); await assert.rejects(h.service()('N3S0OQ'));
    assert.equal(h.calls.length,0); assert.equal(h.state().leaseUntil,0);
  }
  const cipher=sealCommunitySession({sessionToken:'private'},'key');
  assert.deepEqual(openCommunitySession(cipher,'key'),{sessionToken:'private'});
  assert.throws(()=>openCommunitySession(cipher,'wrong-key'));
});

test('privacy failure preserves session without storing or serving a stale snapshot',async()=>{
  const h=harness(); h.failStats();
  await assert.rejects(h.service()('N3S0OQ'),{code:'community-stats-unavailable',status:403});
  assert.ok(h.state().authEncrypted); assert.ok(h.state().retryAt>h.clock());
  assert.equal(h.state().snapshot,undefined);
  await assert.rejects(h.service()('N3S0OQ'),{code:'community-busy'});
});

async function request(handler,{method='GET',id='N3S0OQ',headers={}}={}){
  const response={headers:{},setHeader(key,value){this.headers[key]=value;},status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}};
  await handler({method,query:{id},headers:{host:'brickguide.vercel.app',...headers}},response);return response;
}

test('public API validates method, ID and origin before lookup; output is allowlisted',async()=>{
  let calls=0;
  const handler=createCommunityHandler(async id=>{calls++;return {communityId:id,snapshot:{v:1},sessionToken:'secret',authEncrypted:'cipher'};});
  assert.equal((await request(handler,{method:'POST'})).statusCode,405);
  assert.equal((await request(handler,{id:['ABC123','DEF456']})).statusCode,400);
  assert.equal((await request(handler,{headers:{origin:'https://other.example'}})).statusCode,403);
  assert.equal(calls,0);
  const response=await request(handler);
  assert.equal(response.statusCode,200);assert.equal(response.headers['Cache-Control'],'no-store');
  assert.doesNotMatch(JSON.stringify(response.body),/secret|cipher|Token|Encrypted/);
});

test('public API provides retry hints and never serializes unexpected exception diagnostics',async()=>{
  const rate=await request(createCommunityHandler(async()=>{throw new CommunityError('rate-limited','잠시 후 조회하세요.',429);}));
  assert.equal(rate.statusCode,429);assert.equal(rate.headers['Retry-After'],'60');
  const failure=await request(createCommunityHandler(async()=>{throw new Error('private credential diagnostic');}));
  assert.equal(failure.statusCode,503);assert.doesNotMatch(JSON.stringify(failure.body),/private|credential|diagnostic/);
});
