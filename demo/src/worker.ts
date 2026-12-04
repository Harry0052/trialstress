// Runs the real trialstress engine (Python, NumPy, SciPy) inside Pyodide, off the main thread.
type Ctx = {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
};
const ctx = self as unknown as Ctx;

type Pyodide = {
  loadPackage(names: string[]): Promise<void>;
  unpackArchive(buffer: ArrayBuffer, format: string): void;
  runPython(code: string): unknown;
  globals: { set(name: string, value: unknown): void };
};

let pyodide: Pyodide | undefined;

async function init(indexURL: string): Promise<void> {
  const module = (await import(/* @vite-ignore */ `${indexURL}pyodide.mjs`)) as {
    loadPyodide(options: { indexURL: string }): Promise<Pyodide>;
  };
  ctx.postMessage({ type: 'status', text: 'Starting Python runtime…' });
  const py = await module.loadPyodide({ indexURL });
  ctx.postMessage({ type: 'status', text: 'Loading NumPy and SciPy…' });
  await py.loadPackage(['numpy', 'scipy']);
  const wheel = await fetch(`${indexURL}trialstress-py3-none-any.whl`);
  if (!wheel.ok) throw new Error(`could not load the engine wheel (HTTP ${wheel.status})`);
  py.unpackArchive(await wheel.arrayBuffer(), 'wheel');
  py.runPython(
    'import json, platform, numpy, scipy, trialstress\nfrom trialstress.web import run_request',
  );
  const versions = py.runPython(
    'json.dumps({"trialstress": trialstress.__version__, "python": platform.python_version(), "numpy": numpy.__version__, "scipy": scipy.__version__})',
  );
  pyodide = py;
  ctx.postMessage({ type: 'ready', versions: JSON.parse(String(versions)) });
}

ctx.addEventListener('message', (event: MessageEvent) => {
  const message = event.data as { type: string; id?: number; indexURL?: string; request?: string };
  if (message.type === 'init') {
    init(String(message.indexURL)).catch((error: unknown) =>
      ctx.postMessage({ type: 'fatal', text: String(error) }),
    );
  } else if (message.type === 'run' && pyodide) {
    const started = performance.now();
    pyodide.globals.set('request_json', message.request);
    const reply = pyodide.runPython('run_request(request_json)');
    ctx.postMessage({
      type: 'result',
      id: message.id,
      reply: JSON.parse(String(reply)),
      seconds: (performance.now() - started) / 1000,
    });
  }
});
