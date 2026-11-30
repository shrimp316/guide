import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildGrowthCatalog } from '../../calc/growth/growth-catalog.js';
import { getArchivePreparationRecipes } from '../../calc/growth/archive-upgrades.js';
import { quoteGrowthGoal, recommendGrowth } from '../../calc/growth/forge-model.js';
import { GROWTH_OBJECTIVES } from '../../calc/growth/objectives.js';

const names={forge:'forge',upgrades:'upgrade',additional:'additional',archive:'archive',direct:'direct',training:'training'};
const sources=Object.fromEntries(await Promise.all(Object.entries(names).map(async([key,name])=>[key,JSON.parse(await readFile(new URL(`../../calc/growth/${name}-data.json`,import.meta.url),'utf8'))])));
const catalog={...sources.forge,materials:Object.assign({},...Object.keys(names).map(key=>sources[key].materials||{})),recipes:[...sources.forge.recipes,...getArchivePreparationRecipes(sources.archive)]};
function snapshot(){return {v:1,x:['time_bureau'],r:{codex_level:{n:1},rank_max:{n:200},forge_level:{n:25}},g:{
 beast_list:{9100:{n:5,a:5,b:1}},
 forbidden_books:Object.fromEntries(sources.archive.forbiddenBookIds.slice(0,4).map(id=>[id,{d:true}])),
 book_levels:Object.fromEntries(sources.additional.libraries.map(row=>[row.Id,{n:1000,c:1000}])),
 cosmic_lab_levels:Object.fromEntries(sources.direct.cosmicLab.map(row=>[row.Id,{n:row.Id===313?17:row.UpgradeLevel,c:row.UpgradeLevel}])),
}};}

test('combined catalog connects direct, codex and book costs without putting future rewards in the route',()=>{
 const state=snapshot(); const built=buildGrowthCatalog(state,sources,'power');
 assert.ok(built.tracks.some(row=>row.id==='cosmic-library:313'));
 assert.ok(built.tracks.some(row=>row.id==='archive:codex'));
 assert.ok(built.tracks.some(row=>row.id.startsWith('forbidden:')));
 assert.ok(built.tracks.every(row=>!row.id.startsWith('training:')));
 const result=recommendGrowth(built.tracks,catalog,{forgeLevel:25,steps:6});
 assert.equal(result.route.length,6);
 assert.ok(result.route.every(row=>Number.isFinite(row.logGain)&&row.quote.ok));
 assert.equal(result.totalProductionSeconds,result.route.reduce((sum,row)=>sum+row.quote.productionSeconds,0));
 assert.equal(state.g.cosmic_lab_levels[313].n,17);
 for(const objective of GROWTH_OBJECTIVES) assert.doesNotThrow(()=>buildGrowthCatalog(state,sources,objective.id));
});

test('book goal quotes forgeable scroll inputs and separate production, then reuses crafted books',()=>{
 const built=buildGrowthCatalog(snapshot(),sources,'power');
 const levels=Object.fromEntries(built.tracks.map(row=>[row.id,row.current]));
 const plan=quoteGrowthGoal(built.tracks,catalog,{id:'forbidden:26014',to:1,levels,forgeLevel:25});
 assert.equal(plan.ok,true,plan.reason);
 assert.ok(plan.quote.productionSeconds>0);
 assert.ok(plan.quote.seconds>0);
 assert.equal(plan.quote.leaves['32:0'],undefined);
 assert.equal(plan.quote.productionSeconds,plan.actions.reduce((sum,row)=>sum+row.quote.productionSeconds,0));
 const prepared=quoteGrowthGoal(built.tracks,catalog,{id:'forbidden:26014',to:1,levels,stock:{'32:0':110},forgeLevel:25});
 assert.equal(prepared.ok,true,prepared.reason);
 assert.equal(prepared.quote.productionSeconds,0);
 assert.ok(prepared.quote.seconds<plan.quote.seconds);
});
