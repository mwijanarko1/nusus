import { NususError } from "./errors.js";
import { createScheduler } from "./scheduler.js";
import { toJsonValue, type JsonInput, type JsonRecord, type JsonValue } from "./turath/json.js";

export type FetchLike = typeof fetch;

export type TransportOptions = {
  baseUrl?: string;
  fetch?: FetchLike;
  /** Per-attempt request timeout in ms (default 10000, 0 disables). Queue and retry waits are not counted. */
  timeout?: number;
  /** Maximum simultaneous requests per client (positive integer, default 6). */
  concurrency?: number;
  /** Minimum ms between request starts per client (default 0, no pacing). */
  minRequestInterval?: number;
  /** Retries after the first attempt, for RATE_LIMITED only (non-negative integer, default 0). */
  maxRetries?: number;
  /** Minimum wait in ms before a retry; also the base of the backoff when Retry-After is absent (default 1000). */
  retryDelay?: number;
  /** Longest wait in ms the client accepts before a retry (default 30000). A longer penalty fails instead of waiting. */
  maxRetryDelay?: number;
};

type FetchInput = FetchLike | string | number | boolean | bigint | symbol | null | undefined;

const isFunction = (value: FetchInput): value is FetchLike => typeof value === "function";
const isNumber = (value: JsonInput): value is number => typeof value === "number";
const isString = (value: JsonValue): value is string => typeof value === "string";
const isRecord = (value: JsonValue): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const retryAfterSeconds = (value: string | null): number | undefined => {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - Date.now()) / 1000));
};

const RATE_LIMIT_ERROR = "rate_limit_exceeded";

const nonNegative = (value: number, name: string): number => {
  if (!isNumber(value) || !Number.isFinite(value) || value < 0) {
    throw new NususError("INVALID_ARGUMENT", `${name} must be a non-negative number`);
  }
  return value;
};

const integerAtLeast = (value: number, name: string, minimum: number): number => {
  if (!isNumber(value) || !Number.isSafeInteger(value) || value < minimum) {
    throw new NususError("INVALID_ARGUMENT", `${name} must be a safe integer of at least ${minimum}`);
  }
  return value;
};

/** Describes a non-empty `error` field in a successful HTTP response body. */
const envelopeError = (body: JsonValue): string | undefined => {
  if (!isRecord(body)) return undefined;
  const error = body.error;
  if (error === undefined || error === null || error === false || error === "") return undefined;
  if (isString(error)) return error.trim() || undefined;
  if (Array.isArray(error) ? error.length === 0 : isRecord(error) && Object.keys(error).length === 0) {
    return undefined;
  }
  return JSON.stringify(error);
};

export const createTransport = ({
  baseUrl = "https://api.turath.io/",
  fetch: fetcher = globalThis.fetch,
  timeout = 10_000,
  concurrency = 6,
  minRequestInterval = 0,
  maxRetries = 0,
  retryDelay = 1_000,
  maxRetryDelay = 30_000,
}: TransportOptions = {}) => {
  if (!isFunction(fetcher)) {
    throw new NususError("INVALID_ARGUMENT", "A fetch implementation is required");
  }
  if (!Number.isFinite(timeout) || timeout < 0) {
    throw new NususError("INVALID_ARGUMENT", "timeout must be a non-negative number");
  }
  integerAtLeast(concurrency, "concurrency", 1);
  nonNegative(minRequestInterval, "minRequestInterval");
  integerAtLeast(maxRetries, "maxRetries", 0);
  nonNegative(retryDelay, "retryDelay");
  nonNegative(maxRetryDelay, "maxRetryDelay");

  const scheduler = createScheduler({ concurrency, minRequestInterval, maxCooldownWait: maxRetryDelay });

  /** Wait in ms that Turath requires before the next request after this rate limit. */
  const requiredDelay = (error: NususError, retries: number): number =>
    error.retryAfter !== undefined
      ? Math.max(Math.ceil(error.retryAfter * 1000), Math.min(retryDelay, maxRetryDelay))
      : Math.min(retryDelay * 2 ** Math.min(retries, 30), maxRetryDelay);

  const attempt = async (
    url: URL,
    retries: number,
    signal: AbortSignal | undefined,
  ): Promise<JsonValue> =>
    scheduler.run(url.href, signal, async (penalize) => {
      try {
        return await send(url, signal);
      } catch (error) {
        if (error instanceof NususError && error.code === "RATE_LIMITED") {
          penalize(requiredDelay(error, retries), error.status);
        }
        throw error;
      }
    });

  const send = async (url: URL, signal: AbortSignal | undefined): Promise<JsonValue> => {
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    const timer = timeout ? setTimeout(() => controller.abort(new Error("Request timed out")), timeout) : undefined;

    try {
      if (controller.signal.aborted) throw controller.signal.reason;
      const response = await fetcher(url, {
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      const retryAfter = retryAfterSeconds(response.headers.get("retry-after"));
      if (!response.ok) {
        const code = response.status === 404 ? "NOT_FOUND" : response.status === 429 ? "RATE_LIMITED" : "HTTP_ERROR";
        throw new NususError(code, `Turath request failed with HTTP ${response.status}`, {
          status: response.status,
          url: url.href,
          retryAfter,
        });
      }
      let parsed: JsonInput;
      try {
        parsed = await response.json();
      } catch (cause) {
        throw new NususError("INVALID_RESPONSE", "Turath returned invalid JSON", { url: url.href, cause });
      }
      let body: JsonValue;
      try {
        body = toJsonValue(parsed);
      } catch (cause) {
        if (cause instanceof NususError) throw cause;
        throw new NususError("INVALID_RESPONSE", "Turath returned invalid JSON", { url: url.href, cause });
      }
      const envelope = envelopeError(body);
      if (envelope !== undefined) {
        if (envelope.toLowerCase() === RATE_LIMIT_ERROR) {
          throw new NususError("RATE_LIMITED", "Turath rate limited the request (error: rate_limit_exceeded)", {
            status: response.status,
            url: url.href,
            retryAfter,
          });
        }
        throw new NususError("INVALID_RESPONSE", `Turath returned an error: ${envelope.slice(0, 200)}`, {
          status: response.status,
          url: url.href,
        });
      }
      return body;
    } catch (cause) {
      if (controller.signal.aborted) {
        throw new NususError("ABORTED", signal?.aborted ? "Request aborted" : "Request timed out", {
          url: url.href,
          cause,
        });
      }
      if (cause instanceof NususError) throw cause;
      throw new NususError("HTTP_ERROR", "Turath request failed", { url: url.href, cause });
    } finally {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  };

  return async (path: string, params: Record<string, string | number | undefined>, signal?: AbortSignal): Promise<JsonValue> => {
    const url = new URL(path, baseUrl);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    for (let retries = 0; ; retries += 1) {
      try {
        return await attempt(url, retries, signal);
      } catch (error) {
        if (
          !(error instanceof NususError) ||
          error.code !== "RATE_LIMITED" ||
          retries >= maxRetries ||
          requiredDelay(error, retries) > maxRetryDelay
        ) {
          throw error;
        }
        // The shared cooldown set by `attempt` makes the next scheduler slot wait.
      }
    }
  };
};
