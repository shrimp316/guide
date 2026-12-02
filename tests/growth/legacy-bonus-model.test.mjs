import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLegacyBonuses } from '../../calc/growth/legacy-bonus-model.js';
import { withExistingTransitions, applyGrowthTransition } from '../../calc/growth/unified-growth.js';

const sources = { upgrades: { beasts: [{ Id: 9009, label: '검증 신수', TypeList: [2], ValueTypeList: [2], ValueList: [10], ValueUpList: [0], ExBonus: [2,3,4,5,6], SurgeBonus:[2,3,4,5,6], Ex3Type:2, Ex3ValueType:3, Ex3Value:1.5 }] } };
const snapshot = () => ({v:1,g:{beast_list:{9009:{n:1,a:0,b:0}}},b:{Power:{c:1,m:2}}});
const candidate = actions => ({id:'existing:beast:9009:awakening:3',name:'검증 신수',objective:'power',contentId:'beast_stages',from:0,to:3,gainLog10:1,costs:[],actions});
const action = (stage,from,to) => ({id:`beast:9009:${stage}`,from,to});
const close = (actual,expected) => assert.ok(Math.abs(actual-expected)<1e-10*Math.max(1,Math.abs(expected)),`${actual} != ${expected}`);

test('legacy beast uses actual corrected raw bonus instead of a cube multiplier of one',()=>{
 const row=candidate([action('awakening',0,1)]);
 const result=resolveLegacyBonuses(row,snapshot(),sources,{__shared:{'target:DivineBeast:9009:2':100}});
 assert.equal(result.error,undefined);close(10**result.gainLog10,1.5);
 assert.equal(result.inputDefinitions[0].fields[0].shared,true);
});

test('missing beast raw effect blocks unified comparison without inventing a base',()=>{
 const result=resolveLegacyBonuses(candidate([action('awakening',0,1)]),snapshot(),sources,{});
 assert.match(result.error,/확인 필요/);
 assert.equal(result.inputDefinitions[0].fields[0].source,'미제공');
});

test('preparatory beast stages share the actual raw base and keep threshold reward separate',()=>{
 const row=candidate([action('awakening',0,3),action('surge',0,1)]);
 const state={snapshot:snapshot(),inputs:{__shared:{'target:DivineBeast:9009:2':100,'currentStat:2':'1000000'}},resources:{},levels:{},completed:[]};
 const resolved=resolveLegacyBonuses(row,state.snapshot,sources,state.inputs);
 close(10**resolved.gainLog10,6.75);
 const patched=withExistingTransitions([{...row,...resolved}],sources,state)[0];
 applyGrowthTransition(state,patched.transition);
 close(state.inputs.__shared['target:DivineBeast:9009:2'],800);
 close(Number(state.inputs.__shared['currentStat:2']),6750000);
 close(state.snapshot.b.Power.c*1000**state.snapshot.b.Power.m,6750000);
});

test('reduction bonuses preserve the signed raw bonus change for subsequent formulas',()=>{
 const row={id:'existing:forbidden:1:1',name:'감소 금서',objective:'rank',actions:[{id:'forbidden:1',from:0,to:1}]};
 const data={additional:{forbiddenBooks:[{Id:1,BonusType:[202],ValueTypeList:[4],Value:[2]}]}};
 const result=resolveLegacyBonuses(row,snapshot(),data,{});
 close(result.gainLog10,Math.log10(2));close(result.bonusEffects[0].gainLog10,-Math.log10(2));
});
