import { GROWTH_OBJECTIVES } from './objectives.js';
import { logValue } from './engine.js';
import { BONUS_LABELS } from './stat-labels.js';
import { bigNumberLog10 } from './snapshot-view.js';
import { PROFILE_BONUS_KEYS as keys, profileBonusDecimal } from './profile-bonuses.js';
import { profileCurrentLevel as level, profileRecordNumber as record } from './profile-growth-state.js';

// Native 2.7.3: singular cost 41585a0/value4162c54; depth3c2967c;
// revelation cost4161524/value4161980; destiny415623c/3be193c;
// simulation4150858/3ae6dc0; common drive416135c/41613a0;
// black hole4160fec. No storage-level -> activation-count substitution.
const own=(o,k)=>Object.hasOwn(o||{},k);
const int=n=>Number.isSafeInteger(n)&&n>=0;
const dec=l=>l===-Infinity?'0':`${Number((10**(l-Math.floor(l))).toPrecision(14))}e${Math.floor(l)}`;
const add=(a,b)=>a===-Infinity?b:b===-Infinity?a:Math.max(a,b)+Math.log10(1+10**-Math.abs(a-b));
const bn=v=>typeof v==='object'&&v!==null?bigNumberLog10(v):logValue(v);
const packet=l=>({c:10**(l-3*Math.floor(l/3)),m:Math.floor(l/3)});
const income={1:'100:0',300:'102:0',320:'105:0',340:'107:0',343:'112:0',345:'120:0',350:'110:0',356:'136:0',528:'124:0',530:'125:0',542:'127:0'};
const decreases=new Set([71,200,201,202,204]);
const cost=(r,l)=>{if(!Number.isFinite(l))throw Error('양수인 비용이 필요합니다.');return {resource:r,amount:dec(l),amountLog10:l};};
const numberDecimal=v=>{const l=bn(v);return l===null?null:dec(l);};
export function destinyIntensity(rank){const r=rank%10;return 10**Math.floor(rank/10)*(rank>1&&r===1?1.5:r>=1?r:1);}
export function blackHoleBonusLog(investedLog,row){return investedLog===-Infinity?-Infinity:investedLog>=0?investedLog**row.PowValue-Math.log10(row.DivideValue):NaN;}
export function advancedObjectives(data){return [...GROWTH_OBJECTIVES,...Object.entries(data.statNames).map(([id,label])=>({id:`stat:${id}`,label,types:[Number(id)]}))];}

export function buildAdvancedGrowth(snapshot,data,{objective='power',inputs={},context='main',blessingCounts={}}={}){
  const types=GROWTH_OBJECTIVES.find(o=>o.id===objective)?.types||(/^stat:\d+$/.test(objective)?[Number(objective.slice(5))]:[]);
  const out={candidates:[],blocked:[],completed:[],inputDefinitions:[],resources:{...data.resources},objectives:advancedObjectives(data)};
  if(context==='new-world')return out;
  const s=data.sheets;
  function run(action,calc){
    const fields=[],patches=[],updates={},shared={},rates={},invalidated=new Set(),base={...action,objective,iconStatTypes:[],source:data.source,stateProvenance:[]};
    function field(key,label,auto=null,options={}){
      const v=auto!==null&&auto!==undefined?auto:inputs.__shared?.[key]??inputs[action.id]?.[key]??options.sharedValue;
      const source=auto!==null&&auto!==undefined?'공개통계':v===undefined||v===null||v===''?'미제공':'사용자입력';
      fields.push({key,label,value:v??null,source,type:'number',min:0,...options});
      if(source==='미제공')throw Error(`${label} 확인 필요`);
      if(options.type==='boolean'){if(typeof v!=='boolean')throw Error(`${label}: 예/아니오를 선택하세요.`);return v;}
      if(options.type==='text'){if(bn(v)===null)throw Error(`${label}: 숫자를 입력하세요.`);return String(v);}
      const n=Number(v);if(!Number.isFinite(n)||n<(options.min??0)||n>(options.max??Number.MAX_VALUE)||options.whole&&!int(n))throw Error(`${label}: 범위를 확인하세요.`);
      base.stateProvenance.push({field:key,value:n,source});return n;
    }
    function setLevel(g,id,n,key='n'){patches.push({path:['g',g,String(id),key],value:n});updates.level=n;}
    function applyRatio(type,ratioLog){
      if(types.includes(type)&&!base.iconStatTypes.includes(type))base.iconStatTypes.push(type);
      const key=keys[type],current=key?bn(snapshot.b?.[key]):null;
      if(current!==null&&current!==-Infinity)patches.push({path:['b',key],value:packet(current+ratioLog)});
      for(const [id,values]of Object.entries(inputs)){const k=`currentStat:${type}`;if(!own(values,k))continue;const l=current??bn(values[k]);if(l!==null&&l!==-Infinity)(shared[id]||={})[k]=dec(l+ratioLog);}
      if(income[type])rates[income[type]]=(rates[income[type]]||1)*10**ratioLog;
      return types.includes(type)?ratioLog*(decreases.has(type)?-1:1):0;
    }
    function effect(type,before,after,vt){
      if(!types.includes(type))return 0;
      if(type===70)invalidated.add('affectedShare:70');
      let gain;
      if(vt===1){
        const current=field(`currentStat:${type}`,`현재 전체 ${data.statNames[type]||type}`,profileBonusDecimal(snapshot,type),{type:'text',shared:true});
        const multiplier=field(`incrementMultiplier:${type}`,'증가분의 후속 적용 배율',null,{min:Number.MIN_VALUE,shared:true});
        const l=bn(current),delta=(after-before)*multiplier,r=Math.sign(delta)*10**(Math.log10(Math.abs(delta))-l);
        if(!(r>-1)||!Number.isFinite(r)||l===-Infinity)throw Error('현재 효과 기준값을 확인하세요.');
        gain=Math.log1p(r)/Math.LN10;updates[`currentStat:${type}`]=dec(l+gain);(shared.__shared||={})[`currentStat:${type}`]=dec(l+gain);
      }else{
        const factor=v=>vt===2?1+v/100:vt===4?1/v:v;
        if(!(factor(before)>0&&factor(after)>0))throw Error('효과 기준값이 필요합니다.');
        gain=Math.log10(factor(after)/factor(before));
      }
      if(type===70&&vt!==1){
        const share=field('affectedShare:70','현재 무기 강화 효과 중 이 강화가 차지하는 비중',null,{min:0,max:1});
        const previousGain=gain,local=10**gain,total=1+share*(local-1);
        gain=Math.log10(total);updates['affectedShare:70']=share*local/total;
        if(updates['currentStat:70']){updates['currentStat:70']=dec(bn(updates['currentStat:70'])-previousGain+gain);(shared.__shared||={})['currentStat:70']=updates['currentStat:70'];}
      }
      return applyRatio(type,gain);
    }
    try{
      if(snapshot?.v!==1)throw Error('프로필을 먼저 조회하세요.');
      const c=calc({field,effect,applyRatio,setLevel,patches,updates,shared});
      if(c?.complete){out.completed.push(base);return;}
      if(!c||!(c.gainLog10>0)||!Number.isFinite(c.gainLog10))throw Error('선택 목표에 직접 증가 효과가 없습니다.');
      out.candidates.push({...base,...c,scope:types.every(t=>income[t])?'production':'current',transition:{snapshot:patches,inputs:{...shared,[action.id]:{...shared[action.id],...updates}},incomeMultipliers:rates,invalidateInputKeys:[...invalidated]}});
    }catch(e){out.blocked.push({...base,reason:e.message,needs:fields.filter(f=>f.source==='미제공').map(f=>f.key)});}
    finally{if(fields.length)out.inputDefinitions.push({...base,fields});}
  }
  const available=(f,automatic=null)=>{if(!f('available','현재 해금·선행 조건 충족',automatic,{type:'boolean'}))throw Error('선행 조건 충족 후 투자할 수 있습니다.');};
  const act=(table,row,contentId,name)=>({id:`advanced:${table}:${row.Id}`,name:name||(/^s\d+:/.test(row.label)?`${data.statNames[row.Type??row.UpgradeType]||table} · ${row.Id}`:row.label),family:contentId,contentId,table});
  for(const r of s.SingularityUpgrade||[])for(const axis of ['m','1','2']){
    const prefix=axis==='m'?'Main':`SubType${axis}`,type=r[axis==='m'?'MainType':prefix],vt=r[axis==='m'?'MainValueType':`${prefix}ValueType`],up=r[axis==='m'?'MainValueUp':`${prefix}ValueUp`];
    if(!types.includes(type))continue;
    run({...act('SingularityUpgrade',r,'singularity',`${r.label} · ${axis==='m'?'주 연구':`보조 ${axis}`}`),id:`advanced:SingularityUpgrade:${r.Id}:${axis}`},({field,effect,setLevel})=>{
      const id=`${r.Id}-${axis}`,main=field('mainLevel','현재 주 연구 단계',level(snapshot,'singular_research_levels',`${r.Id}-m`),{whole:true,max:r.MaxLevel});
      const n=axis==='m'?main:field('level','현재 보조 연구 단계',level(snapshot,'singular_research_levels',id),{whole:true,max:main*r.SubLevel});
      if(n>=(axis==='m'?r.MaxLevel:main*r.SubLevel))return {complete:true};
      if(!main)available(field);
      let exponent=n,extra=0;
      if(axis!=='m'){const other=axis==='1'?'2':'1',otherLevel=field('otherLevel','다른 보조 연구 단계',level(snapshot,'singular_research_levels',`${r.Id}-${other}`),{whole:true,max:main*r.SubLevel});exponent=(n+otherLevel)/(2*r.SubLevel);extra=Math.log10(r.SubCostMultiplier);}
      const multiplier=bn(field('costMultiplier','랭크업 요구 파워 비용 배율',numberDecimal(snapshot.b?.RankPowerDown),{type:'text'}));
      if(!Number.isFinite(multiplier))throw Error('비용 배율은 0보다 커야 합니다.');
      const log=Math.max(0,logValue(String(r.MainCost))+extra+exponent*Math.log10(Number(r.MainCostUp))+multiplier);
      const value=l=>[3,4].includes(vt)?up**l:up*l;
      setLevel('singular_research_levels',id,n+1);
      return {from:n,to:n+1,costs:[cost('101:0',log<3?Math.log10(Math.max(1,Math.trunc(10**log+1e-9))):log)],gainLog10:effect(type,value(n),value(n+1),vt)};
    });
  }
  for(const r of s.SingularityDepth||[])for(const axis of [1,2]){
    const type=r[`Upgrade${axis}Type`];if(!types.includes(type))continue;
    run({...act('SingularityDepth',r,'singularity',`${r.label} · 심도 강화 ${axis}`),id:`advanced:SingularityDepth:${r.Id}:${axis}`},({field,effect,setLevel})=>{
      const id=`${r.Id}-${axis}`,item=snapshot.g?.depth_levels?.[id];
      if(field('done','강화 완료 여부',own(item,'d')?item.d:null,{type:'boolean'}))return {complete:true};
      available(field);setLevel('depth_levels',id,true,'d');
      const vt=r[`Upgrade${axis}ValueType`];
      return {from:0,to:1,costs:[cost('129:0',Math.log10(r[`Upgrade${axis}Cost`]))],gainLog10:effect(type,[3,4].includes(vt)?1:0,r[`Upgrade${axis}Value`],vt),note:'심도 활성화 및 랭크 선행 조건 충족 후 일회 투자'};
    });
  }
  for(const r of s.Revelation||[]){if(!types.includes(r.Type))continue;
    run(act('Revelation',r,'oracle'),({field,effect,setLevel})=>{
      const item=snapshot.g?.revelation_levels?.[r.Id];if(item?.d)return {complete:true};
      const cap=field('cap','현재 계시 강화 상한',item?.c??null,{whole:true});
      const n=field('level','현재 계시 강화 단계',level(snapshot,'revelation_levels',r.Id),{whole:true,max:cap});if(n===cap)return {complete:true};
      // RevelationUpgrade @3be0af0 checks the current level/cap and resources;
      // a supplied, not-yet-capped row has no additional unlock predicate.
      if(!n)available(field,level(snapshot,'revelation_levels',r.Id)!==null&&item?.c>0?true:null);
      const setting=s.OracleSetting[0],prefix=r.IsMiracleCrystalCost?'RevelationMiracleCrystal':'Revelation';
      const log=Math.log10(setting[`${prefix}Cost`])+n*Math.log10(setting[`${prefix}CostUp`])+Math.max(0,r.Circle-1)*Math.log10(setting[`${prefix}CostUpCircle`])+Math.log10(r.CostMultiplier);
      setLevel('revelation_levels',r.Id,n+1);
      return {from:n,to:n+1,costs:[cost(r.IsMiracleCrystalCost?'122:0':'123:0',log)],gainLog10:effect(r.Type,!n&&[3,4].includes(r.ValueType)?1:r.Value*n,r.Value*(n+1),r.ValueType)};
    });
  }
  for(const r of s.Destiny||[]){if(!types.includes(r.Type))continue;
    run(act('Destiny',r,'destiny',`${(BONUS_LABELS[data.statNames[r.Type]] || data.statNames[r.Type] || '운명').replace(/ 보너스$/, '')} 축복`),({field,effect,patches,updates})=>{
      const rank=field('rank','현재 운명 랭크',record(snapshot,'destiny_rank'),{whole:true});
      const raw=field('vault','현재 저장고 누적 효과',numberDecimal(snapshot.g?.destiny_vault?.[r.Id]?.w));
      const increment=destinyIntensity(rank)**r.Pow, count=blessingCounts[`advanced:Destiny:${r.Id}`] ?? 1;
      if(!Number.isSafeInteger(count)||count<1)throw Error('축복 횟수를 확인하세요.');
      const after=raw+increment*count;
      patches.push({path:['g','destiny_vault',String(r.Id),'w'],value:packet(Math.log10(after))});updates.vault=after;
      return {from:raw,to:after,purchaseCount:count,blessing:{type:r.Type,q:(100+raw)/increment,increment},costs:[cost('16:0',Math.log10(r.Cost*count))],gainLog10:effect(r.Type,raw,after,r.ValueType),note:`현재 운명 랭크의 축복 강도와 저장고 누적값으로 축복 ${count}회 계산`};
    });
  }
  for(const r of s.Exploration||[]){if(!types.includes(r.Type))continue;
    run(act('Exploration',r,'exploration',`${r.label} · 시뮬레이션`),({field,effect,setLevel,updates,shared})=>{
      const setting=s.ExplorationSetting[0],n=field('level','현재 시뮬레이션 단계',level(snapshot,'simulation_levels',r.Id),{whole:true,max:setting.SimulationUpgradeLevelMax});
      if(n===setting.SimulationUpgradeLevelMax)return {complete:true};
      const core=field('core','시뮬레이션 코어 단계',record(snapshot,'simulation_core'),{whole:true});
      const raw=field('regionBonus','현재 해당 탐사지역 전체 효과값 (시뮬레이션·문명 등 포함)',null,{min:Number.MIN_VALUE});
      const gain=setting.SimulationUpgradeBonus*setting.SimulationCoreUpgradeBonus**core;
      const after=raw*(1+(n+1)*gain/100)/(1+n*gain/100);
      setLevel('simulation_levels',r.Id,n+1);updates.regionBonus=after;
      if(inputs['advanced:SimulationCore']?.[`regionBonus:${r.Id}`]!==undefined)(shared['advanced:SimulationCore']||={})[`regionBonus:${r.Id}`]=after;
      return {from:n,to:n+1,costs:[cost('21:0',Math.log10(r.SimulationCost))],gainLog10:effect(r.Type,raw,after,r.ValueType),note:'탐사지역의 기존 최종 효과를 기준으로 시뮬레이션 증가분만 적용. 일반 지도 비용.'};
    });
  }
  if((s.Exploration||[]).some(r=>types.includes(r.Type)))run({id:'advanced:SimulationCore',name:'탐사 시뮬레이션 코어',contentId:'exploration',family:'exploration'},({field,effect,applyRatio,patches,updates,shared})=>{
    const rows=s.Exploration,setting=s.ExplorationSetting[0],n=field('level','시뮬레이션 코어 단계',record(snapshot,'simulation_core'),{whole:true,max:rows.length});
    if(n>=rows.length)return {complete:true};
    available(field); // Native requires at least n+1 unlocked exploration regions.
    const price=rows.find(r=>r.Id===n+1);if(!price)throw Error('다음 코어 비용표가 없습니다.');
    let total=0;
    for(const row of rows){
      const actionId=`advanced:Exploration:${row.Id}`;
      if(!types.includes(row.Type)){
        // A core upgrade also changes regions outside the scoring objective.
        // Refresh any already-entered contribution so a production-preparation
        // route cannot reuse the old power-region value in its next step.
        const previous=inputs['advanced:SimulationCore']?.[`regionBonus:${row.Id}`]??inputs[actionId]?.regionBonus;
        if(previous===undefined||previous===null)continue;
        const lv=level(snapshot,'simulation_levels',row.Id)??inputs[actionId]?.level??inputs['advanced:SimulationCore']?.[`simulationLevel:${row.Id}`];
        let after=null;
        if(int(lv)&&Number.isFinite(Number(previous))){
          const bonus=setting.SimulationUpgradeBonus*lv*setting.SimulationCoreUpgradeBonus**n;
          after=Number(previous)*(1+bonus*setting.SimulationCoreUpgradeBonus/100)/(1+bonus/100);
          if(row.ValueType===2)applyRatio(row.Type,Math.log10((1+after/100)/(1+Number(previous)/100)));
        }
        updates[`regionBonus:${row.Id}`]=after;(shared[actionId]||={}).regionBonus=after;
        continue;
      }
      const lv=field(`simulationLevel:${row.Id}`,`${row.label} 시뮬레이션 단계`,level(snapshot,'simulation_levels',row.Id),{whole:true,max:setting.SimulationUpgradeLevelMax});
      if(!lv)continue;
      const raw=field(`regionBonus:${row.Id}`,`${row.label} 현재 최종 지역 효과`,null,{min:Number.MIN_VALUE,sharedValue:inputs[actionId]?.regionBonus});
      const bonus=setting.SimulationUpgradeBonus*lv*setting.SimulationCoreUpgradeBonus**n;
      const after=raw*(1+bonus*setting.SimulationCoreUpgradeBonus/100)/(1+bonus/100);
      total+=effect(row.Type,raw,after,row.ValueType);updates[`regionBonus:${row.Id}`]=after;
      (shared[actionId]||={}).regionBonus=after;
    }
    patches.push({path:['r','simulation_core','n'],value:n+1});updates.level=n+1;
    return {from:n,to:n+1,costs:[cost('21:1',Math.log10(price.SimulationCoreCost))],gainLog10:total,note:'상위 지도(Map 종류 1) 비용. 현재 목표와 관련된 탐사지역의 시뮬레이션 효과를 함께 재계산합니다.'};
  });
  out.resources['21:1']={name:'상위 탐사지도 (Map 1)',snapshotKey:null};
  for(const r of s.SingularSpace||[]){if(!types.includes(r.UpgradeType))continue;
    run(act('SingularSpace',r,'singular_space'),({field,effect,setLevel})=>{
      const repeat=Math.floor(r.Id/1000)===34,group=repeat?'possibility_list':'axis_horizon_list',item=snapshot.g?.[group]?.[r.Id];
      let n,cap;
      if(repeat){cap=field('cap','현재 가능성 강화 상한',item?.c??null,{whole:true});n=field('level','현재 가능성 강화 단계',level(snapshot,group,r.Id),{whole:true,max:cap});}
      else {cap=1;n=field('done','축 지평선 강화 완료',own(item,'d')?item.d:null,{type:'boolean'})?1:0;}
      if(n>=cap)return {complete:true};if(!n)available(field);
      const before=repeat?r.UpgradeValue+r.UpgradeValueUp*n:[3,4].includes(r.UpgradeValueType)?1:0;
      const after=r.UpgradeValue+r.UpgradeValueUp*(n+1);
      const costs=[cost(`${r.CostType}:0`,Math.log10(r.Cost))];if(r.Cost2Type&&r.Cost2)costs.push(cost(`${r.Cost2Type}:0`,Math.log10(r.Cost2)));
      setLevel(group,r.Id,repeat?n+1:true,repeat?'n':'d');
      return {from:n,to:n+1,costs,gainLog10:effect(r.UpgradeType,before,after,r.UpgradeValueType),note:'원본 상수 비용 및 UpgradeValue + UpgradeValueUp × 현재 단계. 공개통계 강화 상한 적용.'};
    });
  }
  for(const r of s.CollapseDrive||[]){if(!r.IsCommonUpgrade||!(r.Type||[]).some(t=>types.includes(t)))continue;
    run(act('CollapseDrive',r,'collapse_drive'),({field,effect,setLevel})=>{
      const n=field('level','현재 공통 드라이브 강화 단계',level(snapshot,'drive_levels',r.Id),{whole:true});if(r.MaxLevel>0&&n>=r.MaxLevel)return {complete:true};
      const raw=l=>r.ValueType===3?r.Value*r.ValueUp**l:r.ValueType===4?r.Value/r.ValueUp**l:r.Value+r.ValueUp*l;
      setLevel('drive_levels',r.Id,n+1);
      return {from:n,to:n+1,costs:[cost('133:0',Math.log10(r.CommonCost+r.CommonCostUp*n))],gainLog10:r.Type.reduce((sum,t)=>sum+effect(t,raw(n),raw(n+1),r.ValueType),0)};
    });
  }
  for(const r of s.DimensionBlackHole||[]){if(!types.includes(r.Type))continue;
    run(act('DimensionBlackHole',r,'black_hole'),({field,applyRatio,patches,updates})=>{
      const item=snapshot.g?.blackhole_list?.[r.Id];
      if(!field('unlocked','블랙홀 해금 완료',own(item,'d')?item.d:null,{type:'boolean'}))throw Error('블랙홀 해금 후 투자량을 비교할 수 있습니다.');
      const old=bn(field('invested','기존 누적 차원 투자량',numberDecimal(item?.w2),{type:'text'}));
      const invest=bn(field('investment','다음 투자 차원 수량',null,{type:'text'}));if(!Number.isFinite(invest))throw Error('투자량은 0보다 커야 합니다.');
      const next=add(old,invest),before=blackHoleBonusLog(old,r),after=blackHoleBonusLog(next,r);
      const ratio=r.ValueType===2?add(0,after-2)-add(0,before-2):after-before;
      patches.push({path:['g','blackhole_list',String(r.Id),'w2'],value:packet(next)},{path:['g','blackhole_list',String(r.Id),'w'],value:packet(after)});updates.invested=dec(next);
      return {from:dec(old),to:dec(next),costs:[cost('135:0',invest)],gainLog10:applyRatio(r.Type,ratio),note:'투자 수량 단위 비교. 연속 투자 후 누적 차원량과 한계 효과를 재계산합니다.'};
    });
  }
  return out;
}
