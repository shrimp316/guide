import { Master } from '../new-world/engine/master.js';
import { BigNumber } from '../new-world/engine/bignum.js';
import { getCardLevelUpCount, getCardLevelUpCost } from '../new-world/engine/expr_y.js';
import { SoulUpgradeCost, SoulEnhanceCost, WeaponEnhanceCost } from '../new-world/engine/expr_x.js';
import { GROWTH_OBJECTIVES } from './objectives.js';
import { logValue } from './engine.js';
import { bigNumberLog10 } from './snapshot-view.js';
import { getArcProductionBonus } from '../new-world/engine/world_arc.js';
import { PROFILE_BONUS_KEYS as bonusKeys, profileBonusDecimal } from './profile-bonuses.js';
import { profileCurrentLevel } from './profile-growth-state.js';

const own = (v, k) => Object.hasOwn(v || {}, k);
const validLevel = n => Number.isSafeInteger(n) && n >= 0;
const decimal = n => n === -Infinity ? '0' : `${Number((10 ** (n - Math.floor(n))).toPrecision(14))}e${Math.floor(n)}`;
const production = {1:'100:0',300:'102:0',320:'105:0',340:'107:0',343:'112:0',345:'120:0',350:'110:0',528:'124:0',530:'125:0',542:'127:0'};
const decreasing = new Set([71,200,201,202,204]);
const masterCache = new WeakMap();
function master(data) { if (!masterCache.has(data)) masterCache.set(data, new Master({sheets:data.sheets})); return masterCache.get(data); }
function profileLevel(snapshot, group, id, key = 'n') {
  return profileCurrentLevel(snapshot,group,id,{key});
}
function snapshotDecimal(value) {
  const log = typeof value === 'object' ? bigNumberLog10(value) : logValue(value);
  return log === null ? null : decimal(log);
}

// All state reads prefer the public profile. Only absent/non-current values
// become input fields. The route engine patches a cloned profile after a buy.
export function buildSupplementaryGrowth(snapshot, data, {objective='power', inputs={}, context='main'} = {}) {
  const m = master(data), s = data.sheets;
  const target = GROWTH_OBJECTIVES.find(x => x.id === objective);
  const types = target?.types || (/^stat:\d+$/.test(objective) ? [Number(objective.slice(5))] : []);
  if (!types.length) throw new Error('비교 목표를 확인하세요.');
  const trackedTypes=new Set([...types,71,201,...Object.keys(production).map(Number),...Object.values(inputs).flatMap(values=>Object.keys(values||{}).filter(key=>/^currentStat:\d+$/.test(key)).map(key=>Number(key.split(':')[1])))]);
  const result = {candidates:[],blocked:[],completed:[],inputDefinitions:[],resources:{...data.resources},objectives:GROWTH_OBJECTIVES};
  const nw = context === 'new-world', dive=context==='dimension-dive';
  const contributionShare=(type,targetIds)=>{
    const key=`contributionWeights:${type}`,raw=inputs.__shared?.[key]??Object.values(inputs).find(v=>own(v,key))?.[key];
    if(typeof raw!=='string')return undefined;
    const rows=raw.split(',').map(pair=>pair.trim().split(':').map(Number));
    if(rows.some(pair=>pair.length!==2||!validLevel(pair[0])||!Number.isFinite(pair[1])||pair[1]<0)||new Set(rows.map(p=>p[0])).size!==rows.length||Math.abs(rows.reduce((sum,p)=>sum+p[1],0)-1)>1e-8)return undefined;
    return rows.reduce((sum,[id,weight])=>sum+(targetIds.includes(id)?weight:0),0);
  };
  function run(action, calculate) {
    if(dive&&action.contentId!=='dimension_tech')return;
    const fields = [], patches = [], updates = {}, sharedUpdates = {}, incomeMultipliers = {},invalidateInputKeys=new Set();
    const values = inputs[action.id] || {};
    const base = {...action, objective, iconStatTypes:[], stateProvenance:[], source:data.source};
    function field(key,label,automatic=null,options={}) {
      const auto = automatic !== undefined && automatic !== null;
      const value = auto ? automatic : options.resolvedValue!==undefined ? options.resolvedValue : options.shared&&own(inputs.__shared,key)?inputs.__shared[key]:own(values,key) ? values[key] : options.sharedValue;
      const source = auto ? '공개통계' : value === undefined || value === '' || value === null ? '미제공' : '사용자입력';
      fields.push({key,label,value:value ?? null,source,type:'number',min:0,...options});
      if (source === '미제공') throw new Error(`${label} 확인 필요`);
      if (options.type === 'boolean') { if (typeof value !== 'boolean') throw new Error(`${label}: 예 또는 아니오로 선택하세요.`); return value; }
      if (options.type === 'text') return String(value);
      const number = Number(value);
      if (!Number.isFinite(number) || number < (options.min ?? 0) || number > (options.max ?? Number.MAX_VALUE) || options.whole && !validLevel(number)) throw new Error(`${label}: 입력 범위를 확인하세요.`);
      base.stateProvenance.push({field:key,value:number,source});
      return number;
    }
    const transitionLevel = (level, group=null, id=null, key='n') => {
      updates.level = level;
      if (group && snapshot.g?.[group]?.[id]) patches.push({path:['g',group,String(id),key],value:level});
    };
    function effect(type,before,after,valueType=3,global=true) {
      if(types.includes(type)&&!base.iconStatTypes.includes(type))base.iconStatTypes.push(type);
      if (!trackedTypes.has(type)) return 0;
      let gain;
      if (valueType === 1) {
        const automatic = profileBonusDecimal(snapshot,type,nw?'new-world':'main');
        const current = field(`currentStat:${type}`,`현재 전체 효과 ${type}`,automatic,{type:'text'});
        const downstream = field(`incrementMultiplier:${type}`,'증가분의 후속 적용 배율',null,{min:Number.MIN_VALUE});
        const currentLog = logValue(current);
        if (currentLog === null || currentLog === -Infinity) throw new Error('현재 전체 효과는 0보다 커야 합니다.');
        const delta = (after-before)*downstream;
        const ratio = delta ? Math.sign(delta)*10**(Math.log10(Math.abs(delta))-currentLog) : 0;
        if (!(ratio > -1) || !Number.isFinite(ratio)) throw new Error('가산 효과 범위를 확인하세요.');
        gain = Math.log1p(ratio)/Math.LN10;
        updates[`currentStat:${type}`] = decimal(currentLog+gain);
      } else {
        const factor = v => valueType===2 ? 1+v/100 : valueType===4 ? 1/v : v;
        const a=factor(before),b=factor(after);
        if (!(a>0 && b>0) || !Number.isFinite(a) || !Number.isFinite(b)) throw new Error('효과 배율 범위를 확인하세요.');
        gain = Math.log(b/a)/Math.LN10;
      }
      if(type===70&&valueType!==1&&gain!==0){
        const share=field('affectedShare:70','현재 무기 강화 효과 중 적용 곱연산층의 비중 (0~1)',null,{min:0,max:1});
        const layer=10**gain,ratio=1+(layer-1)*share;
        updates['affectedShare:70']=share*layer/ratio;
        gain=Math.log10(ratio);
      }
      const statGain=gain;
      if(type===70&&gain!==0)invalidateInputKeys.add('affectedShare:70');
      if(global) {
        const key=bonusKeys[type], current=!nw&&key?bigNumberLog10(snapshot.b?.[key]):null;
        if(current!==null&&current!==-Infinity){const afterLog=current+statGain,exponent=Math.floor(afterLog/3);patches.push({path:['b',key],value:{c:10**(afterLog-3*exponent),m:exponent}});}
        for(const [id,values] of Object.entries(inputs)){
          const inputKey=`currentStat:${type}`,old=logValue(values[inputKey]);
          if(old!==null&&old!==-Infinity)(sharedUpdates[id]||={})[inputKey]=decimal(old+statGain);
        }
      }
      if (production[type]) incomeMultipliers[production[type]]=(incomeMultipliers[production[type]]||1)*10**gain;
      return types.includes(type)?decreasing.has(type)?-gain:gain:0;
    }
    try {
      if (snapshot?.v !== 1) throw new Error('프로필을 먼저 조회하세요.');
      const calculated = calculate({field,effect,patches,updates,sharedUpdates,transitionLevel});
      if (!calculated) return;
      if (calculated.complete) { result.completed.push(base); return; }
      if (!(calculated.gainLog10>0) || !Number.isFinite(calculated.gainLog10)) throw new Error('선택한 목표에 직접 상승 효과가 없습니다.');
      result.candidates.push({...base,...calculated,scope:types.every(t=>production[t])?'production':'current',
        transition:{snapshot:patches,inputs:{...sharedUpdates,[action.id]:{...sharedUpdates[action.id],...updates}},incomeMultipliers,invalidateInputKeys:[...invalidateInputKeys], ...(calculated.transition || {})}});
    } catch (error) { result.blocked.push({...base,reason:error.message,needs:fields.filter(f=>f.source==='미제공').map(f=>f.key)}); }
    finally { if(fields.length)result.inputDefinitions.push({...base,fields}); }
  }
  const cost = (resource,log) => { if (!Number.isFinite(log) && log!==-Infinity) throw new Error('비용 범위를 확인하세요.'); return {resource,amount:decimal(log),amountLog10:log}; };
  const bnCost = (resource,value) => cost(resource,Math.log10(value.m)+3*value.e);
  const levelField = (field,group,id,cap,manual=false) => field('level','현재 강화 단계',manual?null:profileLevel(snapshot,group,id),{whole:true,max:cap});
  const available = (field,automatic=null) => {if(!field('available','현재 게임에서 이 투자를 실행할 수 있나요?',automatic,{type:'boolean'}))throw new Error('현재 해금·진행 조건이 충족되지 않았습니다.');};

  // AddDimensionTechs @3af6a6c: global effects call AddBonus directly;
  // expansion effects are mode 24 only, while acquired milestones apply too.
  // The profile exposes a historical node COUNT, never the active node IDs.
  if(!nw&&data.dimensionTech){
    const tech=data.dimensionTech,nodes=tech.nodes.filter(n=>n.circle>0),byId=new Map(nodes.map(n=>[n.id,n]));
    const pos=new Map(nodes.map(n=>[`${n.x},${n.y}`,n.id]));
    const edges=new Map(nodes.map(n=>[n.id,[['left',-1,0],['right',1,0],['up',0,-1],['down',0,1]].filter(([dir])=>n[dir]).map(([,x,y])=>pos.get(`${n.x+x},${n.y+y}`)).filter(Boolean)]));
    const valid=ids=>{
      if(ids.size>tech.metadata.maxPoints||[...ids].some(id=>!byId.has(id)))return false;
      const active=new Set(),pending=new Set(ids);
      for(let progress=true;progress;){progress=false;for(const id of pending){const n=byId.get(id);if(n.expansion&&active.size<tech.metadata.expansionThreshold)continue;
        if(!(n.circle===1&&n.number%2===1)&&![...active].some(parent=>edges.get(parent).includes(id)))continue;
        active.add(id);pending.delete(id);progress=true;}}
      return pending.size===0;
    };
    result.resources['dimension-tech-point']={name:'미사용 차원 기술 포인트',snapshotKey:null};
    for(const node of nodes)run({id:`supp:tech:${node.id}`,name:`차원 기술 ${node.name}`,family:'차원 기술',contentId:'dimension_tech'},({field,effect,sharedUpdates})=>{
      const raw=field('techNodes','현재 활성 기술 노드 ID (쉼표 구분, 없음은 0)',null,{type:'text',shared:true});
      const ids=raw.trim()==='0'?[]:raw.split(',').map(x=>Number(x.trim())),selected=new Set(ids);
      if(ids.some(id=>!validLevel(id))||selected.size!==ids.length||!valid(selected))throw new Error('현재 기술 배치의 노드 ID·연결·확장 조건을 확인하세요.');
      if(selected.has(node.id))return {complete:true};
      if(selected.size>=tech.metadata.maxPoints)return {complete:true};
      const next=new Set([...selected,node.id]);
      if(!valid(next))throw new Error('이 노드의 선행 연결·24포인트 확장 조건을 충족하지 않습니다.');
      const beforeCount=[...selected].filter(id=>byId.get(id).expansion).length;
      const afterCount=beforeCount+(node.expansion?1:0);
      const effects=[...(!node.expansion||dive?node.effects:[]),...tech.milestones.filter(row=>row.level>beforeCount&&row.level<=afterCount)];
      if(effects.some(e=>e.targetId))throw new Error('대상별 강화 노드는 현재 대상 효과 연결 검증이 필요합니다.');
      let gainLog10=0;
      for(const e of effects){if(!trackedTypes.has(e.typeCode))continue;gainLog10+=effect(e.typeCode,[3,4].includes(e.valueTypeCode)?1:0,e.value,e.valueTypeCode);}
      sharedUpdates.__shared={techNodes:[...next].join(',')};
      return {from:0,to:1,costs:[cost('dimension-tech-point',0)],gainLog10,
        note:dive?'차원 잠항 전용: 확장 노드의 직접 효과와 새 이정표를 적용합니다.':'일반 세계: 기본 노드의 직접 효과와 새 이정표를 적용합니다. 확장 노드의 직접 효과는 잠항 전용입니다.'};
    });
  }

  // Science production uses four distinct currencies, including spendable
  // Power; the native super-exponential price is evaluated in logarithms.
  if (!nw && types.includes(320)) for(const [id,prefix,resource] of [['innovation','','105:0'],['devil','DevilOrder','102:0'],['war','WarAI','101:0'],['cube','GoldenCube','100:0']]) {
    const setting=s.ScienceSetting, key=`PointUpgrade${prefix}`;
    run({id:`supp:science:${id}`,name:`과학 생산 · ${id}`,family:'과학 생산',contentId:'science'},({field,transitionLevel,effect})=>{
      const level=levelField(field,'science_production',id,setting[`${key}LevelMax`]);
      if(level>=setting[`${key}LevelMax`])return {complete:true};
      // Native point-upgrade actions check only cap and funds. A supplied
      // zero-level row with remaining cap needs no extra unlock confirmation.
      if(!level)available(field,profileLevel(snapshot,'science_production',id)===0&&snapshot.g?.science_production?.[id]?.c>0?true:null);
      const log=logValue(String(setting[`${key}Cost`]))+level*Math.log10(setting[`${key}CostUp`])*(prefix?setting[`${key}CostUpPow`]**level:1);
      transitionLevel(level+1,'science_production',id);
      return {from:level,to:level+1,costs:[cost(resource,log)],gainLog10:effect(320,1,setting[key]),note:'원본 과학 생산 강화식. 서로 다른 네 가지 투자 재화를 각각 반영합니다.'};
    });
  }
  if (!nw && types.includes(530)) for(const [id,prefix,resource] of [['quantum','','125:0'],['science','Science','105:0']]) {
    const setting=s.NexusSetting,key=`PointUpgrade${prefix}`;
    run({id:`supp:quantum:${id}`,name:`양자 생산 · ${id}`,family:'양자 생산',contentId:'quantum'},({field,transitionLevel,effect})=>{
      const level=levelField(field,'quantum_production',id,setting[`${key}LevelMax`]);
      if(level>=setting[`${key}LevelMax`])return {complete:true};
      if(!level)available(field,profileLevel(snapshot,'quantum_production',id)===0&&snapshot.g?.quantum_production?.[id]?.c>0?true:null);
      transitionLevel(level+1,'quantum_production',id);
      return {from:level,to:level+1,costs:[cost(resource,logValue(String(setting[`${key}Cost`]))+level*Math.log10(setting[`${key}CostUp`]))],gainLog10:effect(530,1,setting[key])};
    });
  }

  if(!nw && types.includes(343)) run({id:'supp:tachyon',name:'타키온 생산 강화',family:'타키온',contentId:'tachyon'},({field,effect,transitionLevel,patches})=>{
    const setting=s.TachyonSetting,caps=setting.UpgradeLevel,maximum=caps.reduce((a,b)=>a+b,0);
    const portions=caps.map((cap,i)=>profileLevel(snapshot,'tachyon_production',i+1));
    const automatic=portions.every((n,i)=>n!==null&&n<=caps[i])?portions.reduce((a,b)=>a+b,0):null;
    const level=field('level','현재 타키온 생산 총 강화 단계',automatic,{whole:true,max:maximum});
    if(level===maximum)return {complete:true};
    let index=0,local=level;
    while(local>=caps[index])local-=caps[index++];
    const raw=l=>{let sum=0;for(let i=0;i<caps.length;i++){const count=Math.min(caps[i],l);sum+=count*setting.UpgradeValue[i];l-=count;}return sum;};
    transitionLevel(level+1);
    let rest=level+1;
    for(let i=0;i<caps.length;i++){const count=Math.min(rest,caps[i]);rest-=count;patches.push({path:['g','tachyon_production',String(i+1)],value:{n:count,c:caps[i]}});}
    return {from:level,to:level+1,costs:[cost('14:0',Math.log10(setting.UpgradeCost[index]+local*setting.UpgradeCostUp[index]))],gainLog10:effect(343,raw(level),raw(level+1),2),note:'원본 단계 구간별 룬 비용과 누적 생산 보너스. 프로필의 네 구간을 하나의 진행 단계로 합칩니다.'};
  });

  // Card copies are a resource, distinct from the public level. Card-specific
  // remaining copies and their acquisition rate are never inferred from n.
  for(const row of s.Card) {
    if (nw ? row.Mode!==10 : row.Mode===10) continue;
    const cardTypes=nw&&row.NewWorldTypeList.length?row.NewWorldTypeList:row.TypeList;
    if(!cardTypes.some(t=>types.includes(t)))continue;
    const group=row.Grade===7?'mythic_levels':'card_levels';
    // UltimateCardLevel is the last defined COST row, not a level cap.
    const cap=row.IsUltimate?2147483646:Math.max(...s.CardLevel.map(x=>x.Level));
    const id=`supp:card:${row.Id}`;
    const copies=`card:${row.Id}`;result.resources[copies]={name:`${row.label} ${row.Grade===7?'전용 주형':'여분 카드'}`,snapshotKey:null};
    run({id,name:`${row.label} · 카드 강화`,family:nw?'신세계 카드':'카드',contentId:nw?'new_world_cards':'cards'},({field,transitionLevel,effect})=>{
      const level=levelField(field,group,row.Id,cap,nw);
      if(level===cap)return {complete:true};
      // CardData.IsHave @3c43d7c is Level > 0; a cap-only profile row is
      // unowned. LevelUpCard @3b9e7b8 cannot strengthen that card yet.
      if(!level)available(field,!nw&&profileLevel(snapshot,group,row.Id)===0?false:null);
      const cube=s.GoldenCube.find(x=>x.Id===row.Id);
      const vt=nw&&row.NewWorldTypeList.length?row.NewWorldValueType:row.ValueType;
      // An existing card's multiplicative/divisive effect has the same target
      // correction on both sides of the ratio. No current correction is needed.
      const multiplier=level>0&&[3,4].includes(vt)?1:field('targetMultiplier','이 카드에 적용되는 황금 큐브·세계석 전체 강화 배율',!nw&&!cube?1:null,{min:Number.MIN_VALUE});
      let gainLog10=0;
      for(let i=0;i<cardTypes.length;i++) {
        if(!trackedTypes.has(cardTypes[i]))continue;
        const before=level?m.getValue(row,i,level,nw?10:1)*multiplier:(vt===3||vt===4?1:0);
        const after=m.getValue(row,i,level+1,nw?10:1)*multiplier;
        gainLog10+=effect(cardTypes[i],before,after,vt);
      }
      const costs=[];
      if(row.Grade===7) {
        // C.TryGetMysticCardCost @4135288 uses CardLevel[min(level+1,max)].
        // UpMysticCard @3b9f18c consumes this card's Count (molds), token,
        // and user prism cards. A generic CardMold balance is not sufficient.
        const quote=m.tryGet('CardLevel',Math.min(level+1,cap));
        for(const [resource,n] of [[copies,quote.MysticMold],['116:0',quote.MysticToken],['25:0',quote.MysticPrismCard]]) {
          if(!validLevel(n))throw new Error('신화 카드 원본 비용이 불완전합니다.');
          if(n)costs.push(cost(resource,Math.log10(n)));
        }
      } else {
        const count=getCardLevelUpCount(m,nw?10:1,!!row.IsUltimate,row.Grade,level);
        const extra=getCardLevelUpCost(m,nw?10:1,!!row.IsUltimate,row.Grade,level);
        if(count<1||extra<0)throw new Error('카드 등급별 비용표를 확인하세요.');
        costs.push(cost(copies,Math.log10(count)));
        if(extra)costs.push(cost(nw?'132:0':'103:0',Math.log10(extra)));
        if(row.Grade===90){const prism=m.tryGet('CardLevel',Math.min(level+1,cap)).PrismCardGolden;if(prism)costs.push(cost('25:0',Math.log10(prism)));}
      }
      transitionLevel(level+1,nw?null:group,row.Id);
      return {from:level,to:level+1,costs,gainLog10,note:'현재 카드 단계는 프로필 우선. 여분 카드·마법서(신세계는 세계 수정)를 각각 소모합니다.'};
    });
  }

  if(!nw) for(const row of s.Weapon.filter(x=>!x.IsDefault)) for(const kind of ['upgrade','enhance']) for(const axis of ['damage','cost']) {
    const type=axis==='damage'?30:71;if(!types.includes(type))continue;
    const group=kind==='upgrade'?'soul_upgrade_levels':'soul_enhance_levels',fieldKey=axis==='damage'?'n':'a';
    const otherGroup=kind==='upgrade'?'soul_enhance_levels':'soul_upgrade_levels';
    const targetIds=s.Weapon.filter(w=>!w.IsDefault&&(w.Id===row.Id||row.IsLastSoulUpgrade&&w.UnlockIndex>row.UnlockIndex)).map(w=>w.Id);
    run({id:`supp:soul:${row.Id}:${kind}:${axis}`,name:`${row.label} · 영혼 ${kind==='upgrade'?'업그레이드':'강화'} ${axis==='damage'?'대미지':'비용 감소'}`,family:'무기 영혼',contentId:'soul_weapon',targetBinding:{type,targetIds,key:'affectedShare'}},({field,transitionLevel,effect,updates,sharedUpdates})=>{
      const item=snapshot.g?.[group]?.[row.Id];
      const cap=field('cap','현재 영혼 강화 상한',kind==='upgrade'?s.SoulMenuSetting.MaxLevel:(validLevel(item?.c)?item.c:null),{whole:true});
      const level=field('level','현재 단계',profileLevel(snapshot,group,row.Id,fieldKey),{whole:true,max:cap});
      if(level===cap)return {complete:true};
      const other=field('otherLevel',kind==='upgrade'?'대응 영혼 강화 단계':'대응 영혼 업그레이드 단계',profileLevel(snapshot,otherGroup,row.Id,fieldKey),{whole:true});
      const share=field('affectedShare',row.IsLastSoulUpgrade?'이 무기와 후속 적용 무기가 전체 목표에서 차지하는 비중':'이 무기가 전체 목표에서 차지하는 비중',null,{min:0,max:1,resolvedValue:contributionShare(type,targetIds)});
      const levelEffect=(u,e)=>axis==='damage'?1+u*s.SoulMenuSetting.DmgBonus*s.SoulMenuSetting.DmgBonusMultiplier**e/100:u>0?1/((u+1)*s.SoulMenuSetting.EnhanceCostDown*s.SoulMenuSetting.EnhanceCostDownMultiplier**e):1;
      const before=kind==='upgrade'?levelEffect(level,other):levelEffect(other,level),after=kind==='upgrade'?levelEffect(level+1,other):levelEffect(other,level+1);
      const factor=1+(after/before-1)*share;
      const newShare=share*(after/before)/factor;
      updates.affectedShare=newShare;
      const sibling=`supp:soul:${row.Id}:${kind==='upgrade'?'enhance':'upgrade'}:${axis}`;
      sharedUpdates[sibling]={...sharedUpdates[sibling],otherLevel:level+1,affectedShare:newShare};
      const quote=kind==='upgrade'?SoulUpgradeCost(m,axis==='damage'?1:2,row.Id,level,null,BigNumber.ZERO,1):SoulEnhanceCost(m,axis==='damage'?1:2,row.Id,level,{getInt:()=>cap},BigNumber.ZERO,1);
      if(quote.code||quote.count!==1)throw new Error('영혼 강화 견적을 확인하세요.');
      transitionLevel(level+1,group,row.Id,fieldKey);
      return {from:level,to:level+1,costs:[bnCost('102:0',quote.value)],gainLog10:effect(type,1,factor,3,false),
        transition:{localTargetEffects:[{type,targetIds,localRatio:after/before,totalRatio:factor}]},
        note:'대상 무기의 전체 기여 비중을 적용합니다. 강화 이후 대상별 기여 비중을 갱신하며, 확인되지 않은 부분 교집합은 다시 확인합니다.'};
    });
  }

  if(!nw && types.includes(30)) for(const row of s.Weapon.filter(x=>!x.IsDefault)) {
    run({id:`supp:weapon:${row.Id}`,name:`${row.label} · 일반 무기 강화`,family:'일반 무기',contentId:'weapons',targetBinding:{type:30,targetIds:[row.Id],key:'affectedShare'}},({field,transitionLevel,effect,updates})=>{
      // Profile weapon_levels.n includes the best record and is not the
      // current post-prestige level. The input excludes the purchase itself.
      const cap=field('cap','현재 강화 상한',snapshot.g?.weapon_levels?.[row.Id]?.c??null,{whole:true});
      const enhanced=field('level','현재 강화 횟수 (최고 기록 아님, 구매 제외)',null,{whole:true,max:cap});
      if(enhanced===cap)return {complete:true};
      available(field);
      const share=field('affectedShare','현재 전체 무기 파워 중 이 무기의 비중',null,{min:0,max:1,resolvedValue:contributionShare(30,[row.Id])});
      const overallCost=field('overallCostMultiplier','전체 무기 비용 배율',snapshotDecimal(snapshot.b?.WeaponEnhanceCostDown),{type:'text'});
      const targetCost=field('targetCostMultiplier','이 무기에만 적용되는 비용 배율',null,{min:Number.MIN_VALUE});
      const enhancement=field('enhancementBonus','현재 전체 무기 강화 효과',snapshotDecimal(snapshot.b?.WeaponEnhanceBonus),{type:'text'});
      const enhancementBN=BigNumber.parse(enhancement),overallBN=BigNumber.parse(overallCost);
      if(!enhancementBN.gt(BigNumber.ZERO)||!overallBN.gt(BigNumber.ZERO))throw new Error('강화 효과·비용 배율은 양수여야 합니다.');
      const ws=s.WeaponSetting;
      const grade=q=>ws.SpecialGradeEnhances.filter(n=>n<q+1).length;
      const fromGrade=grade(enhanced),toGrade=grade(enhanced+1);
      let local=BigNumber.ONE.add(enhancementBN.mul((enhanced+1)/100)).div(BigNumber.ONE.add(enhancementBN.mul(enhanced/100))).toDouble();
      if(fromGrade<1&&toGrade>=1)local*=ws.SpecialGrade1Power;
      if(fromGrade<2&&toGrade>=2)local*=ws.SpecialGrade2Dmg;
      if(fromGrade!==toGrade){
        const changed=(row.NoSpeed[fromGrade]??false)!==(row.NoSpeed[toGrade]??false)||(row.NoDuration[fromGrade]??false)!==(row.NoDuration[toGrade]??false);
        if(changed)local*=field('patternMultiplier','특수 단계에서 달라지는 속도·지속 효과 배율',null,{min:Number.MIN_VALUE});
      }
      const global=fromGrade<3&&toGrade>=3?ws.SpecialGrade3Dmg:1;
      const gain=global*(1+share*(local-1));
      updates.affectedShare=share*local/(1+share*(local-1));
      const status={get:()=>overallBN,getInt:()=>cap+1,getWeaponEnhanceCostDown:()=>new BigNumber(targetCost)};
      const quote=WeaponEnhanceCost(m,row.Id,enhanced+1,status,BigNumber.ZERO,1);
      if(quote.code||quote.count!==1)throw new Error('무기 강화 견적을 확인하세요.');
      transitionLevel(enhanced+1);
      return {from:enhanced,to:enhanced+1,costs:[bnCost('100:0',quote.value)],gainLog10:effect(30,1,gain,3,false),
        transition:{localTargetEffects:[{type:30,targetIds:[row.Id],localRatio:local,totalRatio:1+share*(local-1)}]},
        note:'현재 강화 횟수와 무기 기여 비중을 적용한 파워 비교입니다. 최고 기록을 현재 레벨로 사용하지 않습니다.'};
    });
  }

  if(!nw) {
    run({id:'supp:soul-altar',name:'영혼 제단 · 다음 제단',family:'영혼 제단',contentId:'soul_altar'},({field,transitionLevel,effect,patches})=>{
      // soul_altar_level is a progress record; current state must be confirmed
      // when the game mode can reset it, rather than treating a high-water mark
      // as a purchaseable current altar.
      const level=field('level','현재 영혼 제단 단계',null,{whole:true,max:s.SoulAltar.length});
      const row=m.tryGet('SoulAltar',level+1);if(!row)return {complete:true};
      const war=s.WarAI.find(r=>r.Id===1000+row.Level);
      const warLevel=war?field('warLevel','다음 제단에 적용 중인 전쟁 AI 단계',profileLevel(snapshot,'war_altar_levels',1000+row.Level),{whole:true}):0;
      // AddSoulAltars @3b02038 multiplies both WarAI and targets[6]. The
      // public WarAI level alone cannot establish that other enhancement is 1.
      const enhancement=field('altarEnhancement','다음 제단의 추가 강화 배율 (전쟁 AI 제외)',null,{min:Number.MIN_VALUE});
      const multiplier=(1+(war?.Bonus??0)*warLevel/100)*enhancement;
      let gainLog10=0;
      row.TypeList.forEach((type,i)=>gainLog10+=effect(type,[3,4].includes(row.ValueType)?1:0,row.ValueList[i]*multiplier,row.ValueType));
      transitionLevel(level+1);
      return {from:level,to:level+1,costs:[cost('102:0',logValue(row.Cost))],gainLog10,note:'다음 제단 한 단계의 영혼 비용과 효과를 계산합니다.'};
    });
  }

  // Equipping an owned item, optionally after opening a slot. The original
  // item leaves the unequipped inventory; no new copies are silently created.
  if(!nw) for(const [table,group,setting,resource,prefix,contentId] of [
    ['Artifact','mystic_items','MysticCubeSetting','109:0','artifact','mystic_cube'],
    ['DimensionalGear','system_items','DimensionalSystemSetting','109:0','gear','dimensional_gear']]) for(const row of s[table]) {
    const rowTypes=[...(Array.isArray(row.Type)?row.Type:[row.Type]),row.LegendType,row.MysticType];
    if(!rowTypes.some(t=>types.includes(t)))continue;
    run({id:`supp:equip:${row.Id}`,name:`${row.label} · 슬롯 장착·교체`,family:table==='Artifact'?'신비의 함':'차원 시스템',contentId},({field,effect,patches})=>{
      const original=snapshot.g?.[group]?.[row.Id]?.g;
      const slotsText=field('slots','현재 9개 슬롯 등급 (-1 잠김, 0 빈 슬롯)',Array.isArray(original)&&original.length===9?original.join(','):null,{type:'text'});
      const slots=slotsText.split(',').map(x=>Number(x.trim()));
      if(slots.length!==9||slots.some(x=>!Number.isInteger(x)||x< -1||x>13))throw new Error('9개 슬롯의 등급을 확인하세요.');
      const index=field('slot','장착·교체할 슬롯 번호 (1~9)',null,{min:1,max:9,whole:true})-1;
      const grade=field('grade','장착할 미장착 장비 등급',null,{min:table==='Artifact'?1:3,max:13,whole:true});
      const multiplier=field('targetMultiplier','이 장비에 적용되는 전체 강화 배율',null,{min:Number.MIN_VALUE});
      const gradeField=g=>`Value${String(data.gradeNames[g]).replace(/^Legendary/,'Legend')}`;
      if(!own(row,gradeField(grade)))throw new Error('이 장비의 해당 등급 효과를 확인하세요.');
      const after=[...slots];after[index]=grade;
      const at=(value,i)=>Array.isArray(value)?value[i]:value;
      function rawEffects(config){
        const effects=(Array.isArray(row.Type)?row.Type:[row.Type]).map((type,i)=>({type,vt:at(row.ValueType,i),raw:config.filter(g=>g>0).reduce((sum,g)=>sum+at(row[gradeField(g)],i),0)}));
        effects.push({type:row.LegendType,vt:row.LegendValueType,raw:config.filter(g=>g>=8).length*row.LegendValue});
        effects.push({type:row.MysticType,vt:row.MysticValueType,raw:config.filter(g=>g>=11).length*row.MysticValue});
        return effects;
      }
      const beforeEffects=rawEffects(slots),afterEffects=rawEffects(after);let gainLog10=0;
      beforeEffects.forEach((old,i)=>{const next=afterEffects[i];if(!trackedTypes.has(old.type)||(!old.raw&&!next.raw))return;
        const identity=[3,4].includes(old.vt)?1:0;
        gainLog10+=effect(old.type,old.raw?old.raw*multiplier:identity,next.raw?next.raw*multiplier:identity,old.vt);
      });
      const inventory=`${prefix}:${row.Id}:${grade}`;
      result.resources[inventory]={name:`미장착 ${row.label} · 등급 ${grade}`,snapshotKey:null};
      const costs=[cost(inventory,0)];
      if(slots[index]<0){const price=s[setting].UnlockCost[slots.filter(g=>g>=0).length];if(!validLevel(price))throw new Error('슬롯 해금 비용을 확인하세요.');if(price)costs.push(cost(resource,Math.log10(price)));}
      patches.push({path:['g',group,String(row.Id),'g'],value:after});
      const resourceCredits=slots[index]>0?{[`${prefix}:${row.Id}:${slots[index]}`]:'1'}:{};
      return {from:slots[index],to:grade,costs,gainLog10,transition:{completed:[`supp:equip:${row.Id}`],resourceCredits},note:'선택한 슬롯 해금 비용과 미장착 장비 1개를 반영합니다. 교체한 장비는 미장착 재고로 돌려줍니다.'};
    });
  }

  if(nw) for(const row of s.WorldStoneUpgrade) {
    if(!row.TypeList.some(t=>types.includes(t)))continue;
    run({id:`supp:world-stone:${row.Id}`,name:`${row.label} · 세계석 강화`,family:'세계석',contentId:'world_stone'},({field,transitionLevel,effect})=>{
      const level=levelField(field,null,row.Id,s.WorldStoneSetting.UpgradeMaxLevel,true);
      if(level===s.WorldStoneSetting.UpgradeMaxLevel)return {complete:true};
      available(field);
      let gainLog10=0;
      row.TypeList.forEach((t,i)=>{const identity=[3,4].includes(row.ValueType)?1:0;gainLog10+=effect(t,identity+row.ValueUpList[i]*level,identity+row.ValueUpList[i]*(level+1),row.ValueType);});
      transitionLevel(level+1);
      const amount=Number(row.Cost)+Number(row.CostUp)*Math.floor(level/s.WorldStoneSetting.SpecializationPointInterval);
      return {from:level,to:level+1,costs:[cost('132:0',Math.log10(amount))],gainLog10,note:'세계석 메뉴의 단계 구간별 선형 비용. 일반 세계 효과와 섞지 않습니다.'};
    });
  }

  if(nw) for(const row of s.Ark) run({id:`supp:ark:${row.Id}`,name:`방주 노드 ${row.Id}`,family:'방주',contentId:'ark'},({field,effect,updates,sharedUpdates})=>{
    const shared=(key)=>Object.entries(inputs).find(([id,value])=>id.startsWith('supp:ark:')&&value[key]!==undefined)?.[1][key];
    const read=(key,label,options={})=>field(key,label,null,{...options,sharedValue:shared(key)});
    const nodesText=read('arkNodes','전체 노드 현재 단계 (97001:단계,...,97012:단계; 미해금은 0)',{type:'text'});
    const levels=new Map(nodesText.split(',').map(pair=>pair.trim().split(':').map(Number)));
    if(levels.size!==s.Ark.length||s.Ark.some(r=>!validLevel(levels.get(r.Id))))throw new Error('12개 방주 노드의 현재 단계를 모두 입력하세요.');
    const links=read('arkLinks','현재 연결한 링크 비트마스크 (연결 없음은 0)',{whole:true,max:131071});
    const cap=field('cap','이 노드의 현재 상한',null,{whole:true});
    const level=levels.get(row.Id);if(level>=cap)return {complete:true};
    const linkMultiplier=read('arkLinkMultiplier','현재 링크 효과 배율',{min:1});
    const device=read('arkDeviceMultiplier','현재 방주 장치 효과 배율',{min:Number.MIN_VALUE});
    const gd={m,arc:{nodes:new Map([...levels].filter(([,l])=>l>0).map(([id,l])=>[id,{level:l}])),links,deviceBonus:new BigNumber(device),linkUpgrades:new Map()}};
    // getArcProductionBonus uses value(902) from ArkLinkUpgrade. Supply the
    // verified current link multiplier through a local synthetic setting.
    const localMaster=new Master({sheets:{...s,ArkLinkUpgrade:[{Id:982,UpgradeType:902,Value:linkMultiplier,ValueUp:1}]}});
    gd.m=localMaster;
    const effectTypes=[...trackedTypes],old=effectTypes.map(type=>getArcProductionBonus(gd,null,type));
    let executionHours='0',costs=[],to;
    if(level===0){available(field);costs=[cost('153:0',logValue(row.UnlockCost))];to=s.ArkSetting.UnlockLevel;}
    else {
      const p=field('investedMana','현재 이 노드에 누적 투자한 마나',null,{type:'text'});
      const q=field('progress','현재 다음 단계 누적 진행량',null,{type:'text'});
      const extra=field('extraMana','이번에 추가 투자할 마나 (대기만 하면 0)',null,{type:'text'});
      const rate=BigNumber.parse(p).add(BigNumber.parse(extra));
      if(!rate.gt(BigNumber.ZERO)||logValue(q)===null||logValue(extra)===null)throw new Error('진행량과 양수인 누적 투자 속도를 확인하세요.');
      const target=m.bn(row,'Cost').mul(new BigNumber(row.CostUp).pow(Math.max(0,level-s.ArkSetting.UnlockLevel)));
      const remaining=target.sub(BigNumber.parse(q));
      if(remaining.lt(BigNumber.ZERO))throw new Error('진행량이 다음 단계 요구량을 넘었습니다. 현재 단계를 갱신하세요.');
      executionHours=remaining.div(rate).div(3600).toString();
      costs=[cost('153:0',logValue(extra))];to=level+1;updates.investedMana=rate.toString();updates.progress='0';updates.extraMana='0';
    }
    gd.arc.nodes.set(row.Id,{level:to});gd.arc._pc=null;
    let gainLog10=0;
    effectTypes.forEach((type,i)=>gainLog10+=effect(type,1,getArcProductionBonus(gd,null,type).div(old[i]).toDouble()));
    levels.set(row.Id,to);const next=[...levels].map(([id,l])=>`${id}:${l}`).join(',');updates.arkNodes=next;
    for(const id of Object.keys(inputs).filter(id=>id.startsWith('supp:ark:')))sharedUpdates[id]={...sharedUpdates[id],arkNodes:next};
    return {from:level,to,costs,executionHours,gainLog10,note:'현재 연결·회로와 선택한 노드의 마나 투자·진행량으로 다음 단계까지 계산합니다. 다른 노드의 동시 진행은 이 견적에 합산하지 않습니다.'};
  });
  result.coverage=`추가 원본 어댑터: 계산 ${result.candidates.length} · 상태 확인 ${result.blocked.length} · 완료 ${result.completed.length}`;
  return result;
}
