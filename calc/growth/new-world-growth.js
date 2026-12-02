import { Master } from '../new-world/engine/master.js';
import { BigNumber } from '../new-world/engine/bignum.js';
import { ResearchCost } from '../new-world/engine/expr_x.js';
import { newEconState, research } from '../new-world/engine/econ_gold.js';
import { addResearches } from '../new-world/engine/status/defaults_ranks.js';
import { GROWTH_OBJECTIVES } from './objectives.js';
import { logValue } from './engine.js';

const own=(o,k)=>Object.hasOwn(o||{},k),integer=n=>Number.isSafeInteger(n)&&n>=0;
const log=n=>n.m>0?Math.log10(n.m)+3*n.e:-Infinity;
const decimal=n=>n.m===0?'0':`${n.m}e${3*n.e}`;
const fromLog=n=>`${10**(n-Math.floor(n))}e${Math.floor(n)}`;
const production={1:'100:0',300:'102:0',320:'105:0',910:'153:0'};
const decreases=new Set([71,200,201,202,204]);
const masters=new WeakMap();
function master(data){if(!masters.has(data))masters.set(data,new Master(data));return masters.get(data);}
function levelsFrom(text,m){
  const result=new Map(),seen=new Set();if(text.trim()==='0')return result;
  for(const pair of text.split(',')){
    const match=/^\s*(\d+)\s*:\s*(\d+)\s*$/.exec(pair);if(!match)throw Error('현재 연구 단계는 ID:단계를 쉼표로 구분하세요.');
    const id=Number(match[1]),n=Number(match[2]),row=m.tryGetUpgrade(id);
    if(id<3000||id>=4000||!row||!integer(n)||n>row.MaxLevel||seen.has(id))throw Error('연구 ID·중복·단계 상한을 확인하세요.');
    seen.add(id);
    // Native SetTier checks dictionary ownership, not level > 0. Explicit
    // zero means unowned, just like an omitted ID in this input format.
    if(n>0)result.set(id,n);
  }
  return result;
}
function rawResearch(m,id,n,multiplier){
  const values=new Map(),targets=Array.from({length:7},()=>new Map());targets[6].set(id,multiplier);
  addResearches({targets,addBonus:(type,vt,value)=>values.set(type,{vt,value})},m,{research:new Map([[id,n]]),warAIUpgrade:new Map()});
  return values;
}
const factor=(v,vt)=>vt===2?BigNumber.ONE.add(v.mul(0.01)):vt===3?v:vt===4?BigNumber.ONE.div(v):null;

/** New World has a separate current state. Public main-world maxima and bonus
 * packets are deliberately not read as New World research levels or totals.
 * Costs, tier advancement and automatic basic research purchases reuse the
 * existing native-port functions rather than duplicating their formulas. */
export function buildNewWorldGrowth(snapshot,data,{objective='power',inputs={},context='main'}={}){
  const result={candidates:[],blocked:[],completed:[],inputDefinitions:[],resources:{'100:0':{name:'신세계 골드',snapshotKey:null},'102:0':{name:'신세계 영혼',snapshotKey:null},'105:0':{name:'신세계 과학 포인트',snapshotKey:null},'153:0':{name:'신세계 마나',snapshotKey:null}},objectives:[...GROWTH_OBJECTIVES]};
  if(context!=='new-world')return result;
  const m=master(data),rows=m.findAll('Upgrade').filter(r=>r.Id>=3000&&r.Id<4000&&!r.IsTierBasic);
  const names=Object.fromEntries(Object.entries(data.enums?.UpgradeType||{}).map(([k,v])=>[v,k]));
  const allTypes=[...new Set(rows.flatMap(r=>r.TypeList||[]))];
  result.objectives.push(...allTypes.map(type=>({id:`stat:${type}`,label:names[type]||`보너스 ${type}`,types:[type]})));
  const types=result.objectives.find(o=>o.id===objective)?.types||[];
  if(!types.length)return result;
  // Cost and resource-rate changes also matter to the next investment even
  // when they do not increase the selected score directly.
  const trackedTypes=new Set([...types,201,...Object.keys(production).map(Number),...Object.keys(inputs.__shared||{}).filter(k=>/^currentStat:\d+$/.test(k)).map(k=>Number(k.split(':')[1]))]);
  for(const row of rows){
    // A research outside the chosen stat can still unlock a tier whose
    // automatic basic research raises that stat; evaluate the native bundle.
    const id=`nw:research:${row.Id}`,base={id,name:`신세계 연구 · 티어 ${row.Tier} · ${row.Id}`,family:'신세계 연구',contentId:'new_world_research',objective,source:{native:['ResearchCost 0x4142e88','Research 0x3c1806c','RefreshResearchState 0x3b9790c','AddResearches 0x3aff814']}};
    const fields=[],updates={},shared={},income={},invalidated=new Set();
    function field(key,label,{shared:common=false,type='text',min=0,max=Infinity}={}){
      const value=common?inputs.__shared?.[key]??inputs[id]?.[key]:inputs[id]?.[key],missing=value===undefined||value===null||value==='';
      fields.push({key,label,value:value??null,source:missing?'미제공':'사용자입력',type,shared:common,min,max});
      if(missing)throw Error(`${label} 확인 필요`);
      if(type==='number'){const n=Number(value);if(!integer(n)||n<min||n>max)throw Error(`${label}: 범위를 확인하세요.`);return n;}
      return String(value);
    }
    try{
      if(snapshot?.v!==1)throw Error('프로필을 먼저 조회하세요.');
      const text=field('nw:researchLevels','신세계 현재 연구 ID:단계 전체 목록 (미기재 ID는 0, 연구 없음은 0)',{shared:true});
      const before=levelsFrom(text,m),n=before.get(row.Id)||0;
      if(n>=row.MaxLevel){result.completed.push(base);continue;}
      const tier=field('nw:researchTier','신세계 현재 연구 티어',{shared:true,type:'number',min:1,max:Math.max(...m.findAll('Tier').map(r=>r.Tier))});
      if(tier<row.Tier)throw Error(`연구 티어 ${row.Tier} 해금 후 투자할 수 있습니다.`);
      const special=field('nw:specialResearchTier','신세계 현재 특수 연구 티어 보너스 (없으면 0)',{shared:true,type:'number'});
      const costMultiplier=BigNumber.parse(field('currentStat:201','신세계 현재 전체 연구 비용 배율',{shared:true}));
      if(!costMultiplier.gt(BigNumber.ZERO))throw Error('연구 비용 배율은 양수여야 합니다.');
      const status={get:()=>costMultiplier,getInt:type=>type===1000?special:0};
      const initial=ResearchCost(m,row.Id,n,status,BigNumber.ZERO,1);if(initial.code||initial.count!==1)throw Error('다음 연구 비용을 확인하세요.');
      const g=newEconState(m);g.research=new Map(before);g.researchTier=tier;
      // Reserve the exact prices of all potentially auto-purchased basics so
      // the native tier loop runs without an artificial affordability cutoff.
      let reserve=BigNumber.ZERO;
      for(const basic of m.findAll('Upgrade').filter(r=>r.IsTierBasic&&!before.has(r.Id)))reserve=reserve.add(ResearchCost(m,basic.Id,0,null,BigNumber.ZERO,1).value);
      g.gold=initial.value.add(reserve);
      const code=research(m,g,status,new Map(),row.Id,1);if(code)throw Error(`현재 연구 실행 조건을 확인하세요 (${code}).`);
      let totalCost=initial.value,gainLog10=0;
      const changes=[...g.research].filter(([target,n2])=>n2!==(before.get(target)||0));
      for(const [target,n2]of changes){
        const old=before.get(target)||0,r=m.tryGetUpgrade(target);
        if(target!==row.Id)totalCost=totalCost.add(ResearchCost(m,target,old,null,BigNumber.ZERO,n2-old).value);
        if(!(r.TypeList||[]).some(t=>trackedTypes.has(t)))continue;
        const multiplier=BigNumber.parse(field(`nw:researchMultiplier:${target}`,`연구 ${target}에 현재 적용되는 카드·세계석 등 총 효과 배율 (없으면 1)`,{shared:true}));
        if(!multiplier.gt(BigNumber.ZERO))throw Error('현재 대상 연구 보정은 양수여야 합니다.');
        const oldEffects=rawResearch(m,target,old,multiplier),newEffects=rawResearch(m,target,n2,multiplier);
        for(const [type,next]of newEffects){
          if(!trackedTypes.has(type))continue;
          const previous=oldEffects.get(type);let statGain;
          if(next.vt===1){
            const key=`currentStat:${type}`,current=BigNumber.parse(shared[key]??field(key,`신세계 현재 전체 ${names[type]||type}`,{shared:true}));
            const downstream=BigNumber.parse(field(`incrementMultiplier:${type}`,'가산 증가분의 현재 후속 배율',{shared:true}));
            if(!current.gt(BigNumber.ZERO)||!downstream.gt(BigNumber.ZERO))throw Error('전체 효과와 후속 배율은 양수여야 합니다.');
            const after=current.add(next.value.sub(previous?.value||BigNumber.ZERO).mul(downstream));
            if(!after.gt(BigNumber.ZERO))throw Error('강화 후 효과는 양수여야 합니다.');
            statGain=log(after)-log(current);shared[key]=decimal(after);
          }else if([2,3,4].includes(next.vt)){
            statGain=log(factor(next.value,next.vt))-log(previous?factor(previous.value,previous.vt):BigNumber.ONE);
            if(type===70){const key=`nw:affectedShare:70:${target}`,share=Number(field(key,'현재 전체 무기 강화 효과 중 이 연구의 곱연산층 비중',{shared:true}));if(!(share>=0&&share<=1))throw Error('층 비중은 0~1이어야 합니다.');const local=10**statGain,total=1+share*(local-1);statGain=Math.log10(total);shared[key]=share*local/total;}
            const key=`currentStat:${type}`,current=shared[key]??inputs.__shared?.[key];if(current!==undefined&&logValue(current)!==null)shared[key]=fromLog(logValue(current)+statGain);
          }else throw Error('이 자동 해금의 특수 효과는 목표 환산이 필요합니다.');
          if(types.includes(type))gainLog10+=(decreases.has(type)?-1:1)*statGain;
          if(production[type])income[production[type]]=(income[production[type]]||1)*10**statGain;
          if(type===70){invalidated.add('affectedShare:70');for(const values of Object.values(inputs))for(const key of Object.keys(values))if(key.startsWith('nw:affectedShare:70:'))invalidated.add(key);}
        }
      }
      if(!(gainLog10>0)||!Number.isFinite(gainLog10))throw Error('현재 목표에 직접 증가 효과가 없습니다.');
      shared['nw:researchLevels']=[...g.research].map(([k,v])=>`${k}:${v}`).join(',');shared['nw:researchTier']=g.researchTier;
      const inputPatches={__shared:shared,[id]:updates};
      for(const [inputId,values]of Object.entries(inputs))for(const [key,value]of Object.entries(shared))if(own(values,key))(inputPatches[inputId]||={})[key]=value;
      result.candidates.push({...base,from:n,to:n+1,gainLog10,costs:[{resource:'100:0',amount:decimal(totalCost),amountLog10:log(totalCost)}],scope:types.every(t=>production[t])?'production':'current',
        actions:changes.map(([target,n2])=>({id:`nw:research:${target}`,name:`신세계 연구 ${target}`,from:before.get(target)||0,to:n2,contentId:'new_world_research'})),
        transition:{inputs:inputPatches,incomeMultipliers:income,invalidateInputKeys:[...invalidated]},note:'원본 연구 실행 함수를 재사용하며 티어 승급으로 자동 구매되는 기본 연구의 비용과 목표 효과도 포함합니다. 메인 세계 기록은 현재 신세계 상태로 사용하지 않습니다.'});
    }catch(error){result.blocked.push({...base,reason:error.message,needs:fields.filter(f=>f.source==='미제공').map(f=>f.key)});}
    finally{if(fields.length)result.inputDefinitions.push({...base,fields});}
  }
  return result;
}
