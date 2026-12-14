// HiGHS 1.16.0, npm highs/build/{highs.mjs,highs.wasm}, MIT (vendor/LICENSE).
import loadHighs from './vendor/highs.mjs';

let runtime;
const area = paths => new Set(paths.flat()).size;

// Binary flows per mine. Eliminating the virtual sink is equivalent to summing
// all goal balances into a single row with demand 1. The source balance then
// implies that row, because every real arc has one head and one tail.
function buildModel({ n, next, sources, terminals, goals }, initial, fixedArea) {
  const ends = new Set(goals);
  const lower = [], upper = [], starts = [0], indices = [], values = [];
  function term(col, value) {
    indices.push(col);
    values.push(value);
  }
  function row(lo, hi) {
    lower.push(lo);
    upper.push(hi);
    starts.push(indices.length);
  }

  const flows = [];
  let numCols = n;
  for (const source of sources) {
    const first = new Int32Array(next.length).fill(-1);
    const incoming = Array(next.length);
    const states = [source];
    incoming[source] = [];
    for (const s of states) {
      first[s] = numCols;
      for (const t of next[s]) {
        if (!incoming[t]) {
          incoming[t] = [];
          states.push(t);
        }
        incoming[t].push(numCols++);
      }
    }
    for (const s of states) {
      if (ends.has(s)) continue;
      const b = s === source ? 1 : 0;
      for (const col of incoming[s]) term(col, -1);
      for (let j = 0; j < next[s].length; j++) term(first[s] + j, 1);
      row(b, b);

      // A simple state path suffices: any repeated state encloses a removable
      // cycle. Physical revisits at other masks are still unrestricted. By
      // conservation this bounds incoming flow as well. Goals are fixed z=1.
      term(s % n, -1);
      for (let j = 0; j < next[s].length; j++) term(first[s] + j, 1);
      row(-1, 0);
    }
    flows.push(first);
  }
  for (let c = 0; c < n; c++) term(c, 1);
  row(fixedArea ?? 0, fixedArea ?? area(initial));

  const colCost = new Float64Array(numCols);
  if (fixedArea == null) colCost.fill(1, 0, n);
  else colCost.fill(1, n);
  const colLower = new Float64Array(numCols);
  for (const c of terminals) colLower[c] = 1;
  const warm = new Float64Array(numCols);
  initial.forEach((path, i) => {
    let s = sources[i];
    warm[s % n] = 1;
    for (const cell of path.slice(1)) {
      const j = next[s].findIndex(t => t % n === cell);
      if (j < 0) throw Error('Invalid starting flow');
      warm[flows[i][s] + j] = 1;
      warm[cell] = 1;
      s = next[s][j];
    }
  });

  function decode(solution) {
    return sources.map((source, i) => {
      const path = [source % n];
      let s = source;
      while (!ends.has(s)) {
        const j = next[s].findIndex((_, k) => solution[flows[i][s] + k] > 0.5);
        if (j < 0 || path.length > next.length) throw Error('Invalid HiGHS flow');
        s = next[s][j];
        path.push(s % n);
      }
      return path;
    });
  }
  const numRows = lower.length;
  return { warm, decode, data: {
    numCols, numRows, colCost, colLower, colUpper: new Float64Array(numCols).fill(1),
    integrality: new Int32Array(numCols).fill(1), rowLower: lower, rowUpper: upper,
    matrix: { format: 'csr', numCols, numRows, starts, indices, values },
  }};
}

function run(highs, graph, initial, deadline, fixedArea) {
  const stage = fixedArea == null ? 'area' : 'distance';
  const solver = { stage, secondaryOptimal: false, bestBound: null, mipGap: null, objective: null };
  const result = { status: 'timeout', paths: initial, solver };
  if (Date.now() >= deadline) return result;
  const { data, warm, decode } = buildModel(graph, initial, fixedArea);
  const model = highs.createModel();
  try {
    model.options.set('output_flag', false);
    model.options.set('mip_rel_gap', 0);
    model.options.set('mip_abs_gap', 0);
    model.passModel(data);
    model.setSolution({ colValue: warm });
    const remaining = (deadline - Date.now()) / 1000;
    if (remaining <= 0) return result;
    model.options.set('time_limit', remaining);
    const { modelStatus } = model.run();
    const codes = highs.constants.modelStatus;
    if (modelStatus === codes.infeasible) return { status: 'infeasible', solver };
    const bound = model.info.get('mip_dual_bound');
    const gap = model.info.get('mip_gap');
    if (Number.isFinite(bound)) solver.bestBound = bound;
    const feasible = model.info.get('primal_solution_status') === highs.constants.solutionStatus.feasible;
    if (feasible) {
      result.paths = decode(model.getSolution().colValue);
      solver.objective = Math.round(model.getObjectiveValue());
      if (Number.isFinite(gap)) solver.mipGap = gap;
      if (area(result.paths) !== (fixedArea ?? solver.objective) && modelStatus === codes.optimal)
        throw Error('Area mismatch in HiGHS result');
    }
    if (modelStatus === codes.optimal && feasible) result.status = 'optimal';
    else if (modelStatus === codes.timeLimit) result.status = 'timeout';
    else if (feasible) result.status = 'feasible';
    else throw Error('HiGHS status ' + modelStatus);
    return result;
  } finally {
    model.dispose();
  }
}

export async function solveMilp(graph, mode, deadline, onProgress = () => {}) {
  onProgress('area');
  const highs = await (runtime ??= loadHighs());
  const first = run(highs, graph, graph.incumbent, deadline, null);
  if (first.status !== 'optimal') return first;
  first.primaryArea = first.solver.objective;
  if (mode === 'min_distance') return first;
  onProgress('distance', first);
  const second = run(highs, graph, first.paths, deadline, first.primaryArea);
  second.primaryArea = first.primaryArea;
  second.solver.secondaryOptimal = second.status === 'optimal';
  return second;
}
