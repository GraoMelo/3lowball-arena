// Node tests for the bounded FIFO Web Worker pool (node --test tests/worker-pool.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_WORKER_POOL, WorkerPool, defaultPoolSize } from "../assets/js/worker-pool.mjs";

class FakeWorker {
  constructor({ delay = 0, onPost } = {}) {
    this.delay = delay;
    this.onPost = onPost;
    this.terminated = false;
    this.onmessage = null;
    this.onerror = null;
    this.onmessageerror = null;
  }
  postMessage(message, transfer) {
    this.onPost?.(message, transfer, this);
    if (this.terminated) return;
    if (this.delay === Infinity) return;
    setTimeout(() => {
      if (this.terminated) return;
      this.onmessage?.({ data: { id: message.id, value: message.value * 2 } });
    }, this.delay);
  }
  terminate() { this.terminated = true; }
}

test("pool caps size at 4, respects FIFO start order and bounds active workers", async () => {
  const started = [];
  let active = 0, maxActive = 0;
  const pool = new WorkerPool(() => new FakeWorker({
    delay: 8,
    onPost: (message) => {
      started.push(message.value);
      active++;
      maxActive = Math.max(maxActive, active);
      setTimeout(() => { active--; }, 8);
    },
  }), { size: 10 });
  assert.equal(pool.size, MAX_WORKER_POOL);
  assert.equal(MAX_WORKER_POOL, 4);
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => pool.run({ value: i })));
  assert.deepEqual(results.map((r) => r.value), [0, 2, 4, 6, 8, 10, 12, 14]);
  assert.deepEqual(started.slice(0, 4), [0, 1, 2, 3]);
  assert.ok(maxActive <= 4);
  pool.close();
  await assert.rejects(pool.run({ value: 1 }), /closed/);
});

test("pool forwards transferables and strips the protocol id from replies", async () => {
  const seen = [];
  const pool = new WorkerPool(() => new FakeWorker({
    delay: 0,
    onPost: (message, transfer) => {
      seen.push({ id: message.id, transferLength: transfer.length, isBuffer: transfer[0] instanceof ArrayBuffer });
    },
  }));
  const buffer = new ArrayBuffer(16);
  const result = await pool.run({ name: "a.py", buffer }, { transfer: [buffer] });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].transferLength, 1);
  assert.equal(seen[0].isBuffer, true);
  assert.deepEqual(Object.keys(result), ["value"]);
  assert.ok(Number.isNaN(result.value));
  pool.close();
});

test("worker errors reject only the task and the pool replaces the worker", async () => {
  let created = 0;
  const pool = new WorkerPool(() => {
    created++;
    const worker = new FakeWorker({ delay: 0 });
    if (created === 1) {
      worker.postMessage = () => setTimeout(() => worker.onerror?.(new Error("boom")), 0);
    }
    return worker;
  }, { size: 1 });
  const failing = pool.run({ value: 1 });
  const next = pool.run({ value: 2 });
  await assert.rejects(failing, /Worker error/);
  assert.equal((await next).value, 4);
  assert.equal(created, 2);
  pool.close();
});

test("abort cancels queued and running tasks and frees the slot", async () => {
  const started = [];
  const workers = [];
  const pool = new WorkerPool(() => {
    const worker = new FakeWorker({
      delay: Infinity,
      onPost: (message) => started.push(message.value),
    });
    workers.push(worker);
    return worker;
  }, { size: 1 });
  const controller1 = new AbortController();
  const controller2 = new AbortController();
  const t1 = pool.run({ value: 1 }, { signal: controller1.signal });
  const t2 = pool.run({ value: 2 }, { signal: controller2.signal });
  const t3 = pool.run({ value: 3 });
  controller2.abort(new Error("skip queued"));
  await assert.rejects(t2, /skip queued/);
  assert.deepEqual(started, [1]);
  controller1.abort(new Error("stop running"));
  await assert.rejects(t1, /stop running/);
  assert.equal(workers[0].terminated, true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(started, [1, 3]);
  // Let task 3 finish via its worker message.
  const newest = workers.at(-1);
  newest.onmessage?.({ data: { id: 3, value: 6 } });
  assert.equal((await t3).value, 6);
  assert.equal(workers.length, 2);
  pool.close();
});

test("close rejects queued and running tasks; spawn failures do not hang", async () => {
  const pool = new WorkerPool(() => new FakeWorker({ delay: Infinity }), { size: 1 });
  const running = pool.run({ value: 1 });
  const queued = pool.run({ value: 2 });
  pool.close();
  await assert.rejects(running, /closed/);
  await assert.rejects(queued, /closed/);

  const broken = new WorkerPool(() => { throw new Error("blocked by CSP"); }, { size: 2 });
  await assert.rejects(broken.run({ value: 1 }), /unavailable/);
  await assert.rejects(broken.run({ value: 2 }), /unavailable/);
  broken.close();

  assert.equal(defaultPoolSize(16), 4);
  assert.equal(defaultPoolSize(1), 1);
  assert.equal(defaultPoolSize(undefined) >= 1, true);
});
