// Main-thread client for the Pyodide worker.
export type Interval = { lower: number; upper: number; level: number };
export type Row = {
  id: string;
  label: string;
  parameter_hash: string;
  replications: number;
  planned_n: number;
  enrolled_n: number;
  cutoff_eligible_n: number;
  mean_analyzable_n: number;
  valid_analyses: number;
  invalid_analyses: number;
  invalid_analysis_frequency: number;
  rejections: number;
  unconditional_rejection_frequency: number;
  unconditional_monte_carlo_interval: Interval;
  conditional_rejection_frequency: number | null;
  exact_fixed_n_power: number | null;
  unconditional_minus_baseline: number;
  ci_coverage: number | null;
  mean_cohens_d: number | null;
  convergence: {
    mcse: number;
    batch_to_binomial_ratio: number | null;
    trace: { replications: number; frequency: number }[];
  };
};
export type Reply = {
  scenarios?: Row[];
  software?: Record<string, string>;
  error?: { category: string; message: string; field: string | null };
};
export type Versions = Record<string, string>;

export class Engine {
  private readonly worker: Worker;
  private nextId = 1;
  private readonly pending = new Map<number, (value: { reply: Reply; seconds: number }) => void>();
  readonly ready: Promise<Versions>;

  constructor(onStatus: (text: string) => void) {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.ready = new Promise<Versions>((resolve, reject) => {
      this.worker.addEventListener('message', (event: MessageEvent) => {
        const data = event.data as {
          type: string;
          text?: string;
          versions?: Versions;
          id?: number;
          reply?: Reply;
          seconds?: number;
        };
        if (data.type === 'status') onStatus(String(data.text));
        else if (data.type === 'ready') resolve(data.versions ?? {});
        else if (data.type === 'fatal') reject(new Error(data.text));
        else if (data.type === 'result' && data.id !== undefined) {
          this.pending.get(data.id)?.({ reply: data.reply ?? {}, seconds: data.seconds ?? 0 });
          this.pending.delete(data.id);
        }
      });
      this.worker.addEventListener('error', (event) => reject(new Error(event.message)));
      const indexURL = new URL('./pyodide/', document.baseURI).href;
      onStatus('Downloading the Python runtime (about 32 MB, cached by the browser)…');
      this.worker.postMessage({ type: 'init', indexURL });
    });
  }

  run(scenarios: object[]): Promise<{ reply: Reply; seconds: number }> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.worker.postMessage({ type: 'run', id, request: JSON.stringify({ scenarios }) });
    });
  }
}
