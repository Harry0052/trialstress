import './style.css';
import { type Interval, intervalChart, lineChart } from './charts';
import { Engine, type Reply, type Row, type Versions } from './engine';
import { fetchJson, fmtInt, fmtNum, fmtPct, h, mountShell, seriesColors } from './ui';

type ArmStat = { randomized: number; completed: number; discontinued: number; dropout_fraction: number; dropout_ci95: [number, number] };
type Reference = {
  source: { study: string; sha256: Record<string, string>; license: string };
  arms: Record<string, ArmStat>;
  accrual: { randomized: number; weeks_spanned: number; mean_per_week: number; weekly_randomizations: number[]; best_constant_rate_per_week: number; max_cumulative_gap_at_best_rate: number };
  endpoint: { name: string; unit: string; pooled_sd: number; arms: Record<string, { n: number; mean: number; sd: number; ks_normal_fit_p_value: number; shapiro_p_value: number }> };
  held_out_dropout: { fit_sites: string; arm: string; fitted_dropout: number; held_out_randomized: number; held_out_discontinued: number; expected_discontinued: number; binomial_p_value: number }[];
  accrual_backtest: { origins: number; horizon_weeks: number; window_weeks: number; mean_absolute_percentage_error: number; var95_optimistic_error: number; expected_shortfall95: number; max_shortfall_vs_constant_plan: number };
};

const PLACEBO = 'Placebo';
const HIGH = 'Xanomeline High Dose';
const LOW = 'Xanomeline Low Dose';

const app = mountShell({
  title: 'TrialStress',
  pitch:
    'Stress a hypothetical two-arm trial design: change accrual, dropout and the assumed effect, and watch the simulated rejection frequency move. The real Python engine runs in your browser.',
  repo: 'Harry0052/trialstress',
  datasets: [
    {
      name: 'CDISC pilot study tables via pharmaverse (adsl, vs)',
      license: 'Apache-2.0',
      url: 'https://github.com/pharmaverse/pharmaverseadam',
    },
    { name: 'Pyodide 314.0.8 runtime with NumPy and SciPy', license: 'MPL-2.0 / BSD-3-Clause', url: 'https://github.com/pyodide/pyodide' },
  ],
  notice:
    'Research software, not medical advice. Every rate on this page is simulated from stated assumptions for a hypothetical study; it is not a safety, efficacy or regulatory conclusion. Statistical review is required before any real study design.',
});

type Params = Record<'planned_n' | 'accrual_per_week' | 'readout_week' | 'time_to_outcome_weeks' | 'dropout_control_pct' | 'dropout_treatment_pct' | 'mean_difference', number>;
const FIELDS: { key: keyof Params; label: string; min: number; max: number; step: number }[] = [
  { key: 'planned_n', label: 'Sample size (even)', min: 4, max: 2000, step: 2 },
  { key: 'accrual_per_week', label: 'Accrual per week', min: 1, max: 500, step: 1 },
  { key: 'readout_week', label: 'Readout week', min: 0, max: 520, step: 1 },
  { key: 'time_to_outcome_weeks', label: 'Weeks to outcome', min: 0, max: 260, step: 1 },
  { key: 'dropout_control_pct', label: 'Control dropout %', min: 0, max: 100, step: 0.1 },
  { key: 'dropout_treatment_pct', label: 'Treatment dropout %', min: 0, max: 100, step: 0.1 },
  { key: 'mean_difference', label: 'Assumed mean difference', min: -1000, max: 1000, step: 0.1 },
];
const BASE: Params = { planned_n: 100, accrual_per_week: 10, readout_week: 20, time_to_outcome_weeks: 4, dropout_control_pct: 0, dropout_treatment_pct: 0, mean_difference: 9.6 };

const inputs = new Map<string, HTMLInputElement>();
function fieldset(prefix: string, title: string, values: Params): HTMLElement {
  return h(
    'fieldset',
    { class: 'scenario' },
    h('legend', {}, title),
    h(
      'div',
      { class: 'controls' },
      ...FIELDS.map((field) => {
        const input = h('input', { type: 'number', id: `${prefix}-${field.key}`, name: `${prefix}-${field.key}`, value: values[field.key], min: field.min, max: field.max, step: field.step, inputmode: 'decimal' });
        inputs.set(`${prefix}-${field.key}`, input);
        return h('label', { for: `${prefix}-${field.key}` }, field.label, input);
      }),
    ),
  );
}
const shared = (id: string, label: string, value: number, step: number): HTMLElement => {
  const input = h('input', { type: 'number', id, name: id, value, step, inputmode: 'decimal' });
  inputs.set(id, input);
  return h('label', { for: id }, label, input);
};

const status = h('p', { class: 'muted', role: 'status', id: 'status' }, 'Starting…');
const runButton = h('button', { class: 'primary', type: 'button', id: 'run', disabled: true }, 'Run simulation');
const errorBox = h('p', { class: 'callout', role: 'alert', id: 'error', hidden: true });
const results = h('div', { id: 'results' });
const dataCard = h('section', { class: 'card', id: 'real-data' });

function value(id: string): number {
  return Number(inputs.get(id)?.value);
}
function readParams(prefix: string): Params {
  return Object.fromEntries(FIELDS.map((f) => [f.key, value(`${prefix}-${f.key}`)])) as Params;
}
function setParams(prefix: string, params: Partial<Params>): void {
  for (const [key, v] of Object.entries(params)) {
    const input = inputs.get(`${prefix}-${key}`);
    if (input) input.value = String(v);
  }
}
function scenario(id: string, label: string, p: Params): object {
  return {
    schema_version: '1.0.0',
    id,
    label,
    endpoint: { name: 'hypothetical_mobility_score', unit: 'score_points', distribution: 'gaussian', time_to_outcome_weeks: p.time_to_outcome_weeks },
    design: { allocation: '1:1', planned_n: p.planned_n, accrual_per_week: p.accrual_per_week, readout_week: p.readout_week, alpha: value('alpha'), sided: 'two', min_analyzable_per_arm: 2 },
    assumptions: { mean_control: 0, mean_difference: p.mean_difference, common_sd: value('common_sd'), dropout_probability_control: p.dropout_control_pct / 100, dropout_probability_treatment: p.dropout_treatment_pct / 100 },
    simulation: { replications: value('replications'), seed: value('seed') },
  };
}

let engine: Engine | undefined;
let versions: Versions = {};
let last: { reply: Reply; seconds: number } | undefined;

async function run(): Promise<void> {
  if (!engine) return;
  runButton.disabled = true;
  status.textContent = 'Simulating in your browser…';
  errorBox.hidden = true;
  const { reply, seconds } = await engine.run([
    scenario('baseline', 'Baseline', readParams('base')),
    scenario('stressed', 'Stressed', readParams('stress')),
  ]);
  runButton.disabled = false;
  if (reply.error || !reply.scenarios) {
    const where = reply.error?.field ? ` (${reply.error.field})` : '';
    errorBox.textContent = `${reply.error?.category ?? 'error'}: ${reply.error?.message ?? 'no result'}${where}`;
    errorBox.hidden = false;
    status.textContent = 'The engine rejected these inputs. Nothing was simulated.';
    return;
  }
  last = { reply, seconds };
  status.textContent = `Done in ${fmtNum(seconds, 1)} s. Engine: trialstress ${versions.trialstress}, NumPy ${versions.numpy}, SciPy ${versions.scipy}, Python ${versions.python} (Pyodide).`;
  paint();
}

const pp = (v: number): string => `${v >= 0 ? '+' : '−'}${fmtNum(Math.abs(v) * 100, 1)} pp`;
const freqText = (row: Row): string => {
  const i = row.unconditional_monte_carlo_interval;
  return `${fmtPct(row.unconditional_rejection_frequency)} (${fmtPct(i.lower)} to ${fmtPct(i.upper)})`;
};

function paint(): void {
  if (!last?.reply.scenarios) return;
  const [base, stress] = last.reply.scenarios as [Row, Row];
  const colors = seriesColors();
  const tile = (testid: string, label: string, v: string, note: string): HTMLElement =>
    h('div', { class: 'stat' }, h('div', { class: 'label' }, label), h('div', { class: 'value', 'data-testid': testid }, v), h('div', { class: 'note' }, note));
  const rows: [string, (r: Row) => string][] = [
    ['Planned sample size', (r) => fmtInt(r.planned_n)],
    ['Enrolled by readout', (r) => fmtInt(r.enrolled_n)],
    ['Outcome due by readout', (r) => fmtInt(r.cutoff_eligible_n)],
    ['Mean analyzable n (after dropout)', (r) => fmtNum(r.mean_analyzable_n, 1)],
    ['Invalid analyses', (r) => `${fmtInt(r.invalid_analyses)} of ${fmtInt(r.replications)} (${fmtPct(r.invalid_analysis_frequency)})`],
    ['Rejections', (r) => `${fmtInt(r.rejections)} of ${fmtInt(r.replications)}`],
    ['Unconditional rejection frequency', freqText],
    ['Conditional on a valid analysis', (r) => (r.conditional_rejection_frequency === null ? 'none: no valid analysis' : fmtPct(r.conditional_rejection_frequency))],
    ['Exact power (applies only at full data)', (r) => (r.exact_fixed_n_power === null ? 'not applicable' : fmtPct(r.exact_fixed_n_power, 2))],
    ['Change vs baseline', (r) => (r.id === 'baseline' ? 'baseline' : pp(r.unconditional_minus_baseline))],
    ["Mean Cohen's d among valid analyses", (r) => (r.mean_cohens_d === null ? 'none' : fmtNum(r.mean_cohens_d, 3))],
    ['Interval coverage of the assumed difference', (r) => (r.ci_coverage === null ? 'none' : fmtPct(r.ci_coverage))],
    ['Monte Carlo standard error', (r) => fmtPct(r.convergence.mcse, 2)],
    ['Batch-means / binomial SE ratio', (r) => (r.convergence.batch_to_binomial_ratio === null ? 'n/a' : fmtNum(r.convergence.batch_to_binomial_ratio, 2))],
    ['Parameter hash', (r) => r.parameter_hash.slice(0, 12)],
  ];
  const intervalItems: Interval[] = [base, stress].map((r, i) => ({ name: r.label, color: colors[i] ?? '#257de0', value: r.unconditional_rejection_frequency, lower: r.unconditional_monte_carlo_interval.lower, upper: r.unconditional_monte_carlo_interval.upper }));
  const references = base.exact_fixed_n_power === null ? [] : [{ name: `Exact baseline power ${fmtPct(base.exact_fixed_n_power)}`, value: base.exact_fixed_n_power }];
  const trace = (r: Row, i: number) => ({ name: r.label, color: colors[i] ?? '#257de0', points: r.convergence.trace.map((t): [number, number] => [t.replications, t.frequency]) });
  const legend = (items: string[]): HTMLElement =>
    h('ul', { class: 'legend' }, ...items.map((name, i) => h('li', {}, h('span', { class: 'swatch', style: `background:${colors[i]}` }), name)));

  results.replaceChildren(
    h('p', { class: 'callout simulated' }, 'Simulated outputs. They follow from the assumptions above, not from observed trial results. ', h('a', { href: 'https://github.com/Harry0052/trialstress/blob/main/docs/validation.md' }, 'How they were validated')),
    h('div', { class: 'stats' },
      tile('freq-baseline', 'Baseline, rejection frequency', fmtPct(base.unconditional_rejection_frequency), `${fmtInt(base.rejections)} of ${fmtInt(base.replications)} replications`),
      tile('freq-stressed', 'Stressed, rejection frequency', fmtPct(stress.unconditional_rejection_frequency), `${fmtInt(stress.rejections)} of ${fmtInt(stress.replications)} replications`),
      tile('delta', 'Change vs baseline', pp(stress.unconditional_minus_baseline), 'percentage points, unconditional'),
      tile('analyzable', 'Analyzable participants (stressed)', fmtNum(stress.mean_analyzable_n, 1), `of ${fmtInt(stress.planned_n)} planned; ${fmtPct(stress.invalid_analysis_frequency)} of runs invalid`),
    ),
    h('div', { class: 'grid cols-2' },
      h('div', {}, h('h3', {}, 'Rejection frequency'), legend([base.label, stress.label]), h('div', { class: 'chart' }, intervalChart(intervalItems, references, 'Rejection frequency of baseline and stressed scenario with Monte Carlo intervals'))),
      h('div', {}, h('h3', {}, 'Convergence of the estimate'), legend([base.label, stress.label]),
        h('div', { class: 'chart' }, lineChart([trace(base, 0), trace(stress, 1)], { label: 'Running rejection frequency by replication count', xLabel: 'Replications', yLabel: 'Rejection frequency', yFmt: (v) => fmtPct(v, 0), yMin: 0, yMax: 1 }))),
    ),
    h('div', { class: 'table-scroll' },
      h('table', { class: 'data', id: 'result-table' },
        h('caption', { class: 'sr-only' }, 'Simulated results for the baseline and the stressed scenario'),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Quantity'), h('th', { class: 'num', scope: 'col' }, base.label), h('th', { class: 'num', scope: 'col' }, stress.label))),
        h('tbody', {}, ...rows.map(([name, f]) => h('tr', {}, h('th', { scope: 'row' }, name), h('td', { class: 'num' }, f(base)), h('td', { class: 'num' }, f(stress))))),
      ),
    ),
  );
}

function paintReference(ref: Reference): void {
  const colors = seriesColors();
  const weekly = ref.accrual.weekly_randomizations;
  let total = 0;
  const real: [number, number][] = weekly.map((n, i) => [i + 1, (total += n)]);
  const rate = ref.accrual.best_constant_rate_per_week;
  const model: [number, number][] = weekly.map((_, i) => [i + 1, Math.min((i + 1) * rate, ref.accrual.randomized)]);
  const bt = ref.accrual_backtest;
  dataCard.replaceChildren(
    h('h2', {}, 'The real trial behind the presets'),
    h('p', { class: 'sub' }, `Aggregates from ${ref.source.study}, a public CDISC pilot study (${fmtInt(ref.accrual.randomized)} randomized participants, three arms). No participant-level record is stored or shown. The presets copy these observed dropout rates, accrual rate and endpoint spread into the stressed scenario; the simulation itself is hypothetical.`),
    h('div', { class: 'grid cols-2' },
      h('div', {}, h('h3', {}, 'Observed dropout by arm'),
        h('div', { class: 'table-scroll' }, h('table', { class: 'data', id: 'arm-table' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Arm'), h('th', { class: 'num', scope: 'col' }, 'Randomized'), h('th', { class: 'num', scope: 'col' }, 'Discontinued'), h('th', { class: 'num', scope: 'col' }, 'Dropout (95% CI)'))),
          h('tbody', {}, ...Object.entries(ref.arms).map(([arm, s]) => h('tr', {}, h('th', { scope: 'row' }, arm), h('td', { class: 'num' }, s.randomized), h('td', { class: 'num' }, s.discontinued), h('td', { class: 'num' }, `${fmtPct(s.dropout_fraction)} (${fmtPct(s.dropout_ci95[0], 0)} to ${fmtPct(s.dropout_ci95[1], 0)})`)))),
        )),
        h('p', { class: 'muted' }, `Endpoint spread: pooled SD ${fmtNum(ref.endpoint.pooled_sd, 2)} ${ref.endpoint.unit} for ${ref.endpoint.name}.`),
      ),
      h('div', {}, h('h3', {}, 'Real accrual vs the engine calendar'),
        h('ul', { class: 'legend' }, h('li', {}, h('span', { class: 'swatch', style: `background:${colors[0]}` }), 'Observed cumulative randomizations'), h('li', {}, h('span', { class: 'swatch', style: `background:${colors[1]}` }), `Engine calendar, ${rate} per week`)),
        h('div', { class: 'chart' }, lineChart([{ name: 'Observed', color: colors[0] ?? '#257de0', points: real }, { name: 'Engine calendar', color: colors[1] ?? '#f47230', points: model, dashed: true }], { label: 'Cumulative randomizations by week since first randomization', xLabel: 'Week since first randomization', yLabel: 'Participants' })),
        h('p', { class: 'muted' }, `A constant ${rate} per week is the best fit, but the largest gap to the real curve is ${fmtPct(ref.accrual.max_cumulative_gap_at_best_rate)} of the total: real accrual is not constant.`),
      ),
    ),
    h('h3', {}, 'Held-out checks of the dropout model'),
    h('p', { class: 'sub' }, 'Fit each arm\'s dropout on alternate sites, then test the other sites with an exact binomial test (independent dropout, as the engine assumes). A p-value below 0.05 would flag miscalibration.'),
    h('div', { class: 'table-scroll' }, h('table', { class: 'data', id: 'heldout-table' },
      h('thead', {}, h('tr', {}, ...['Arm', 'Fitted on sites', 'Fitted dropout', 'Held-out discontinued', 'Expected', 'p-value'].map((t, i) => h('th', { class: i ? 'num' : '', scope: 'col' }, t)))),
      h('tbody', {}, ...ref.held_out_dropout.map((r) => h('tr', {}, h('th', { scope: 'row' }, r.arm), h('td', { class: 'num' }, r.fit_sites), h('td', { class: 'num' }, fmtPct(r.fitted_dropout)), h('td', { class: 'num' }, `${r.held_out_discontinued} of ${r.held_out_randomized}`), h('td', { class: 'num' }, fmtNum(r.expected_discontinued, 1)), h('td', { class: 'num' }, fmtNum(r.binomial_p_value, 3))))),
    )),
    h('p', { class: 'muted' }, `Accrual forecast backtest on the real weekly series (walk-forward, no look-ahead, ${bt.origins} origins, ${bt.horizon_weeks}-week horizon): mean absolute error ${fmtPct(bt.mean_absolute_percentage_error)} of cumulative enrollment; 95% value-at-risk of optimistic error ${fmtPct(bt.var95_optimistic_error)}, expected shortfall ${fmtPct(bt.expected_shortfall95)}.`),
  );
}

const reps = shared('replications', 'Replications (max 20,000)', 2000, 100);
const seed = shared('seed', 'Seed', 20261123, 1);
const sd = shared('common_sd', 'Common SD', 16, 0.1);
const alpha = shared('alpha', 'Two-sided alpha', 0.05, 0.01);
const presetRow = h('div', { class: 'controls', role: 'group', 'aria-label': 'Presets from the real trial' });
const preset = (id: string, text: string, apply: () => void): HTMLButtonElement => {
  const b = h('button', { type: 'button', id }, text);
  b.addEventListener('click', () => {
    apply();
    void run();
  });
  return b;
};

app.append(
  h('section', { class: 'card' },
    h('h2', {}, 'Design assumptions'),
    h('p', { class: 'sub' }, 'A fixed 1:1 two-arm trial with a continuous endpoint and a fixed readout week. The stressed scenario starts from the real placebo and high-dose dropout rates; change anything and run again.'),
    h('div', { class: 'grid cols-2' }, fieldset('base', 'Baseline', BASE), fieldset('stress', 'Stressed', { ...BASE, dropout_control_pct: 32.6, dropout_treatment_pct: 67.9 })),
    h('div', { class: 'controls' }, sd, alpha, reps, seed),
    h('p', { class: 'muted' }, 'Presets copy values observed in the real trial into the stressed scenario:'),
    presetRow,
    h('div', { class: 'controls' }, runButton, status),
    errorBox,
  ),
  h('section', { class: 'card' }, h('h2', {}, 'Result'), results),
  dataCard,
);

async function start(): Promise<void> {
  const reference = await fetchJson<Reference>('./data/cdisc_pilot_aggregates.json');
  paintReference(reference);
  const pct = (arm: string): number => Math.round((reference.arms[arm]?.dropout_fraction ?? 0) * 1000) / 10;
  presetRow.append(
    preset('preset-high', `Dropout: placebo ${pct(PLACEBO)}% vs high dose ${pct(HIGH)}%`, () => setParams('stress', { dropout_control_pct: pct(PLACEBO), dropout_treatment_pct: pct(HIGH) })),
    preset('preset-low', `Dropout: placebo ${pct(PLACEBO)}% vs low dose ${pct(LOW)}%`, () => setParams('stress', { dropout_control_pct: pct(PLACEBO), dropout_treatment_pct: pct(LOW) })),
    preset('preset-accrual', `Accrual: ${reference.accrual.best_constant_rate_per_week} per week`, () => setParams('stress', { accrual_per_week: reference.accrual.best_constant_rate_per_week })),
    preset('preset-sd', `Spread: SD ${fmtNum(reference.endpoint.pooled_sd, 1)}`, () => { sd.querySelector('input')!.value = fmtNum(reference.endpoint.pooled_sd, 1); }),
    preset('preset-reset', 'Reset stressed to baseline', () => setParams('stress', BASE)),
  );
  engine = new Engine((text) => { status.textContent = text; });
  versions = await engine.ready;
  runButton.disabled = false;
  runButton.addEventListener('click', () => void run());
  await run();
}

start().catch((error: unknown) => {
  errorBox.textContent = `Could not start the demo: ${String(error)}`;
  errorBox.hidden = false;
  status.textContent = 'The in-browser engine did not start.';
});
window.addEventListener('themechange', () => { paint(); void fetchJson<Reference>('./data/cdisc_pilot_aggregates.json').then(paintReference); });
