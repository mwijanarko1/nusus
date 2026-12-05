import { expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { createTurathClient } from "../src/turath/client.js";

const root = path.resolve(import.meta.dir, "..");
const cli = path.join(root, "scripts/search.mjs");
const build = spawnSync("bun", ["run", "build"], { cwd: root, encoding: "utf8" });
if (build.status !== 0) throw new Error(`Build failed: ${build.stdout}\n${build.stderr}`);

const page = await Bun.file(path.join(import.meta.dir, "fixtures/page-147927-5.json")).json();
const search = await Bun.file(path.join(import.meta.dir, "fixtures/search-book-147927.json")).json();
const limited = (status = 429, delay = "0") => Response.json(
  { data: [], count: 0, error: "rate_limit_exceeded" },
  { status, headers: { "retry-after": delay } },
);
const success = () => Response.json({ count: 1, data: search.data.slice(0, 1) });

type CliResult = { code: number; stdout: string; stderr: string };
const run = (baseUrl: string, args: string[]): Promise<CliResult> => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [cli, ...args], {
    cwd: root,
    env: { ...process.env, NUSUS_TURATH_BASE_URL: baseUrl },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.on("error", reject);
  child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
});

type Handler = (request: Request) => Response | Promise<Response>;
const withServer = async (handler: Handler, check: (baseUrl: string) => Promise<void>) => {
  const server = Bun.serve({ port: 0, fetch: handler });
  try { await check(server.url.href); } finally { server.stop(true); }
};

test("CLI defaults to one attempt and preserves the cooldown contract", async () => {
  let attempts = 0;
  await withServer(() => { attempts++; return limited(429, "1136"); }, async (baseUrl) => {
    const result = await run(baseUrl, ["search", "كتاب"]);
    expect(result.code).toBe(3);
    expect(result.stdout).toBe("");
    expect(JSON.parse(result.stderr).error).toMatchObject({ code: "RATE_LIMITED", status: 429, retryAfter: 1136 });
    expect(attempts).toBe(1);
  });
});

test("CLI does not mistake an HTTP 200 rate-limit body for zero search hits", async () => {
  await withServer(() => limited(200, "9"), async (baseUrl) => {
    const result = await run(baseUrl, ["search", "كتاب"]);
    expect(result.code).toBe(3);
    expect(result.stdout).toBe("");
    expect(JSON.parse(result.stderr).error).toMatchObject({ code: "RATE_LIMITED", retryAfter: 9 });
  });
});

test("CLI rejects other upstream error envelopes instead of reporting zero hits", async () => {
  await withServer(() => Response.json({ data: [], count: 0, error: "service_unavailable" }), async (baseUrl) => {
    const result = await run(baseUrl, ["search", "كتاب"]);
    expect(result.code).toBe(3);
    expect(result.stdout).toBe("");
    expect(JSON.parse(result.stderr).error.code).toBe("INVALID_RESPONSE");
  });
});

test("CLI opt-in retry recovers from a rate limit", async () => {
  let attempts = 0;
  await withServer(() => ++attempts === 1 ? limited() : success(), async (baseUrl) => {
    const result = await run(baseUrl, ["search", "كتاب", "--retry", "1", "--retry-delay", "0"]);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain('"totalMatches":1');
    expect(attempts).toBe(2);
  });
});

test("CLI retry never runs before Retry-After even with a shorter retry delay", async () => {
  const starts: number[] = [];
  await withServer(() => {
    starts.push(Date.now());
    return starts.length === 1 ? limited(429, "1") : success();
  }, async (baseUrl) => {
    const result = await run(baseUrl, ["search", "كتاب", "--retry", "1", "--retry-delay", "0"]);
    expect(result.code).toBe(0);
    expect(starts.length).toBe(2);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(990);
  });
});

test("CLI fails rather than retrying early when the cooldown exceeds the wait cap", async () => {
  let attempts = 0;
  await withServer(() => { attempts++; return limited(429, "1136"); }, async (baseUrl) => {
    const result = await run(baseUrl, ["search", "كتاب", "--retry", "1", "--max-retry-delay", "50"]);
    expect(result.code).toBe(3);
    expect(JSON.parse(result.stderr).error).toMatchObject({ code: "RATE_LIMITED", retryAfter: 1136 });
    expect(attempts).toBe(1);
  });
});

test("CLI stops after the configured retry count", async () => {
  let attempts = 0;
  await withServer(() => { attempts++; return limited(); }, async (baseUrl) => {
    const result = await run(baseUrl, ["search", "كتاب", "--retry", "2", "--retry-delay", "0"]);
    expect(result.code).toBe(3);
    expect(JSON.parse(result.stderr).error.code).toBe("RATE_LIMITED");
    expect(attempts).toBe(3);
  });
});

test("CLI accepts an explicit wait cap large enough for a twenty-minute cooldown", async () => {
  let attempts = 0;
  await withServer(() => ++attempts === 1 ? limited() : success(), async (baseUrl) => {
    const result = await run(baseUrl, ["search", "كتاب", "--retry", "1", "--retry-delay", "0", "--max-retry-delay", "1200000"]);
    expect(result.code).toBe(0);
    expect(attempts).toBe(2);
  });
});

test("CLI does not retry unrelated HTTP failures", async () => {
  let attempts = 0;
  await withServer(() => { attempts++; return new Response("unavailable", { status: 503 }); }, async (baseUrl) => {
    const result = await run(baseUrl, ["search", "كتاب", "--retry", "2", "--retry-delay", "0"]);
    expect(result.code).toBe(3);
    expect(JSON.parse(result.stderr).error.code).toBe("HTTP_ERROR");
    expect(attempts).toBe(1);
  });
});

test("CLI text mode includes a readable cooldown while keeping stderr JSON", async () => {
  await withServer(() => limited(429, "1136"), async (baseUrl) => {
    const result = await run(baseUrl, ["search", "كتاب", "--format", "text"]);
    expect(result.code).toBe(3);
    expect(JSON.parse(result.stderr).error.message).toMatch(/retry after 1136 seconds/i);
  });
});

test("CLI rejects invalid request-policy flags", async () => {
  await withServer(success, async (baseUrl) => {
    for (const flags of [["--retry", "-1"], ["--concurrency", "0"], ["--retry-delay", "-1"]]) {
      const result = await run(baseUrl, ["search", "كتاب", ...flags]);
      expect(result.code).toBe(1);
    }
  });
});

test("SDK shares the concurrency cap across page, context and retrieval requests", async () => {
  let active = 0;
  let peak = 0;
  let requests = 0;
  await withServer(async (request) => {
    requests++;
    peak = Math.max(peak, ++active);
    await Bun.sleep(20);
    active--;
    if (new URL(request.url).pathname === "/search") return success();
    const body = structuredClone(page);
    const meta = JSON.parse(body.meta);
    meta.page_id = Number(new URL(request.url).searchParams.get("pg"));
    body.meta = JSON.stringify(meta);
    return Response.json(body);
  }, async (baseUrl) => {
    const client = createTurathClient({ baseUrl, concurrency: 1 });
    const center = await client.getPage(147927, 5);
    const result = await Promise.all([
      client.getPages(147927, { from: 1, to: 3 }),
      client.getContext(center, { pagesBefore: 1, pagesAfter: 1 }),
      client.retrieve("كتاب", { maxPassages: 1, pagesBefore: 1, pagesAfter: 1 }),
    ]);
    expect(result[0].length).toBe(3);
    expect(result[1].text.length).toBeGreaterThan(0);
    expect(result[2].passages.length).toBe(1);
    expect(requests).toBeGreaterThan(6);
    expect(peak).toBe(1);
  });
});

test("SDK spaces all request starts when pacing is configured", async () => {
  const starts: number[] = [];
  await withServer(() => { starts.push(Date.now()); return success(); }, async (baseUrl) => {
    const client = createTurathClient({ baseUrl, concurrency: 3, minRequestInterval: 50 });
    await Promise.all([client.search("كتاب"), client.search("كتاب"), client.search("كتاب")]);
    expect(starts.length).toBe(3);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(45);
    expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(45);
  });
});

test("SDK cancels a retry wait without another network attempt", async () => {
  let attempts = 0;
  const controller = new AbortController();
  await withServer(() => {
    attempts++;
    setTimeout(() => controller.abort(), 30);
    return limited(429, "1");
  }, async (baseUrl) => {
    const client = createTurathClient({ baseUrl, maxRetries: 1 });
    await expect(client.search("كتاب", { signal: controller.signal })).rejects.toMatchObject({ code: "ABORTED" });
    expect(attempts).toBe(1);
  });
});

test("SDK aborts queued work without leaking a slot or sending the cancelled request", async () => {
  let requests = 0;
  let firstStarted: (() => void) | undefined;
  const started = new Promise<void>((resolve) => { firstStarted = resolve; });
  await withServer(async () => {
    requests++;
    firstStarted?.();
    await Bun.sleep(50);
    return success();
  }, async (baseUrl) => {
    const client = createTurathClient({ baseUrl, concurrency: 1 });
    const first = client.search("كتاب");
    await started;
    const controller = new AbortController();
    const queued = client.search("كتاب", { signal: controller.signal });
    controller.abort();
    await expect(queued).rejects.toMatchObject({ code: "ABORTED" });
    await first;
    await client.search("كتاب");
    expect(requests).toBe(2);
  });
});

test("SDK honors HTTP-date Retry-After", async () => {
  const starts: number[] = [];
  const deadline = Math.ceil(Date.now() / 1000) * 1000 + 1000;
  await withServer(() => {
    starts.push(Date.now());
    return starts.length === 1 ? limited(429, new Date(deadline).toUTCString()) : success();
  }, async (baseUrl) => {
    const client = createTurathClient({ baseUrl, maxRetries: 1, retryDelay: 0 });
    await client.search("كتاب");
    expect(starts.length).toBe(2);
    expect(starts[1]!).toBeGreaterThanOrEqual(deadline);
  });
});

test("SDK uses capped exponential backoff when Retry-After is absent", async () => {
  const starts: number[] = [];
  await withServer(() => {
    starts.push(Date.now());
    return starts.length < 4
      ? Response.json({ error: "rate_limit_exceeded" }, { status: 429 })
      : success();
  }, async (baseUrl) => {
    const client = createTurathClient({ baseUrl, maxRetries: 3, retryDelay: 30, maxRetryDelay: 50 });
    await client.search("كتاب");
    expect(starts.length).toBe(4);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(28);
    expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(48);
    expect(starts[3]! - starts[2]!).toBeGreaterThanOrEqual(48);
  });
});

test("SDK releases only one probe after a shared cooldown", async () => {
  let requests = 0;
  let probeActive = false;
  let overlappingProbe = false;
  await withServer(async () => {
    requests++;
    if (requests === 1) return limited(429, "0.03");
    if (probeActive) overlappingProbe = true;
    if (requests === 2) {
      probeActive = true;
      await Bun.sleep(40);
      probeActive = false;
    }
    return success();
  }, async (baseUrl) => {
    const client = createTurathClient({ baseUrl, retryDelay: 0, concurrency: 4 });
    // Establish the shared cooldown before launching sibling calls.
    await expect(client.search("كتاب")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await Promise.all([client.search("كتاب"), client.search("كتاب"), client.search("كتاب")]);
    expect(overlappingProbe).toBe(false);
  });
});

test("SDK getPages stops queued siblings after the first failure", async () => {
  let requests = 0;
  await withServer(() => {
    requests++;
    return new Response("failed", { status: 503 });
  }, async (baseUrl) => {
    const client = createTurathClient({ baseUrl, concurrency: 1 });
    await expect(client.getPages(147927, { from: 1, to: 8 })).rejects.toMatchObject({ code: "HTTP_ERROR" });
    await Bun.sleep(30);
    expect(requests).toBe(1);
  });
});

test("SDK reports timeout as ABORTED while reading a slow JSON body", async () => {
  await withServer(() => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode("{")); },
  }), { headers: { "content-type": "application/json" } }), async (baseUrl) => {
    const client = createTurathClient({ baseUrl, timeout: 30, maxRetries: 1 });
    await expect(client.search("كتاب")).rejects.toMatchObject({ code: "ABORTED" });
  });
});
