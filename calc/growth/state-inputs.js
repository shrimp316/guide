import { applyStateInputs, knownStateValue, stateInputDefinitions } from './state-input-model.js';

let account = null, scenario = null, definitions = [], changes = [], version = 0, callback;
let panel, select, fields, override, status, provenance, reset, exportButton;
const el = (tag, text, className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
const loaded = Promise.all(['upgrade', 'additional', 'direct', 'archive'].map(async name => {
  const response = await fetch(`${name}-data.json`);
  if (!response.ok) throw new Error('상태 보충에 필요한 계산 데이터를 불러오지 못했습니다.');
  return response.json();
})).then(([upgrades, additional, direct, archive]) => { definitions = stateInputDefinitions({ upgrades, additional, direct, archive }); });
loaded.catch(() => {});

function showFields() {
  fields.replaceChildren();
  const definition = definitions.find(row => row.id === select.value);
  if (!definition || !account) return;
  for (const field of definition.fields) {
    const label = el('label', field.label);
    const input = document.createElement('input'); input.type = 'number'; input.min = field.min; input.max = field.max; input.step = '1'; input.dataset.key = field.key;
    const original = knownStateValue(account.snapshot, definition, field);
    const current = knownStateValue(scenario?.snapshot || account.snapshot, definition, field);
    input.value = current === null ? '' : String(current);
    input.placeholder = '게임에서 확인한 현재 값';
    input.disabled = original !== null && !override.checked;
    label.append(input, el('small', original === null ? '자동 조회에서 확인할 수 없는 값' : `조회값 ${original} · 직접 변경 허용 시 수정 가능`));
    fields.append(label);
  }
}
function showProvenance() {
  const rows = scenario?.growthInputProvenance || [];
  provenance.replaceChildren(...rows.map(row => el('li', `${row.content} · ${row.field}: ${row.value} (${row.original === null ? '누락값 보충' : `조회값 ${row.original} 변경`} · 사용자 입력)`)));
  reset.disabled = !changes.length; exportButton.disabled = !scenario;
}

export function initStateInputs(onScenario) {
  callback = onScenario;
  panel = el('details', '', 'panel'); panel.id = 'state-inputs'; panel.hidden = true;
  panel.append(el('summary', '자동 추천에 필요한 현재 상태 보충'));
  panel.append(el('p', '조회에서 빠진 현재 상태를 게임에서 확인해 보충하면 자동 추천을 다시 계산합니다. 신수·서재·시간 관리국 연구·코덱스·최고 랭크·제련 레벨만 지원합니다. 원본 통계는 바뀌지 않으며 계정을 바꾸거나 재조회하면 입력이 초기화됩니다.', 'fine'));
  const form = document.createElement('form');
  const label = el('label', '보충할 항목'); select = document.createElement('select'); label.append(select); form.append(label);
  const checkLabel = el('label', '조회된 값도 직접 변경하기'); override = document.createElement('input'); override.type = 'checkbox'; override.style.width = 'auto'; checkLabel.prepend(override); form.append(checkLabel);
  fields = el('div', '', 'grid three'); form.append(fields);
  const actions = el('div', '', 'manual-actions');
  const apply = el('button', '상태를 반영해 다시 추천', 'primary'); apply.type = 'submit';
  reset = el('button', '원본 통계로 되돌리기', 'secondary'); reset.type = 'button';
  exportButton = el('button', '보충 상태 JSON 저장', 'secondary'); exportButton.type = 'button';
  actions.append(apply, reset, exportButton); form.append(actions); panel.append(form);
  status = el('p', '', 'fine'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  provenance = el('ul', '', 'fine'); panel.append(status, provenance);
  document.getElementById('account').after(panel);
  select.addEventListener('change', showFields); override.addEventListener('change', showFields);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!account) return;
    const values = Object.fromEntries([...fields.querySelectorAll('input')].filter(input => !input.disabled && input.value.trim() !== '').map(input => [input.dataset.key, input.value]));
    if (!Object.keys(values).length) { status.textContent = '보충할 값을 입력하거나 직접 변경을 허용하세요.'; return; }
    try {
      const next = [...changes, { id: select.value, mode: override.checked ? 'override' : 'missing', values }];
      const result = applyStateInputs(account, definitions, next);
      changes = next; scenario = result;
      status.className = 'fine'; status.textContent = `사용자 입력 ${result.growthInputProvenance.length}개를 반영한 시나리오입니다. 자동 추천을 다시 계산합니다.`;
      showProvenance(); showFields(); callback(result);
    } catch (error) { status.className = 'fine error'; status.textContent = error.message; }
  });
  reset.addEventListener('click', () => {
    changes = []; scenario = applyStateInputs(account, definitions); override.checked = false;
    status.className = 'fine'; status.textContent = '보충 입력을 지우고 원본 통계로 되돌렸습니다.'; showProvenance(); showFields(); callback(scenario);
  });
  exportButton.addEventListener('click', () => {
    if (!scenario) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(scenario, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `brick-${account.communityId}-supplemented-state.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

export async function setStateAccount(data) {
  const token = ++version;
  account = data; scenario = null; changes = [];
  if (!panel) return;
  panel.hidden = !data; override.checked = false; provenance.replaceChildren();
  select.replaceChildren(); fields.replaceChildren(); reset.disabled = true; exportButton.disabled = true;
  if (!data) return;
  status.className = 'fine'; status.textContent = '상태 보충 데이터를 불러오는 중입니다…';
  try {
    await loaded;
    if (token !== version) return;
    for (const section of [...new Set(definitions.map(row => row.section))]) {
      const group = document.createElement('optgroup'); group.label = section;
      for (const row of definitions.filter(row => row.section === section)) group.append(new Option(row.name, row.id));
      select.append(group);
    }
    scenario = applyStateInputs(data, definitions);
    status.textContent = '누락값만 보충할 수 있습니다. 조회값 변경은 위 항목을 체크하세요.';
    showFields(); showProvenance();
  } catch (error) { if (token === version) { status.className = 'fine error'; status.textContent = error.message; } }
}
