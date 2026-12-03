import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveBeastCurrentEffect } from '../../calc/growth/beast-current-effects.js';
import { resolveLegacyBonuses } from '../../calc/growth/legacy-bonus-model.js';
import { buildFullGrowthEfficiency } from '../../calc/growth/full-growth-adapters.js';
import { withExistingTransitions, applyGrowthTransition } from '../../calc/growth/unified-growth.js';

const full=JSON.parse(await readFile(new URL('../../calc/growth/full-growth-data.json',import.meta.url),'utf8'));
const sources={full,upgrades:{beasts:full.targets.DivineBeast}};
const snapshot=(id=9009)=>({v:1,g:{beast_list:{[id]:{n:5,a:3,b:1}},golden_cube_beast_levels:{[id]:{n:2,c:10}}},b:{Power:{c:1,m:2}}});
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-11*Math.max(1,Math.abs(expected)),`${actual} != ${expected}`);
const beast=(id,from,to)=>({id:`existing:beast:${id}:surge:${to}`,name:'신수',contentId:'beast_stages',objective:'power',from,to,costs:[],actions:[{id:`beast:${id}:surge`,from,to}]});

test('native base, awakening, surge and cube reconstruct raw and override stale manual effects',()=>{
 const state=snapshot(),key='target:DivineBeast:9009:2';
 const result=resolveBeastCurrentEffect(state,full,9009,2,{__shared:{[key]:1,'beastCubeLevel:9009':0}});
 assert.equal(result.value,250*8*2*4);assert.equal(result.source,'공개통계');
 assert.equal(result.rawField.readOnly,true);assert.match(result.sourceDetail,/원본 공식/);
 assert.ok(result.fields.every(field=>field.source==='공개통계'));
 // Singular enhancements affect beast battle stats, not this ordinary raw effect.
 state.g.singular_enhance_parts={beast:{n:34,c:37}};
 assert.equal(resolveBeastCurrentEffect(state,full,9009,2).value,result.value);
 state.g.singular_enhance_parts.beast.n=0;
 assert.equal(resolveBeastCurrentEffect(state,full,9009,2).value,result.value);
});

test('all eight beast target tech effects are extracted and only matching nodes need active state',()=>{
 const targets=full.targets.DimensionTech.flatMap(row=>row.TypeList.flatMap((type,i)=>type===382?[row.TargetList[i]]:[]));
 assert.deepEqual([...new Set(targets)].sort((a,b)=>a-b),[9018,9030,9033,9039,9045,9048,9054,9057]);
 const state=snapshot(9045),blocked=resolveBeastCurrentEffect(state,full,9045,70);
 assert.equal(blocked.value,null);
 assert.deepEqual(blocked.fields.filter(field=>field.value===null).map(field=>field.key),['beastTechActive:16208']);
 const no=resolveBeastCurrentEffect(state,full,9045,70,{__shared:{'beastTechActive:16208':false}});
 const yes=resolveBeastCurrentEffect(state,full,9045,70,{__shared:{'beastTechActive:16208':true}});
 assert.equal(yes.value,no.value*6);assert.equal(yes.source,'사용자입력');assert.equal(yes.rawField.readOnly,true);
 const selected=resolveBeastCurrentEffect(state,full,9045,70,{__shared:{techNodes:'16208','beastTechActive:16208':false}});
 assert.equal(selected.value,yes.value);assert.equal(selected.source,'사용자입력');
 assert.equal(selected.fields.find(field=>field.key==='beastTechActive:16208').readOnly,true);
 assert.equal(resolveBeastCurrentEffect(state,full,9045,70,{__shared:{techNodes:'0'}}).value,no.value);
 for(const techNodes of ['999999','0,16208','16208,16208','16208,999999','-1']){
   const invalid=resolveBeastCurrentEffect(state,full,9045,70,{__shared:{techNodes}});
   assert.equal(invalid.value,null,techNodes);
   assert.equal(invalid.fields.find(field=>field.key==='beastTechActive:16208').source,'미제공');
 }
});

test('a supplied numeric beast record defaults omitted stages, but absent cube is never zero',()=>{
 const state=snapshot();state.g.beast_list[9009]={n:5};
 assert.equal(resolveBeastCurrentEffect(state,full,9009,2).value,250*4);
 delete state.g.golden_cube_beast_levels[9009];
 const missing=resolveBeastCurrentEffect(state,full,9009,2);
 assert.equal(missing.value,null);assert.equal(missing.fields.find(f=>f.key==='beastCubeLevel:9009').source,'미제공');
 const entered=resolveBeastCurrentEffect(state,full,9009,2,{__shared:{'beastCubeLevel:9009':0}});
 assert.equal(entered.value,250);assert.equal(entered.source,'사용자입력');
 assert.equal(resolveBeastCurrentEffect(state,full,9009,2,{'full:GoldenCube:9009':{level:1}}).value,500);
});

test('verified raw fallback remains available when primitives are unavailable',()=>{
 const state=snapshot(9045),key='target:DivineBeast:9045:70';
 const result=resolveBeastCurrentEffect(state,full,9045,70,{__shared:{[key]:100}});
 assert.equal(result.value,100);assert.equal(result.reconstructed,false);
 assert.deepEqual(result.fields.map(f=>f.key),[key]);
 assert.equal(resolveBeastCurrentEffect(state,full,9045,70,{__shared:{[key]:'NaN'}}).value,null);
});

test('legacy sequential stages rebuild from profile instead of multiplying stale raw twice',()=>{
 const state={snapshot:snapshot(),inputs:{__shared:{'target:DivineBeast:9009:2':999}},resources:{},levels:{},completed:[]};
 const initial=beast(9009,1,2),resolved=resolveLegacyBonuses(initial,state.snapshot,sources,state.inputs);
 assert.equal(resolved.error,undefined);close(10**resolved.gainLog10,641/161);
 const current=withExistingTransitions([{...initial,...resolved}],sources,state)[0];applyGrowthTransition(state,current.transition);
 assert.equal(state.snapshot.g.beast_list[9009].b,2);
 const next=resolveLegacyBonuses(beast(9009,2,3),state.snapshot,sources,state.inputs);
 close(10**next.gainLog10,2561/641); // Its Surge3 reward is science, not power.
});

test('golden cube and surge share the reconstructed target and transition it exactly once',()=>{
 const state={snapshot:snapshot(),inputs:{__shared:{'target:DivineBeast:9009:2':999}},resources:{},levels:{},completed:[]};
 const cubeAction=full.actions.find(a=>a.id==='full:GoldenCube:9009');
 const built=buildFullGrowthEfficiency(state.snapshot,{...full,actions:[cubeAction]},{objective:'power',inputs:state.inputs});
 const cube=built.candidates[0];assert.ok(cube);close(10**cube.gainLog10,321/161);
 assert.equal(cube.transition.inputs.__shared?.['target:DivineBeast:9009:2'],undefined);
 applyGrowthTransition(state,cube.transition);
 const surge=resolveLegacyBonuses(beast(9009,1,2),state.snapshot,sources,state.inputs);
 close(10**surge.gainLog10,1281/321);
 const nextCube=buildFullGrowthEfficiency(state.snapshot,{...full,actions:[cubeAction]},{objective:'power',inputs:state.inputs}).candidates[0];
 close(10**nextCube.gainLog10,641/321);
});

test('ratio-only beast targets do not require unrelated raw or tech state',()=>{
 const state=snapshot(9039),cubeAction=full.actions.find(a=>a.id==='full:GoldenCube:9039');
 const built=buildFullGrowthEfficiency(state,{...full,actions:[cubeAction]},{objective:'brick'});
 assert.ok(built.candidates[0]);close(10**built.candidates[0].gainLog10,2);
 assert.ok(!built.inputDefinitions[0].fields.some(f=>f.key.startsWith('beastTechActive:')));
});

test('cube manual raw fallback has one editable field and advances the shared value',()=>{
 const state=snapshot();delete state.g.golden_cube_beast_levels[9009];
 const action=full.actions.find(a=>a.id==='full:GoldenCube:9009');
 // Missing beast level prevents reconstruction even though cube level is supplied.
 delete state.g.beast_list[9009];
 const key='target:DivineBeast:9009:2';
 const result=buildFullGrowthEfficiency(state,{...full,actions:[action]},{objective:'power',inputs:{[action.id]:{level:2},__shared:{[key]:100}}});
 assert.ok(result.candidates[0]);close(10**result.candidates[0].gainLog10,1.5);
 assert.equal(result.inputDefinitions[0].fields.filter(field=>field.key===key).length,1);
 assert.equal(result.inputDefinitions[0].fields.find(field=>field.key===key).readOnly,false);
 assert.equal(result.candidates[0].transition.inputs.__shared[key],200);
});
