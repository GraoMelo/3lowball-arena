// Bounded FIFO Web Worker pool with transferable support.
// Protocol: the pool posts `{ ...message, id }` with optional transferables and
// resolves with the worker reply minus `id` (e.g. `{name, ok, metrics, analysis}`).
export const MAX_WORKER_POOL = 4;

export function defaultPoolSize(hardwareConcurrency) {
  const cores = Number.isFinite(hardwareConcurrency) && hardwareConcurrency > 0
    ? Math.floor(hardwareConcurrency)
    : (typeof navigator !== "undefined" && Number.isFinite(navigator.hardwareConcurrency) && navigator.hardwareConcurrency > 0
      ? Math.floor(navigator.hardwareConcurrency)
      : 2);
  return Math.max(1, Math.min(MAX_WORKER_POOL, cores));
}

export class WorkerPool {
  constructor(createWorker, { size = defaultPoolSize() } = {}) {
    if (typeof createWorker !== "function") throw new TypeError("createWorker must be a function");
    const parsed = Number.isInteger(size) ? size : defaultPoolSize();
    this.createWorker = createWorker;
    this.size = Math.max(1, Math.min(MAX_WORKER_POOL, parsed));
    this.workers = new Set();
    this.queue = [];
    this.closed = false;
    this.nextId = 1;
  }

  run(message, { transfer = [], signal } = {}) {
    if (this.closed) return Promise.reject(new Error("Worker pool closed"));
    if (signal?.aborted) return Promise.reject(abortReason(signal));
    return new Promise((resolve, reject) => {
      const task = {
        id: this.nextId++,
        message,
        transfer: Array.isArray(transfer) ? [...transfer] : [],
        signal,
        resolve,
        reject,
        onAbort: null,
      };
      if (signal) {
        task.onAbort = () => {
          if (this.#isQueued(task)) {
            this.queue = this.queue.filter((item) => item !== task);
            this.#settle(task, false, abortReason(signal));
          } else {
            const entry = [...this.workers.values()].find((candidate) => candidate.task === task);
            if (entry) this.#discardWorker(entry);
            this.#settle(task, false, abortReason(signal));
            this.#pump();
          }
        };
        signal.addEventListener("abort", task.onAbort, { once: true });
      }
      this.queue.push(task);
      this.#pump();
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    const error = new Error("Worker pool closed");
    for (const task of this.queue.splice(0)) this.#settle(task, false, error);
    for (const entry of [...this.workers.values()]) {
      const task = entry.task;
      this.#discardWorker(entry);
      if (task) this.#settle(task, false, error);
    }
  }

  #isQueued(task) {
    return this.queue.includes(task);
  }

  #settle(task, ok, value) {
    if (task.signal && task.onAbort) task.signal.removeEventListener("abort", task.onAbort);
    task.onAbort = null;
    if (ok) task.resolve(value);
    else task.reject(value);
  }

  #discardWorker(entry) {
    this.workers.delete(entry);
    entry.worker.onmessage = null;
    entry.worker.onerror = null;
    entry.worker.onmessageerror = null;
    try { entry.worker.terminate(); } catch { /* ignore termination errors */ }
  }

  #spawn() {
    let worker;
    try { worker = this.createWorker(); }
    catch { return null; }
    const entry = { worker, task: null };
    worker.onmessage = ({ data }) => {
      if (!entry.task || !data || data.id !== entry.task.id) return;
      const task = entry.task;
      entry.task = null;
      const { id: _id, ...payload } = data;
      this.#settle(task, true, payload);
      if (!this.closed) this.#pump();
    };
    worker.onerror = () => {
      const task = entry.task;
      entry.task = null;
      this.#discardWorker(entry);
      if (task) this.#settle(task, false, new Error("Worker error"));
      if (!this.closed) this.#pump();
    };
    worker.onmessageerror = () => {
      const task = entry.task;
      entry.task = null;
      this.#discardWorker(entry);
      if (task) this.#settle(task, false, new Error("Worker error"));
      if (!this.closed) this.#pump();
    };
    this.workers.add(entry);
    return entry;
  }

  #pump() {
    if (this.closed) return;
    while (this.queue.length) {
      let idle = null;
      for (const entry of this.workers.values()) {
        if (!entry.task) { idle = entry; break; }
      }
      if (!idle && this.workers.size < this.size) {
        idle = this.#spawn();
        if (!idle) {
          const failed = this.queue.shift();
          if (failed) this.#settle(failed, false, new Error("Worker unavailable"));
          continue;
        }
      }
      if (!idle) return;
      const task = this.queue.shift();
      idle.task = task;
      try {
        idle.worker.postMessage({ ...task.message, id: task.id }, task.transfer);
      } catch (error) {
        idle.task = null;
        this.#settle(task, false, error);
        if (!this.closed) this.#pump();
      }
    }
  }
}

function abortReason(signal) {
  return signal?.reason instanceof Error ? signal.reason : new Error("Aborted");
}
