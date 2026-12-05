import { NususError } from "./errors.js";

/** Largest delay `setTimeout` accepts. Longer waits are re-armed by the pump. */
const MAX_TIMER_MS = 2_147_483_647;

export type SchedulerOptions = {
  concurrency: number;
  minRequestInterval: number;
  /** A shared cooldown longer than this fails queued work instead of waiting. */
  maxCooldownWait: number;
};

/** Called by an attempt that observed a rate limit. Starts a shared cooldown of `ms`. */
export type Penalize = (ms: number, status?: number) => void;

type Waiter = {
  url: string;
  start: () => void;
  reject: (error: NususError) => void;
  cleanup: () => void;
};

const aborted = (url: string, signal: AbortSignal): NususError =>
  new NususError("ABORTED", "Request aborted", { url, cause: signal.reason });

/**
 * Client-local request scheduler. One instance per transport covers every request path.
 * It bounds concurrency, spaces request starts, and holds a shared cooldown after a
 * rate limit so queued siblings do not hit upstream during a known penalty.
 * State lives in memory only. Nothing is shared across clients, processes, or IPs.
 */
export const createScheduler = ({ concurrency, minRequestInterval, maxCooldownWait }: SchedulerOptions) => {
  const queue: Waiter[] = [];
  let active = 0;
  let lastStart = Number.NEGATIVE_INFINITY;
  let cooldownUntil = 0;
  let cooldownStatus: number | undefined;
  // After a penalty only one request runs until it completes without a rate limit.
  let probing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pump = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    while (queue.length) {
      const now = performance.now();
      const cooldown = cooldownUntil - now;
      if (cooldown > maxCooldownWait) {
        const waiter = queue.shift()!;
        waiter.cleanup();
        waiter.reject(
          new NususError("RATE_LIMITED", "Turath rate limit cooldown is active", {
            status: cooldownStatus,
            url: waiter.url,
            retryAfter: Math.ceil(cooldown / 1000),
          }),
        );
        continue;
      }
      if (active >= (probing ? 1 : concurrency)) return;
      const wait = Math.max(cooldown, lastStart + minRequestInterval - now);
      if (wait > 0) {
        timer = setTimeout(pump, Math.min(Math.ceil(wait), MAX_TIMER_MS));
        return;
      }
      const waiter = queue.shift()!;
      waiter.cleanup();
      active += 1;
      lastStart = now;
      waiter.start();
    }
  };

  const acquire = (url: string, signal: AbortSignal | undefined): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(aborted(url, signal));
        return;
      }
      const onAbort = () => {
        const index = queue.indexOf(waiter);
        if (index === -1) return;
        queue.splice(index, 1);
        waiter.cleanup();
        reject(aborted(url, signal!));
        pump();
      };
      const waiter: Waiter = {
        url,
        start: resolve,
        reject,
        cleanup: () => signal?.removeEventListener("abort", onAbort),
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      queue.push(waiter);
      pump();
    });

  /** Runs `attempt` inside a scheduler slot. The slot is always released. */
  const run = async <T>(
    url: string,
    signal: AbortSignal | undefined,
    attempt: (penalize: Penalize) => Promise<T>,
  ): Promise<T> => {
    await acquire(url, signal);
    const wasProbe = probing;
    let penalized = false;
    let succeeded = false;
    try {
      const result = await attempt((ms, status) => {
        penalized = true;
        probing = true;
        const until = performance.now() + Math.max(0, ms);
        if (until >= cooldownUntil) {
          cooldownUntil = until;
          cooldownStatus = status;
        }
      });
      succeeded = true;
      return result;
    } finally {
      active -= 1;
      if (wasProbe && succeeded && !penalized) probing = false;
      if (succeeded) {
        pump();
      } else if (queue.length && timer === undefined) {
        // Let callers observe the failure and cancel queued siblings before granting another slot.
        timer = setTimeout(pump, 0);
      }
    }
  };

  return { run };
};
