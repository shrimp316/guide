// The unified calculator owns all inputs and computations. Other views only
// subscribe to its accepted response; a new request immediately clears it.
export function createGrowthViewStore() {
  let token=0,state=Object.freeze({status:'empty',token}),listeners=new Set();
  const publish=next=>{state=Object.freeze(next);for(const listener of listeners)listener(state);return state;};
  return {
    get:()=>state,
    subscribe(listener){listeners.add(listener);listener(state);return()=>listeners.delete(listener);},
    begin(metadata={}){const next=++token;publish({...metadata,status:'loading',token:next});return next;},
    complete(id,response){if(id!==token)return false;publish({...state,...response,status:'ready',token:id});return true;},
    fail(id,error){if(id!==token)return false;publish({...state,status:'error',error:error.message||String(error),initial:null,result:null});return true;},
    clear(){publish({status:'empty',token:++token});},
  };
}
export const growthViewStore=createGrowthViewStore();
export const editableGrowthField=field=>field.readOnly!==true&&field.source!=='공개통계';

export function candidateInputDefinitions(row,initial) {
  const ids=new Set([row.id,...(row.actions||[]).map(action=>action.id)]);
  let beastInvestment=false;
  for(const id of [...ids]){
    const beast=/^(?:existing:)?beast:(\d+):/.exec(id||'');
    if(beast){beastInvestment=true;ids.add(`legacy:beast:${beast[1]}`);ids.add(`legacy-state:beast:${beast[1]}`);}
  }
  if(beastInvestment&&row.bonusEffects?.some(effect=>effect.type===70)||/무기 강화 효과.*비중/.test(row.reason||''))ids.add('legacy:bonus:70');
  return (initial?.inputDefinitions||[]).filter(definition=>ids.has(definition.id)&&definition.fields?.some(editableGrowthField));
}

export function candidateInRoute(candidate,route=[]) {
  if(route.some(step=>step.id===candidate.id&&step.from===candidate.from&&step.to===candidate.to))return true;
  const purchases=route.flatMap(step=>step.actions?.length?step.actions:[step]);
  const actions=candidate.actions?.length?candidate.actions:[candidate];
  return actions.every(action=>{
    const matches=purchases.filter(step=>step.id===action.id);
    if(!Number.isFinite(action.from)||!Number.isFinite(action.to))return matches.some(step=>step.from===action.from&&step.to===action.to);
    let reached=action.from;
    for(const step of matches.filter(step=>Number.isFinite(step.from)&&Number.isFinite(step.to)).sort((a,b)=>a.from-b.from)){
      if(step.from>reached)break;
      if(step.to>reached)reached=step.to;
      if(reached>=action.to)return true;
    }
    return false;
  });
}

export function sharedComparisonRows(view) {
  if(view.status!=='ready')return {ranked:[],blocked:[]};
  const ranked=view.result.initialRanking||[];
  // Never combine future-state blocked entries with the initial comparison.
  const blocked=view.result.initialBlocked||view.initial.blocked||[];
  return {ranked,blocked};
}
