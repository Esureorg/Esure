export class ControllableClock {
  #current: number;
  #waiters: Array<{ target: number; resolve: () => void }> = [];

  constructor(initialMs = 0) {
    this.#current = initialMs;
  }

  monotonicNow(): number {
    return this.#current;
  }

  isoNow(): string {
    return new Date(this.#current).toISOString();
  }

  advance(ms: number): void {
    this.#current += ms;
    for (const waiter of [...this.#waiters]) {
      if (this.#current >= waiter.target) {
        this.#waiters = this.#waiters.filter((entry) => entry !== waiter);
        waiter.resolve();
      }
    }
  }

  set(ms: number): void {
    this.advance(ms - this.#current);
  }

  waitFor(target: number): Promise<void> {
    if (this.#current >= target) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.#waiters.push({ target, resolve });
    });
  }
}

export interface FakeSleep {
  (ms: number, signal?: AbortSignal): Promise<void>;
  delays: number[];
}

export function createFakeSleep(clock: ControllableClock): FakeSleep {
  const delays: number[] = [];
  const sleep = (ms: number, signal?: AbortSignal): Promise<void> => new Promise<void>((resolve, reject) => {
    delays.push(ms);
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("The operation was aborted."));
      return;
    }
    let cleaned = false;
    const cleanup = () => {
      if (signal) signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (cleaned) return;
      cleaned = true;
      cleanup();
      reject(signal?.reason ?? new Error("The operation was aborted."));
    };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    clock.waitFor(clock.monotonicNow() + ms).then(() => {
      if (cleaned) return;
      cleaned = true;
      cleanup();
      resolve();
    }, (error: unknown) => {
      if (cleaned) return;
      cleaned = true;
      cleanup();
      reject(error);
    });
  });
  sleep.delays = delays;
  return sleep;
}

export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/**
 * Deterministic clock and sleep helpers shared by gateway and run-service
 * tests. `ControllableClock` advances monotonic/wall time in fixed steps and
 * flushes sleep waiters whose deadline has been reached, so retry backoff and
 * step-timing tests never depend on real timers.
 */

interface SleepWaiter {
  deadline: number;
  resolve: () => void;
  reject: (reason?: unknown) => void;
}

export class ControllableClock {
  #monotonic: number;
  readonly #waiters = new Set<SleepWaiter>();

  constructor(start = 0) {
    this.#monotonic = start;
  }

  monotonicNow(): number {
    return this.#monotonic;
  }

  isoNow(): string {
    return new Date(this.#monotonic).toISOString();
  }

  advance(milliseconds: number): void {
    this.#monotonic += milliseconds;
    this.#flushWaiters();
  }

  set(timestamp: number): void {
    this.#monotonic = timestamp;
    this.#flushWaiters();
  }

  /** @internal Register a sleep waiter flushed on every time advance. */
  addWaiter(waiter: SleepWaiter): void {
    this.#waiters.add(waiter);
    if (this.#monotonic >= waiter.deadline) {
      this.#waiters.delete(waiter);
      waiter.resolve();
    }
  }

  removeWaiter(waiter: SleepWaiter): void {
    this.#waiters.delete(waiter);
  }

  #flushWaiters(): void {
    for (const waiter of [...this.#waiters]) {
      if (this.#monotonic >= waiter.deadline) {
        this.#waiters.delete(waiter);
        waiter.resolve();
      }
    }
  }
}

/** Small deterministic LCG so seeded jitter sequences replay exactly. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

export interface FakeSleep {
  (ms: number, signal?: AbortSignal): Promise<void>;
  readonly delays: number[];
}

/** Sleep that records requested delays and resolves only once the clock passes them. */
export function createFakeSleep(clock: ControllableClock): FakeSleep {
  const delays: number[] = [];
  const sleep = (ms: number, signal?: AbortSignal): Promise<void> => {
    delays.push(ms);
    return new Promise<void>((resolve, reject) => {
      const waiter: SleepWaiter = { deadline: clock.monotonicNow() + ms, resolve, reject };
      const onAbort = () => {
        clock.removeWaiter(waiter);
        reject(signal?.reason ?? new Error("The operation was aborted."));
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }
      clock.addWaiter(waiter);
    });
  };
  return Object.assign(sleep, { delays }) as FakeSleep;
}
