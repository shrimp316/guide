import { searchLabels } from './search-labels.js';
import { formatLog, logValue } from './engine.js';
import { growthViewStore, sharedComparisonRows, candidateInputDefinitions, candidateInRoute } from './shared-growth-view.js';
import { focusUnifiedInput, focusUnifiedResources } from './unified-growth-ui.js';
import { candidatePresentation } from './candidate-presentation.js';

const $=id=>document.getElementById(id);
const node=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
let view=growthViewStore.get();
const matches=row=>(!$('spec-family').value||row.family===$('spec-family').value)
  && searchLabels(row.name, row.family).includes($('spec-search').value.trim().toLocaleLowerCase('ko-KR'));

function supplementButtons(card,row){
  const definitions=candidateInputDefinitions(row,view.initial);
  for(const definition of definitions){
    const edit=node('button',definitions.length>1?`상태 보충 · ${definition.name}`:'현재 상태 확인·보충','secondary');
    edit.type='button';edit.dataset.inputId=definition.id;
    edit.addEventListener('click',()=>focusUnifiedInput(definition.id));card.append(edit);
  }
  if(row.missingResources?.length){
    const edit=node('button','필요한 재화 수급량 보충','secondary');edit.type='button';
    edit.addEventListener('click',()=>focusUnifiedResources(row.missingResources[0]));card.append(edit);
  }
}
function candidateCard(row,{rank=null,blocked=false}={}){
  const definitions=candidateInputDefinitions(row,view.initial);
  const status=blocked?(definitions.length||row.missingResources?.length?'needs-input':'blocked'):candidateInRoute(row,view.result.route)?'recommended':'waiting';
  const shown=candidatePresentation(row,{...view,resources:view.initial.resources,status});
  const card=node('article','','spec-result');card.dataset.candidateId=row.id;card.dataset.status=status;card.dataset.viewToken=String(view.token);
  card.dataset.gainLog10=blocked?'':String(row.gainLog10??'');card.dataset.costLog=String(row.costLog??'');
  const head=node('div','','section-head');head.append(node('h4',`${rank===null?'':`${rank}. `}${row.name||row.id}`),node('span',shown.statusLabel,`candidate-status ${status}`));
  const metrics=node('div','','candidate-metrics');metrics.append(node('p',shown.effectText,'route-gain'),node('p',shown.costText,'candidate-cost'));
  if(shown.efficiencyText)metrics.append(node('p',shown.efficiencyText,'power-per-gem'));
  card.append(head,node('p',`${row.family||''} · ${row.from??'현재'} → ${row.to??'다음'}`,'fine'),metrics);
  if(blocked)card.append(node('p',row.reason||'현재 비교 기준에 필요한 조건을 확인하세요.','fine'));
  const details=node('details','','candidate-details');details.append(node('summary','계산 근거와 선행 투자'));
  if(shown.totalEffectText)details.append(node('p',shown.totalEffectText,'fine'));
  if(shown.efficiencyDetailText)details.append(node('p',shown.efficiencyDetailText,'fine'));
  if(!blocked&&row.scoreLog!==null&&row.scoreLog!==undefined)details.append(node('p',`현재 상태의 효율 점수: ${formatLog(row.scoreLog)}`,'fine'));
  if(row.gemMaterials?.length)details.append(node('p',`구매·제작 재료: ${row.gemMaterials.map(cost=>`${view.initial.resources?.[cost.resource]?.name||cost.resource} ${formatLog(cost.amountLog10??cost.amountLog??logValue(cost.amount))}`).join(' · ')}`,'fine'));
  if(row.actions?.length)details.append(node('p',`선행 순서: ${row.actions.map(action=>`${action.name||action.id} ${action.from}→${action.to}`).join(' → ')}`,'fine'));
  if(row.note)details.append(node('p',row.note,'fine'));
  details.append(node('p','추천과 동일한 현재 상태의 후보입니다. 추천 경로에서는 앞선 투자 후 비용·효과를 다시 계산하므로 이후 구간의 값은 달라질 수 있습니다.','fine'));
  card.append(details);supplementButtons(card,row);return card;
}
function drawResults(){
  $('spec-results').replaceChildren();$('spec-blocked').replaceChildren();
  $('spec-export').disabled=view.status!=='ready';
  if(view.status!=='ready'){
    $('spec-count').textContent='';$('spec-blocked-count').textContent='0';$('spec-coverage').textContent='';
    $('spec-shared-context').textContent='통합 추천의 목표·세계·비교 기준과 입력 상태를 함께 사용합니다.';
    $('spec-status').className=view.status==='error'?'fine error':'fine';
    $('spec-status').textContent=view.status==='loading'?'통합 추천과 같은 후보를 계산하고 있습니다…':view.status==='error'?`계산을 완료하지 못했습니다: ${view.error}`:'';
    return;
  }
  const {ranked,blocked}=sharedComparisonRows(view),rows=ranked.filter(matches),pending=blocked.filter(matches);
  const limit=$('spec-limit').value==='all'?rows.length:Number($('spec-limit').value);
  rows.slice(0,limit).forEach(row=>$('spec-results').append(candidateCard(row,{rank:ranked.indexOf(row)+1})));
  if(!rows.length)$('spec-results').append(node('p','현재 조건에 맞는 계산 완료 후보가 없습니다. 아래의 보류 사유를 확인하세요.','empty'));
  const blockedLimit=$('spec-limit').value==='all'?pending.length:limit;
  pending.slice(0,blockedLimit).forEach(row=>$('spec-blocked').append(candidateCard(row,{blocked:true})));
  const objective=view.initial.objectives?.find(row=>row.id===view.objective)?.label||view.objective;
  const currency=view.initial.resources?.[view.currency]?.name||view.currency;
  $('spec-shared-context').textContent=`${view.context==='new-world'?'신세계':'일반 세계'} · ${objective} · ${view.comparisonMode==='time'?'수급 시간':`${currency} 비용`} 기준 · 통합 추천과 같은 계산 결과`;
  $('spec-count').textContent=`후보 ${rows.length}개 · 표시 ${Math.min(rows.length,limit)}개 · 보류 ${pending.length}개`;
  $('spec-blocked-count').textContent=`${pending.length}개 · 표시 ${Math.min(pending.length,blockedLimit)}개`;$('spec-coverage').textContent=view.initial.coverage||'';
  $('spec-status').className='fine';$('spec-status').textContent='현재 상태에서의 후보 순위입니다. 순서 대기는 표시된 추천 경로에 포함되지 않은 후보이며, 이후 추천을 보장하지 않습니다.';
}
function accept(next){
  view=next;$('spec-panel').hidden=next.status==='empty';
  if(next.status==='loading')$('spec-panel').setAttribute('aria-busy','true');else $('spec-panel').removeAttribute('aria-busy');
  if(next.status==='ready'){
    const selected=$('spec-family').value,{ranked,blocked}=sharedComparisonRows(next);
    const families=[...new Set([...ranked,...blocked].map(row=>row.family).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko-KR'));
    $('spec-family').replaceChildren(new Option('전체 콘텐츠',''),...families.map(family=>new Option(family,family)));
    if(families.includes(selected))$('spec-family').value=selected;
  }
  drawResults();
}
export function initSpecEfficiency(){
  growthViewStore.subscribe(accept);
  for(const id of ['spec-family','spec-search','spec-limit'])$(id).addEventListener(id==='spec-search'?'input':'change',drawResults);
  $('spec-export').addEventListener('click',()=>{
    if(view.status!=='ready')return;
    const {token,status,...shared}=view;
    const exported={communityId:view.account.communityId,snapshotAt:view.account.snapshotAt,...shared};
    const url=URL.createObjectURL(new Blob([JSON.stringify(exported,(key,value)=>typeof value==='number'&&!Number.isFinite(value)?String(value):value,2)],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download=`brick-efficiency-${view.account.communityId}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
}
