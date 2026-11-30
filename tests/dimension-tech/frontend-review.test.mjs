import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const appSource = (await readFile(new URL('../../calc/dimension-tech/app.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '')
  .replace(/import\.meta\.url/g, '"https://example.invalid/app.js"')
  .replace(/^start\(\);\s*$/m, '');

function harness() {
  class Element {
    constructor() { this.children = []; this.events = {}; this.style = {}; this.dataset = {}; this.value = ''; this.className = ''; this.classList = { add() {}, remove() {}, toggle() {} }; }
    addEventListener(type, fn) { this.events[type] = fn; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute() {}
    querySelectorAll() { return []; }
  }
  const elements = new Map(), timers = [];
  const get = id => { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); };
  const storage = { fail: false, value: '[]', setItem(key, value) { if (this.fail) throw new Error('storage denied'); this.value = value; }, getItem() { return this.value; } };
  const context = vm.createContext({
    document: { getElementById: get, querySelector: get, querySelectorAll: () => [], createElement: () => new Element(), createElementNS: () => new Element(), createTextNode: text => ({ text }) },
    localStorage: storage, window: { dispatchEvent() {} }, CustomEvent: class {},
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {},
    optimizeSelection: () => ({}), evaluateSelection: () => ({}), console, URL,
  });
  vm.runInContext(appSource + `\nglobalThis.review = {state, optimization, runOptimization, clearProposal, bindEvents, renderSaved,
    setSaved(value) { saved = value; }, getSaved() { return saved; }, undo() { undoAction?.(); }};`, context);
  return { api: context.review, storage, get, timers };
}

test('review: optimizer result is discarded when conditions change during the repaint yield', async () => {
  const { api, get, timers } = harness();
  api.state.ready = true; api.state.data = {}; api.state.selected.add(16101);
  api.optimization.mode = 'dive'; // Main now uses the independently tested fixed plan.
  get('opt-objective').value = 'damage'; get('opt-budget').value = '100';
  const run = api.runOptimization();
  assert.equal(api.optimization.busy, true);
  api.clearProposal();
  timers.shift()();
  await run;
  assert.equal(api.optimization.result, null);
  assert.match(get('optimizer-status').textContent, /조건이 변경/);
  assert.equal(api.optimization.busy, false);
  assert.equal(get('run-optimizer').disabled, false);
});

test('review: failed save, delete and undo preserve the previous persisted-state view', () => {
  const { api, storage, get } = harness();
  api.bindEvents(); api.state.ready = true; api.state.selected.add(16101);
  const original = [{ ids: [16101], name: 'existing', budget: 100 }];
  api.setSaved(JSON.parse(JSON.stringify(original))); api.renderSaved(); storage.value = JSON.stringify(original); storage.fail = true;
  get('save-preset').events.click();
  assert.equal(JSON.stringify(api.getSaved()), JSON.stringify(original));
  assert.match(get('toast-message').textContent, /저장 공간/);
  let remove = get('saved-presets').children[0].children.find(x => x.className === 'saved-delete');
  remove.events.click();
  assert.equal(JSON.stringify(api.getSaved()), JSON.stringify(original));
  assert.match(get('toast-message').textContent, /저장 공간/);
  storage.fail = false; remove.events.click();
  assert.equal(api.getSaved().length, 0); assert.equal(storage.value, '[]');
  storage.fail = true; api.undo();
  assert.equal(api.getSaved().length, 0); assert.equal(storage.value, '[]');
  assert.match(get('toast-message').textContent, /저장 공간/);
});
