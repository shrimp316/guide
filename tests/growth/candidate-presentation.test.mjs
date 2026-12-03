import test from 'node:test';
import assert from 'node:assert/strict';
import { candidatePresentation, fieldPresentation } from '../../calc/growth/candidate-presentation.js';

test('shared cards show quoted cost, multiplier and normalized efficiency without stale group metadata', () => {
  const row = { name: '불사조 폭주', gainLog10: Math.log10(1.5), costLog: 0, costs: [{resource:'1:0',amount:100},{resource:'1:0',amount:16}] };
  const text = candidatePresentation(row, {status:'recommended', average:'구간 평균'});
  assert.equal(text.effectText,'예상 파워 ×1.5');assert.equal(text.costText,'보석 116개');
  assert.equal(text.efficiencyText,'보석당 효율 +0.3502%');assert.match(text.efficiencyDetailText,/구간 평균/);
  assert.equal(text.totalEffectText,'전체 파워 상승률: +50%');assert.equal(text.statusLabel,'추천 포함');assert.equal(row.name,'불사조 폭주');
});
test('tiny and huge effects retain useful detail without rounded zero or infinity', () => {
  const tiny=candidatePresentation({gainLog10:1e-15,costs:[{resource:'1:0',amount:1}]});
  assert.match(tiny.effectText,/예상 파워 \+2\.303e-13%/);assert.doesNotMatch(tiny.totalEffectText,/\+0%|Infinity|NaN/);
  const huge=candidatePresentation({gainLog10:1000,costs:[{resource:'1:0',amount:'1e1000'}]});
  assert.equal(huge.effectText,'예상 파워 ×1e1000');assert.doesNotMatch(JSON.stringify(huge),/Infinity|NaN/);
});
test('zero and unpriced resources remain explicit and other objectives do not claim power efficiency', () => {
  const zero=candidatePresentation({gainLog10:1,costs:[{resource:'1:0',amount:0}]});
  assert.equal(zero.costText,'보석 0개');assert.match(zero.efficiencyText,/산정 제외/);
  const unknown=candidatePresentation({gainLog10:1,costs:[{resource:'unpriced',amount:8}]},{status:'needs-input'});
  assert.equal(unknown.efficiencyText,'');assert.equal(unknown.statusLabel,'입력 필요');
  const other=candidatePresentation({gainLog10:1,costs:[{resource:'1:0',amount:10}]},{objective:'science'});
  assert.equal(other.effectText,'예상 효과 ×10');assert.equal(other.efficiencyText,'');assert.equal(other.totalEffectText,'');
});
test('technical beast node label becomes an action question while preserving its exact source label', () => {
  const text=fieldPresentation({key:'beastTechActive:16208',label:'불사조 차원 기술 16208 활성 여부'});
  assert.equal(text.label,'차원 기술에서 불사조 강화를 선택했나요?');assert.match(text.technicalLabel,/16208/);
});
test('blocked legacy estimates never appear as a confirmed effect or efficiency', () => {
  const row={gainLog10:Math.log10(2),costs:[{resource:'1:0',amount:10}]},saved=structuredClone(row);
  for(const status of ['needs-input','blocked']){
    const shown=candidatePresentation(row,{status});
    assert.equal(shown.effectText,'효과 확인 필요');assert.equal(shown.efficiencyText,'');assert.equal(shown.efficiencyDetailText,'');assert.equal(shown.totalEffectText,'');
    assert.equal(shown.costText,'보석 10개');
  }
  assert.deepEqual(row,saved);
});
