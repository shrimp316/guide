import { GROWTH_OBJECTIVES } from './objectives.js';
import { logValue } from './engine.js';
import { profileCurrentLevel, profileUpgradeReference, profileHubReference } from './profile-growth-state.js';
import { PROFILE_BONUS_KEYS as bonusKeys, profileDecimal as snapshotDecimal } from './profile-bonuses.js';
import { resolveBeastCurrentEffect } from './beast-current-effects.js';
import { beastEnhanceShare } from './beast-enhance-share.js';

// Formula evidence: Upgrade 0x415c934/0x4142774; research 0x4142e88;
// TruthUpgrade value 0x415ed94, cost 0x414d6ac (LINEAR, not exponential);
// QuantumUpgrade 0x4161a8c/0x4156ce4; CosmicLab 0x4160590/0x416026c;
// OvermindStellar 0x4162564/0x4162360; OvermindHyper 0x41627d4/0x416268c.
// Science formulas are also documented in new-world/engine/status/soul_science.js.
const own = (obj, key) => Object.hasOwn(obj || {}, key);
const integer = n => Number.isSafeInteger(n) && n >= 0;
const arr = v => Array.isArray(v) ? v : [v];
const at = (v, i) => arr(v)[i] ?? arr(v)[0];
const decreases = new Set([71, 200, 201, 202, 204]);
const production = new Set([1, 300, 310, 311, 320, 330, 340, 343, 345, 350, 356, 360, 361, 362, 363, 364, 527, 528, 530, 540, 541, 542, 553, 711]);
const readyFormulas = new Set(['research','upgrade','truth','quantum','cosmic','stellar','hyper','innovation','hub','carriage','cosmicBox','war','cube','overmindQuantum','innovationTarget','devil']);
const incomeResources = {1:'100:0',300:'102:0',320:'105:0',340:'107:0',343:'112:0',345:'120:0',350:'110:0',356:'136:0',528:'124:0',530:'125:0',542:'127:0',553:'148:0'};
const addLog = (a,b) => a === -Infinity ? b : b === -Infinity ? a : Math.max(a,b) + Math.log10(1 + 10 ** -Math.abs(a-b));
const positiveLog = n => { const v = logValue(n); if (v === null || v === -Infinity) throw new Error('양수인 원본 비용이 필요합니다.'); return v; };
function decimal(log) {
  if (log === -Infinity) return '0';
  if (!Number.isFinite(log)) throw new Error('수치 범위를 벗어났습니다.');
  return `${10 ** (log - Math.floor(log))}e${Math.floor(log)}`;
}
function clampCost(log) { return log < 3 ? Math.log10(Math.max(1, Math.trunc(10 ** log + 1e-10))) : log; }
function growthCost(base, up, level, type = 3) {
  const log = positiveLog(base);
  if (type === 3 || type === 4) return log + level * Math.log10(up) * (type === 3 ? 1 : -1);
  if (type === 1 && up >= 0) return addLog(log, up && level ? Math.log10(up) + Math.log10(level) : -Infinity);
  throw new Error('비용 증가식의 원본 분기를 확인해야 합니다.');
}
function cost(resource, log) { return { resource, amountLog10: log, amount: decimal(log) }; }
function valueFactor(raw, type) {
  if (type === 2) return 1 + raw / 100;
  if (type === 3) return raw;
  if (type === 4) return 1 / raw;
  throw new Error('해당 효과 유형은 현재 전체 기준값이 필요합니다.');
}
const metadataCache=new WeakMap();
function metadata(data){let result=metadataCache.get(data);if(!result){result={effects:new Map()};metadataCache.set(data,result);}return result;}
function baseEffects(action,data){const cache=metadata(data).effects;if(!cache.has(action))cache.set(action,computeBaseEffects(action,data));return cache.get(action);}
function computeBaseEffects(action, data) {
  const r = action.row;
  if(action.formula==='cosmic'&&r.Type===0){
    const star=data.targets.StarSign?.find(t=>t.Id===r.Target);
    return star?[{type:star.Type,valueType:star.ValueType,star}]:[];
  }
  if(action.formula==='innovationTarget')return [{type:Math.floor(r.Id/1000)===5?30:1,valueType:3}];
  if(action.formula==='devil')return [{type:Math.floor(r.Id/1000)===0?2:Math.floor(r.Id/1000)===2?200:204,valueType:3}];
  if(['war','cube','overmindQuantum'].includes(action.formula)){
    const table=action.formula==='war'?(r.TargetType===232?'SoulAltar':'Upgrade'):action.formula==='overmindQuantum'?'QuantumUpgrade':Math.floor(r.Id/1000)===9?'DivineBeast':'Innovation';
    const targetId=r.QuantumUpgradeId??r.TargetId??r.Id;
    const target=data.targets[table]?.find(x=>(x.Id??x.Level)===targetId);
    return (target?.TypeList||[]).map((type,i)=>({type,valueType:at(target.ValueTypeList??target.ValueType,i),targetTable:table,targetId,target}));
  }
  if (action.formula === 'stellar') return [{type:r.Type, valueType:r.ValueType, base:r.Value}, ...(r.Type2 ? [{type:r.Type2,valueType:r.ValueType2,base:r.Value2}] : [])];
  if (['cosmic','hub','cosmicBox'].includes(action.formula)) return [{type:r.Type,valueType:r.ValueType,base:r.Value,up:r.ValueUp}];
  if (action.formula === 'carriage') return [{type:r.UpgradeType,valueType:r.UpgradeValueType,base:r.UpgradeValue}];
  if (action.formula === 'innovation') return r.TypeList.map(type => ({type,valueType:r.ValueType,base:data.settings.InnovationSetting.ValueUp}));
  return (r.TypeList || []).map((type,i) => ({type, valueType:at(r.ValueTypeList ?? r.ValueType,i),
    base:at(r.ValueList ?? r.Value ?? 1,i), up:at(r.ValueUpList ?? r.ValueUp,i)}));
}
export function fullGrowthObjectives(data) {
  const cached=metadata(data);if(cached.objectives)return cached.objectives;
  const types = [...new Set(data.actions.flatMap(a => baseEffects(a,data).map(e => e.type)))].filter(Number.isInteger).filter(t => t > 0).sort((a,b)=>a-b);
  return cached.objectives=[...GROWTH_OBJECTIVES, ...types.map(type => ({id:`stat:${type}`,label:data.statNames[type] || `보너스 ${type}`,types:[type]}))];
}
export function fullGrowthCost(action, level, { researchMultiplier = 1 } = {}) {
  const r = action.row, formula = action.formula;
  if (formula === 'research') return [cost('100:0',clampCost(growthCost(r.Cost,r.CostUp,level,r.CostUpType)+positiveLog(researchMultiplier)))];
  if (formula === 'upgrade') return [cost(`${r.CostType}:${r.CostId}`,clampCost(growthCost(r.Cost,r.CostUp,level,r.CostUpType)))];
  if (formula === 'truth') return [cost('115:0',clampCost(growthCost(r.Cost,Math.trunc(r.CostUp),level,1)))];
  if (formula === 'quantum' || formula === 'hub') return [cost('125:0',clampCost(growthCost(r.Cost,r.CostUp,level)))];
  if (formula === 'innovation' || formula === 'innovationTarget') return [cost('105:0',clampCost(growthCost(r.Cost,r.CostUp,level)))];
  if (formula === 'war') return [cost('101:0',clampCost(growthCost(r.Cost,r.CostUp,level)))];
  if (formula === 'cube') return [cost('100:0',clampCost(growthCost(r.Cost,r.CostUp,level)))];
  if(formula==='overmindQuantum')return [cost(`${r.CostType}:0`,clampCost(growthCost(r.Cost,Number(r.CostUp),level,1)))];
  if (formula === 'devil') return [cost('102:0',clampCost(positiveLog(r.Cost)+level * Math.log10(r.CostUp) * r.CostUpPow ** level))];
  if (formula === 'cosmic') {
    const rows = [cost(`${r.CostType}:${r.CostId}`,clampCost(growthCost(r.Cost,r.CostUp,level,r.CostUpType)))];
    if (r.ExtraCostType && (r.ExtraCost || r.ExtraCostUp)) rows.push(cost(`${r.ExtraCostType}:${r.ExtraCostId}`,Math.log10(r.ExtraCost+r.ExtraCostUp*level)));
    return rows;
  }
  if(formula==='carriage')return [cost(`${r.UpgradeCostType}:${r.UpgradeCostId}`,clampCost(growthCost(r.UpgradeCost,r.UpgradeCostUp,level,r.UpgradeCostUpType)))];
  if(formula==='cosmicBox')return [cost(`${r.CostType}:${r.CostId}`,clampCost(growthCost(r.Cost,r.CostUp,level,r.CostUpType)))];
  if (formula === 'stellar') {
    const log = r.CostUpType === 3 ? growthCost(r.Cost,r.CostUp,level) : addLog(growthCost(r.Cost,r.CostUp,level,1), level>1 && r.CostUp2>0 ? Math.log10(r.CostUp2*level*(level-1)/2) : -Infinity);
    return [cost(`${r.CostType}:0`,clampCost(log))];
  }
  if (formula === 'hyper') {
    const rows=[cost(`${r.CostType}:0`,clampCost(growthCost(r.Cost,r.CostUp,level)))];
    const stones=r.CostRuinStone+r.CostRuinStoneUp*level;
    if(stones>0) rows.push(cost('23:0',Math.log10(stones)));
    return rows;
  }
  throw new Error('이 콘텐츠의 비용 적용식 검증이 필요합니다.');
}
export function fullGrowthValue(action, effect, level, context = {}) {
  const r=action.row, f=action.formula, {base,up,valueType}=effect;
  if (['research','upgrade'].includes(f)) {
    if(r.ValueUpType===3) return base*up**level;
    if(r.ValueUpType===4) return base/up**level;
    if(r.ValueUpType===1) return base+up*level;
  }
  if(f==='truth') return base+up*level;
  if(f==='quantum') return up**level;
  if(f==='stellar'||f==='hyper') return ([3,4].includes(valueType)?base**level:base*level)*(f==='hyper'?(context.reference??1):1);
  if(f==='hub')return (base+up*level)*(context.reference??1);
  if(f==='carriage')return r.UpgradeValueUpType===3?base**level:r.UpgradeValueUpType===4?base**-level:base*level;
  // CosmicBoxUpgrade uses (level-1) for positive ValueUp; differs from CosmicLab.
  if(f==='cosmicBox'){
    if(up>0){if(level===0)return 0;return r.ValueUpType===3?base*up**(level-1):r.ValueUpType===4?base/up**(level-1):base+up*(level-1);}
    return r.ValueUpType===3?base**level:r.ValueUpType===4?base**-level:base*level;
  }
  if(f==='cosmic') {
    if(r.ValueUpType===3) return base**level;
    if(r.ValueUpType===4) return base**-level;
    return up>0 ? level*(2*base+(level-1)*up)/2 : base*level;
  }
  if(f==='innovation') return base**level * (level>0?Math.max(1,(context.reference ?? 1)*r.ReferMultiplier):1) * (context.cubeMultiplier ?? 1);
  throw new Error('이 콘텐츠의 효과 적용식 검증이 필요합니다.');
}
function snapshotLevel(snapshot, action) {
  if(!action.group) return null;
  return profileCurrentLevel(snapshot, action.group, action.row.Id, {
    cap:action.row.MaxLevel??action.row.UpgradeLevel??null, historical:!!action.currentIsHistorical,
  });
}
function pairs(text,{weights=false}={}) {
  if(typeof text!=='string'||!text.trim())throw new Error('ID:값 형식으로 입력하세요.');
  const result=new Map();
  for(const pair of text.split(',')) {
    const match=/^\s*(\d+)\s*:\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*$/i.exec(pair);
    if(!match)throw new Error('ID:값을 쉼표로 구분하세요. 예: 5011:0.7,5012:0.3');
    const id=Number(match[1]),n=Number(match[2]);
    if(result.has(id)||!Number.isFinite(n)||n<0||(!weights&&!integer(n)))throw new Error('중복 ID 또는 값 범위를 확인하세요.');
    result.set(id,n);
  }
  if(weights&&Math.abs([...result.values()].reduce((s,n)=>s+n,0)-1)>1e-8)throw new Error('현재 기여비중의 합계는 1이어야 합니다.');
  return result;
}
/** Actual target effects: upgrading one innovation changes the total-count
 * multiplier of ALL weapon/brick innovations. Recompute every target instead
 * of incorrectly treating the purchased row as the only affected row. */
export function innovationTargetRatios(action,data,levels,weights) {
  const weapon=Math.floor(action.row.Id/1000)===5;
  const rows=data.actions.filter(a=>a.formula==='innovationTarget'&&Math.floor(a.row.Id/1000)===(weapon?5:2));
  const sum=rows.reduce((s,a)=>s+(levels[a.row.Id]??0),0),setting=data.settings.InnovationSetting;
  const factor=(lv,total)=>1+setting.UpgradeBonus*lv*(1+setting[weapon?'WeaponUpgradeBonus':'BrickUpgradeBonus']*total/100)/100;
  const targets=data.targets[weapon?'Weapon':'Block'];
  const ratios=new Map();
  for(const [id]of weights){
    const target=targets.find(t=>t.Id===id);
    if(!target||!weapon&&(target.IsSpecial||id>=2900&&id<3000))throw new Error('현재 모드에서 사용할 수 없는 비교 대상 ID입니다.');
    let log=0;
    for(const a of rows){
      const r=a.row,lv=levels[r.Id]??0;
      if(id!==r.Id&&!(r.IncludeAllUpper&&id>r.Id&&(!weapon||!target.IsDefault)))continue;
      log+=Math.log10(factor(lv+(r.Id===action.row.Id?1:0),sum+1)/factor(lv,sum));
    }
    ratios.set(id,10**log);
  }
  return ratios;
}
export function devilTargetRatios(action,data,targets) {
  const kind=Math.floor(action.row.Id/1000),rows=data.actions.filter(a=>a.formula==='devil'&&Math.floor(a.row.Id/1000)===kind);
  const increment=data.settings.DevilOrderSetting[kind===0?'RankUpgradeValue':kind===2?'BrickUpgradeValue':'DivineBeastUpgradeValue'];
  return new Map([...targets].map(([id])=>{
    if(kind!==0&&!data.targets[kind===2?'Block':'DivineBeast'].some(r=>r.Id===id&&!(kind===2&&(r.IsSpecial||id>=2900&&id<3000))))throw new Error('현재 모드에 존재하는 대상 ID를 입력하세요.');
    // C.DevilOrder*UpgradeLevel sums all upgrades up to the receiving row.
    // IncludeAllUpper then also applies that receiving row to later targets.
    const count=rows.filter(a=>a.row.Id>=action.row.Id&&(id===a.row.Id||a.row.IncludeAllUpper&&id>a.row.Id)).length;
    return [id,increment**(count*(kind===0?1:-1))];
  }));
}
/** Profile values always win over hand-entered values; unknown is never zero. */
export function buildFullGrowthEfficiency(snapshot, data, { objective='power', inputs={} }={}) {
  const objectives=fullGrowthObjectives(data), target=objectives.find(o=>o.id===objective);
  if(!target) return {candidates:[],blocked:[],completed:[],inputDefinitions:[],resources:data.resources,objectives,coverage:'이 목표에 해당하는 추가 콘텐츠가 없습니다.',familyCoverage:[]};
  const candidates=[],blocked=[],completed=[],inputDefinitions=[];
  const trackedTypes=new Set([...target.types,71,201,...Object.keys(incomeResources).map(Number),...Object.values(inputs).flatMap(values=>Object.keys(values||{}).filter(key=>/^currentStat:\d+$/.test(key)).map(key=>Number(key.split(':')[1])))]);
  for(const action of data.actions) {
    const allEffects=baseEffects(action,data);
    if(!allEffects.some(e=>target.types.includes(e.type)))continue;
    const effects=allEffects.filter(e=>trackedTypes.has(e.type));
    const r=action.row, values=inputs[action.id]||{}, fields=[],missing=[];
    const base={id:action.id,name:r.label,family:action.family,contentId:action.contentId,objective,
      iconStatTypes:allEffects.filter(e=>target.types.includes(e.type)).map(e=>e.type),comparisonBasis:'stat',source:{record:r.recordKey,evidence:data.source.evidence},stateProvenance:[]};
    function field(key,label,automatic=null,options={}) {
      const supplied=automatic!==null&&automatic!==undefined;
      let value=supplied?automatic:options.shared&&own(inputs.__shared,key)?inputs.__shared[key]:values[key];
      if(value===null||value===undefined||value==='')value=null;
      else if(options.type==='boolean') {if(typeof value!=='boolean')throw new Error(`${label}: 예/아니오를 선택하세요.`);}
      else if(options.type==='text'){if(typeof value!=='string')throw new Error(`${label}: 문자열을 입력하세요.`);}
      else if(options.type==='decimal'){const log=logValue(value,label);if(log===null||log===-Infinity&&!options.allowZero)throw new Error(`${label}: ${options.allowZero?'0 이상 값을':'양수를'} 입력하세요.`);value=String(value);}
      else {value=Number(value);if(!Number.isFinite(value)||value<(options.min??0)||value>(options.max??Number.MAX_VALUE)||options.whole&&!integer(value))throw new Error(`${label}: 입력 범위를 확인하세요.`);}
      const source=options.source??(supplied?'공개통계':value===null?'미제공':'사용자입력');
      fields.push({key,label,type:options.type||'number',required:true,...options,value,source});
      if(value===null)missing.push(key);else base.stateProvenance.push({field:key,value,source});
      return value;
    }
    try {
      if(snapshot?.v!==1) throw new Error('프로필을 먼저 조회하세요.');
      if(!readyFormulas.has(action.formula)) throw new Error('원본 비용·효과의 적용식 검증이 필요합니다.');
      const item=snapshot.g?.[action.group]?.[r.Id];
      const masterCap=r.MaxLevel??r.UpgradeLevel;
      const cap=integer(item?.c)?item.c:action.formula==='devil'?field('cap','현재 강화 상한',null,{whole:true,max:100000}):masterCap;
      const level=field('level',action.currentIsHistorical?'초기화 이후 현재 연구 단계 (프로필은 최고 기록 포함)':'현재 강화 단계',snapshotLevel(snapshot,action),{whole:true,max:cap??Number.MAX_SAFE_INTEGER});
      if(level!==null&&cap!==undefined&&level>=cap){completed.push(base);continue;}
      if(level===0||level===null)field('available','현재 게임에서 이 강화를 실행할 수 있나요?',null,{type:'boolean'});
      if(fields.find(f=>f.key==='available')?.value===false)throw new Error('현재 해금·선행 조건을 충족하지 않습니다.');
      const context={},preShared={};
      if(action.formula==='innovationTarget'||action.formula==='devil') {
        const type=effects[0].type,kind=Math.floor(r.Id/1000);
        let weights;
        if(action.formula==='devil'&&kind===0){
          const rank=field('currentRank','현재 랭크 (최고 랭크와 다름)',null,{whole:true,min:1,shared:true});
          if(rank!==null)weights=new Map([[rank,1]]);
        }else{
          const name=type===30?'무기 대미지':type===1?'벽돌 골드':type===200?'벽돌 내구도':'사냥 대상 신수 생명력';
          const raw=field(`contributionWeights:${type}`,`현재 ${name} 대상별 기여비중 (ID:비중, 합계 1)`,null,{type:'text',shared:true});
          if(raw!==null)weights=pairs(raw,{weights:true});
        }
        if(weights&&level!==null){
          let ratios;
          if(action.formula==='innovationTarget'){
            const rows=data.actions.filter(a=>a.formula==='innovationTarget'&&a.group===action.group),levels={},unknown=[];
            for(const a of rows){const n=snapshotLevel(snapshot,a);if(n===null)unknown.push(a.row.Id);else levels[a.row.Id]=n;}
            if(unknown.length){
              const raw=field(`innovationLevels:${type}`,`조회되지 않은 혁신 단계 (ID:단계, 생략한 ID는 0): ${unknown.join(',')}`,null,{type:'text',shared:true});
              if(raw!==null){const entered=pairs(raw);for(const id of unknown)levels[id]=entered.get(id)??0;entered.set(r.Id,level+1);preShared[`innovationLevels:${type}`]=[...entered].map(([id,n])=>`${id}:${n}`).join(',');}
            }
            levels[r.Id]=level;
            if(!missing.length){
              ratios=innovationTargetRatios(action,data,levels,weights);
              if(type===30)context.targetRatios=innovationTargetRatios(action,data,levels,new Map(data.targets.Weapon.filter(w=>!w.IsDefault).map(w=>[w.Id,0])));
            }
          }else ratios=devilTargetRatios(action,data,weights);
          if(ratios){
            const total=[...weights].reduce((sum,[id,w])=>sum+w*ratios.get(id),0);
            context.directRatio=total;
            if(!(action.formula==='devil'&&kind===0))preShared[`contributionWeights:${type}`]=[...weights].map(([id,w])=>`${id}:${w*ratios.get(id)/total}`).join(',');
          }
        }
      }
      if(['hyper','hub'].includes(action.formula)&&r.ReferType>0)context.reference=field('reference',`현재 참조 수치 (${r.ReferType})`,action.formula==='hyper'?profileUpgradeReference(snapshot,r.ReferType,data):profileHubReference(snapshot,r.ReferType,data),{min:0});
      if(action.formula==='innovation') {
        if((level===0||r.ReferType===24)&&r.ReferType&&r.ReferMultiplier)context.reference=field('reference','이 혁신의 현재 참조 수치',profileUpgradeReference(snapshot,r.ReferType,data),{min:1});
        else context.reference=r.ReferMultiplier?1/r.ReferMultiplier:1; // cancels from the ratio at positive levels
        const cubeLevel=profileCurrentLevel(snapshot,'golden_cube_innovation_levels',r.Id);
        const cubeAction=data.actions.find(a=>a.formula==='cube'&&a.row.Id===r.Id);
        if(!cubeAction||level>0)context.cubeMultiplier=1; // absent row, or a fixed multiplier cancels
        else if(cubeAction&&cubeLevel!==null)context.cubeMultiplier=cubeAction.row.Bonus**cubeLevel;
        else context.cubeMultiplier=field('cubeMultiplier','이 혁신에 적용 중인 황금 큐브 배율',null,{min:1});
      }
      let researchMultiplier=1;
      if(action.formula==='research'){
        researchMultiplier=field('researchMultiplier','현재 연구 비용 배율',snapshotDecimal(snapshot.b?.ResearchCostDown),{type:'decimal'});
        if(level===0||effects.some(e=>e.valueType===1||e.valueType===2)){
          const war=data.actions.find(a=>a.formula==='war'&&a.row.TargetType===200&&a.row.TargetId===r.Id);
          const warLevel=war?field('warLevel','대상 연구에 적용 중인 전쟁 AI 단계',profileCurrentLevel(snapshot,'war_research_levels',war.row.Id),{whole:true}):0;
          const enhancement=field('researchEnhancement','현재 대상 연구의 추가 강화 배율 (전쟁 AI 제외)',null,{min:Number.MIN_VALUE});
          if(warLevel!==null&&enhancement!==null)context.researchEffectMultiplier=(1+(war?.row.Bonus??0)*warLevel/100)*enhancement;
        }
      }
      let gainLog10=0,changesType70=false;const calculated=[],bonusPatches=[],transitionInputs={level:level===null?null:level+1},sharedInputs=Object.keys(preShared).length?{__shared:preShared}:{},incomeMultipliers={};
      const storedDecimal=log=>{const value=decimal(log),number=Number(value);return Number.isFinite(number)?number:value;};
      const shareField=(key,value)=>{
        sharedInputs.__shared??={};sharedInputs.__shared[key]=value;
        for(const [id,entered] of Object.entries(inputs)){
          if(id==='__shared'||!own(entered,key))continue;
          sharedInputs[id]??={};sharedInputs[id][key]=value;
        }
      };
      for(const e of effects) {
        if(level===null)continue;
        let oldRaw,newRaw;
        if(action.formula==='innovationTarget'||action.formula==='devil'){
          if(context.directRatio===undefined)continue;
          oldRaw=1;newRaw=context.directRatio;
        }else if(e.star){
          // AddDimensionalArchive 0x3aea158/0x3aea328: the 201 series
          // multiplies the star bonus; the 401 series changes its exponent.
          const effect={base:r.Value,up:r.ValueUp};
          const oldValue=fullGrowthValue(action,effect,level),newValue=fullGrowthValue(action,effect,level+1);
          oldRaw=1;
          if(r.Id>=201&&r.Id<=212)newRaw=(1+newValue/100)/(1+oldValue/100);
          else if(r.Id>=401&&r.Id<=412){
            // Profile collector 0x3ae0298 copies StarSignData+0x10 to w.
            // w2 is StarSignCourseDistanceMax, NOT the current distance.
            const distance=field(`starDistance:${e.star.Id}`,`현재 ${e.star.label} 항해 거리`,snapshotDecimal(snapshot.g?.star_sign_distances?.[e.star.Id]?.w),{type:'decimal',allowZero:true,shared:true});
            if(distance===null)continue;
            const distanceLog=logValue(distance);
            newRaw=10**(Math.max(0,distanceLog-3)*e.star.BonusPow*(Math.trunc(newValue)-Math.trunc(oldValue))/100);
          }else throw new Error('별자리 강화 대상 적용식을 확인해야 합니다.');
        }else if(e.targetTable){
          const multiplier=action.formula==='war'?(1+r.Bonus*(level+1)/100)/(1+r.Bonus*level/100):action.formula==='cube'?r.Bonus:r.Value;
          const targetKey=`target:${e.targetTable}:${e.targetId}:${e.type}`;
          let automaticRaw=null;
          let reconstructedBeast=false;
          let beastRawOptions={};
          let targetLevel=null,targetLevelSource='공개통계';
          if(e.targetTable==='Innovation')targetLevel=profileCurrentLevel(snapshot,'innovation_levels',e.targetId,{cap:e.target.MaxLevel});
          else if(e.targetTable==='DivineBeast')targetLevel=profileCurrentLevel(snapshot,'beast_list',e.targetId,{cap:5});
          else if(e.targetTable==='QuantumUpgrade')targetLevel=profileCurrentLevel(snapshot,'quantum_upgrades',e.targetId,{cap:e.target.MaxLevel});
          else if(e.targetTable==='Upgrade'){
            targetLevel=profileCurrentLevel(snapshot,'research_levels',e.targetId,{cap:e.target.MaxLevel,historical:true});
            const entered=inputs[`full:Upgrade:${e.targetId}`]?.level;
            if(targetLevel===null&&entered!==undefined&&entered!==null&&entered!==''&&integer(Number(entered))&&Number(entered)<=e.target.MaxLevel){targetLevel=Number(entered);targetLevelSource='사용자입력';}
          }else if(e.targetTable==='SoulAltar'){
            const entered=inputs['supp:soul-altar']?.level;
            if(entered!==undefined&&entered!==null&&entered!==''&&integer(Number(entered))){targetLevel=Number(entered)>=(e.target.Level??e.targetId)?1:0;targetLevelSource='사용자입력';}
          }
          if(targetLevel===0)throw new Error('대상 강화가 현재 활성화되어 있지 않습니다. 대상의 현재 단계를 먼저 올리세요.');
          if(targetLevel!==null&&[3,4].includes(e.valueType)){
            // Target-independent ratios cancel the active target's current
            // raw value/reference/other multipliers exactly. No fictitious raw
            // value is displayed or written to the shared target input.
            base.stateProvenance.push({field:`targetLevel:${e.targetTable}:${e.targetId}`,value:targetLevel,source:targetLevelSource});
            const currentInput=inputs.__shared?.[targetKey]??values[targetKey];
            if(currentInput!==undefined&&Number.isFinite(Number(currentInput)))shareField(targetKey,Number(currentInput)*multiplier);
            oldRaw=1;newRaw=multiplier;
          }
          if(action.formula==='overmindQuantum'){
            const qLevel=profileCurrentLevel(snapshot,'quantum_upgrades',e.targetId,{cap:e.target.MaxLevel});
            const index=e.target.TypeList.indexOf(e.type);
            if(qLevel!==null&&qLevel>0)automaticRaw=at(e.target.ValueUp,index)**qLevel*r.Value**level;
          }
          if(e.targetTable==='DivineBeast'&&oldRaw===undefined){
            const current=resolveBeastCurrentEffect(snapshot,data,e.targetId,e.type,inputs);
            for(const input of current.fields){
              if(input.key===targetKey)continue; // Added once by field() below.
              if(!fields.some(field=>field.key===input.key))fields.push(input);
              if(input.value===null)missing.push(input.key);
            }
            if(current.value!==null){
              automaticRaw=current.value;reconstructedBeast=current.reconstructed;
              beastRawOptions={source:current.source,sourceDetail:current.sourceDetail,readOnly:current.reconstructed};
              base.stateProvenance.push({field:targetKey,value:current.value,source:current.source,sourceDetail:current.sourceDetail});
            }else if(current.fields.length)throw new Error(current.reason);
          }
          // This is the CURRENT target's displayed raw bonus, never a requested
          // future result or a formula the user would have to derive.
          if(oldRaw===undefined){
            oldRaw=field(targetKey,`현재 ${e.target.label}의 ${data.statNames[e.type]||e.type} 효과 수치`,automaticRaw,{min:Number.MIN_VALUE,shared:true,...beastRawOptions});
            if(oldRaw===null)continue;
            newRaw=oldRaw*multiplier;
            if(!reconstructedBeast)shareField(targetKey,newRaw);
          }
        }else{
          oldRaw=fullGrowthValue(action,e,level,context);
          const raisesOwnReference=action.formula==='innovation'&&r.ReferType===24||action.formula==='hub'&&r.ReferType===12;
          const nextContext=raisesOwnReference&&context.reference!==null?{...context,reference:context.reference+1}:context;
          newRaw=fullGrowthValue(action,e,level+1,nextContext);
          if(action.formula==='research'&&context.researchEffectMultiplier!==undefined){oldRaw*=context.researchEffectMultiplier;newRaw*=context.researchEffectMultiplier;}
          const targetKey=`target:${action.table}:${r.Id}:${e.type}`;
          if(oldRaw>0){for(const [id,entered] of Object.entries(inputs))if(own(entered,targetKey)){
            const old=Number(entered[targetKey]);if(Number.isFinite(old)&&old>=0){sharedInputs[id]??={};sharedInputs[id][targetKey]=old*newRaw/oldRaw;}
          }}
        }
        let before,after;
        if(e.valueType===1) {
          // AddResearches ignores unpurchased rows entirely; its base value
          // is not an existing contribution when the current level is zero.
          if(action.formula==='research'&&level===0)oldRaw=0;
          const current=field(`currentStat:${e.type}`,`현재 전체 ${data.statNames[e.type]||e.type}`,snapshotDecimal(snapshot.b?.[bonusKeys[e.type]]),{type:'decimal',shared:true});
          const downstream=field(`incrementMultiplier:${e.type}`,'이 가산 증가분에 적용 중인 후속 배율',null,{min:Number.MIN_VALUE});
          if(current===null||downstream===null)continue;
          const currentLog=logValue(current),delta=(newRaw-oldRaw)*downstream;
          const ratio=delta?1+Math.sign(delta)*10**(Math.log10(Math.abs(delta))-currentLog):1;
          if(!(ratio>0)||!Number.isFinite(ratio))throw new Error('가산 효과 범위를 확인하세요.');
          const nextLog=currentLog+Math.log10(ratio),updated=storedDecimal(nextLog);
          before=Number(current);after=before+delta;
          if(!Number.isFinite(before)||!Number.isFinite(after)){before=1;after=ratio;}
          transitionInputs[`currentStat:${e.type}`]=updated;
          shareField(`currentStat:${e.type}`,updated);
        }else{before=level===0&&!e.targetTable?1:valueFactor(oldRaw,e.valueType);after=valueFactor(newRaw,e.valueType);}
        if(!(before>0&&after>0)||!Number.isFinite(before)||!Number.isFinite(after))throw new Error('효과 수치 범위를 확인하세요.');
        let ratio=after/before;
        if(e.type===70&&e.valueType!==1){
          const automatic=action.formula==='cube'&&e.targetTable==='DivineBeast'?beastEnhanceShare(snapshot,data,inputs):null;
          const share=field('affectedShare:70','현재 무기 강화 효과 중 적용 곱연산층의 비중 (0~1)',automatic?.value??null,{max:1,...(automatic?{readOnly:true,sourceDetail:automatic.sourceDetail}:{})});
          if(share===null)continue;const layer=ratio;ratio=1+(ratio-1)*share;transitionInputs['affectedShare:70']=share*layer/ratio;
        }
        if(e.type===70&&ratio!==1)changesType70=true;
        // A target's raw enhancement (research, star, beast, quantum) changes
        // its global bonus contribution. Weapon/brick weighted aggregates
        // instead change local targets and must not rewrite global b values.
        if(action.formula!=='innovationTarget'&&action.formula!=='devil'){
          const key=bonusKeys[e.type],current=key?logValue(snapshotDecimal(snapshot.b?.[key])):null;
          if(current!==null&&current!==-Infinity){
            const next=current+Math.log10(ratio),exponent=Math.floor(next/3);
            bonusPatches.push({path:['b',key],value:{c:10**(next-3*exponent),m:exponent}});
            shareField(`currentStat:${e.type}`,storedDecimal(next));
          }else if(e.valueType!==1){
            const inputKey=`currentStat:${e.type}`;
            for(const [id,entered]of Object.entries(inputs)){const old=logValue(entered[inputKey]);if(old!==null&&old!==-Infinity){sharedInputs[id]??={};sharedInputs[id][inputKey]=storedDecimal(old+Math.log10(ratio));}}
          }
        }
        if(target.types.includes(e.type))gainLog10+=(decreases.has(e.type)?-1:1)*Math.log10(ratio);
        if(incomeResources[e.type])incomeMultipliers[incomeResources[e.type]]=(incomeMultipliers[incomeResources[e.type]]??1)*ratio;
        calculated.push({...e,before,after,delta:after-before});
      }
      // Innovation 11016 refers to the sum of all three innovation groups.
      // Another innovation raises that reference too, even when its own
      // objective is damage/gold. Preserve the resulting next research cost.
      if(['innovation','innovationTarget'].includes(action.formula)){
        const referenced=data.actions.find(a=>a.formula==='innovation'&&a.row.ReferType===24);
        const active=referenced?snapshotLevel(snapshot,referenced):null;
        const total=profileUpgradeReference(snapshot,24,data);
        if(referenced&&referenced.row.Id!==r.Id&&active>0&&total!==null){
          const before=Math.max(1,total*referenced.row.ReferMultiplier),after=Math.max(1,(total+1)*referenced.row.ReferMultiplier);
          if(before!==after)for(const type of referenced.row.TypeList){
            const ratio=referenced.row.ValueType===4?before/after:after/before;
            const key=bonusKeys[type],current=key?logValue(snapshotDecimal(snapshot.b?.[key])):null;
            if(current!==null&&current!==-Infinity){const next=current+Math.log10(ratio),exponent=Math.floor(next/3);bonusPatches.push({path:['b',key],value:{c:10**(next-3*exponent),m:exponent}});shareField(`currentStat:${type}`,storedDecimal(next));}
            else for(const [id,entered]of Object.entries(inputs)){const fieldKey=`currentStat:${type}`,old=logValue(entered[fieldKey]);if(old!==null&&old!==-Infinity){sharedInputs[id]??={};sharedInputs[id][fieldKey]=storedDecimal(old+Math.log10(ratio));}}
            if(target.types.includes(type))gainLog10+=(decreases.has(type)?-1:1)*Math.log10(ratio);
            calculated.push({type,before:1,after:ratio,referenceTarget:referenced.row.Id});
          }
        }
      }
      // These dictionaries are current levels, and buying one level raises
      // the reference of every active matching hub, not only the purchased row.
      const changedHubReference={quantum_upgrades:11,hub_levels:12,stellar_enhance_levels:14,hyper_levels:15}[action.group];
      if(changedHubReference){
        const reference=profileHubReference(snapshot,changedHubReference,data);
        if(reference!==null)for(const dependent of data.actions.filter(a=>a.formula==='hub'&&a.row.ReferType===changedHubReference&&a.id!==action.id)){
          const active=snapshotLevel(snapshot,dependent);
          if(!(active>0))continue;
          const e=baseEffects(dependent,data)[0];
          const before=valueFactor(fullGrowthValue(dependent,e,active,{reference}),e.valueType);
          const after=valueFactor(fullGrowthValue(dependent,e,active,{reference:reference+1}),e.valueType);
          const ratio=after/before,key=bonusKeys[e.type];
          const prior=bonusPatches.findLast(p=>p.path[1]===key);
          const current=key?logValue(snapshotDecimal(prior?.value??snapshot.b?.[key])):null;
          if(current!==null&&current!==-Infinity){const next=current+Math.log10(ratio),exponent=Math.floor(next/3);bonusPatches.push({path:['b',key],value:{c:10**(next-3*exponent),m:exponent}});shareField(`currentStat:${e.type}`,storedDecimal(next));}
          else for(const [id,entered]of Object.entries(inputs)){const fieldKey=`currentStat:${e.type}`,old=logValue(sharedInputs[id]?.[fieldKey]??entered[fieldKey]);if(old!==null&&old!==-Infinity){sharedInputs[id]??={};sharedInputs[id][fieldKey]=storedDecimal(old+Math.log10(ratio));}}
          if(target.types.includes(e.type))gainLog10+=(decreases.has(e.type)?-1:1)*Math.log10(ratio);
          if(incomeResources[e.type])incomeMultipliers[incomeResources[e.type]]=(incomeMultipliers[incomeResources[e.type]]??1)*ratio;
          calculated.push({...e,before,after,referenceTarget:dependent.row.Id});
        }
      }
      if(missing.length)throw new Error(`프로필에 없는 값 입력: ${fields.filter(f=>missing.includes(f.key)).map(f=>f.label).join(' · ')}`);
      if(!(gainLog10>0)||!Number.isFinite(gainLog10))throw new Error('현재 목표의 상승 효과가 없습니다.');
      const costs=fullGrowthCost(action,level,{researchMultiplier});
      const patches=[...(action.group&&(!action.currentIsHistorical||snapshotLevel(snapshot,action)===0)?[{path:['g',action.group,String(r.Id),'n'],value:level+1}]:[]),...bonusPatches];
      candidates.push({...base,from:level,to:level+1,gainLog10,costs,effects:calculated,
        scope:target.types.every(t=>production.has(t))?'production':'current',
        transition:{snapshot:patches,inputs:{...sharedInputs,[action.id]:{...sharedInputs[action.id],...transitionInputs}},incomeMultipliers,
          ...(changesType70?{invalidateInputKeys:['affectedShare:70']}:{}),
          ...(context.targetRatios?{localTargetEffects:[...context.targetRatios].filter(([,ratio])=>ratio!==1).map(([id,ratio])=>({type:30,targetIds:[id],localRatio:ratio,totalRatio:context.directRatio}))}:{})},
        note:'원본의 다음 단계 비용·효과를 계산합니다. 조회 시점의 조건과 보충 입력을 기준으로 합니다.'});
    }catch(error){blocked.push({...base,reason:error.message,needs:missing});}
    finally{if(fields.length)inputDefinitions.push({...base,fields});}
  }
  const counts=new Map(data.families.map(f=>[f.id,{contentId:f.id,name:f.name,actionCount:0,ready:0,blocked:0,completed:0}]));
  for(const [key,rows] of [['actionCount',data.actions],['ready',candidates],['blocked',blocked],['completed',completed]])
    for(const row of rows){const count=counts.get(row.contentId);if(count)count[key]++;}
  const familyCoverage=[...counts.values()];
  return {candidates,blocked,completed,inputDefinitions,resources:data.resources,objectives,familyCoverage,
    coverage:`추가 원본 투자 ${data.actions.length}개 · 현재 목표 계산 ${candidates.length}개 · 상태·조건 확인 ${blocked.length}개`};
}
