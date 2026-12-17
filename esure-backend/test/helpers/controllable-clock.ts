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