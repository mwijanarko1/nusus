import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

const root = path.resolve(import.meta.dir, "..");
const sdkManifest: { version: string } = await Bun.file(path.join(root, "package.json")).json();
const mcpManifest: { version: string; dependencies: { nusus: string } } = await Bun.file(path.join(root, "mcp", "package.json")).json();
let consumer: string;
let sdkPackage: { version: string; files: string[] };
let mcpPackage: { version: string; dependencies: { nusus: string } };

const command = (cwd: string, executable: string, args: string[]): Promise<string> => new Promise((resolve, reject) => {
  const child = spawn(executable, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  const timer = setTimeout(() => { child.kill("SIGKILL"); }, 90_000);
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.on("error", (error) => { clearTimeout(timer); reject(error); });
  child.on("close", (code) => {
    clearTimeout(timer);
    if (code !== 0) reject(new Error(`${executable} ${args.join(" ")} exited ${code}:\n${stdout}\n${stderr}`));
    else resolve(stdout);
  });
});

beforeAll(async () => {
  consumer = await mkdtemp(path.join(tmpdir(), "nusus-packed-release-"));
  const artifactDir = process.env.NUSUS_PACKAGE_ARTIFACT_DIR;
  let sdkPath: string;
  let mcpPath: string;
  if (artifactDir) {
    sdkPath = path.resolve(root, artifactDir, `nusus-${sdkManifest.version}.tgz`);
    mcpPath = path.resolve(root, artifactDir, `nusus-mcp-${mcpManifest.version}.tgz`);
  } else {
    const sdkOutput = await command(root, "npm", ["pack", "--json", "--pack-destination", consumer]);
    const sdk = JSON.parse(sdkOutput.slice(sdkOutput.indexOf("[")))[0];
    const mcpOutput = await command(path.join(root, "mcp"), "npm", ["pack", "--json", "--pack-destination", consumer]);
    const mcp = JSON.parse(mcpOutput.slice(mcpOutput.indexOf("[")))[0];
    sdkPath = path.join(consumer, sdk.filename);
    mcpPath = path.join(consumer, mcp.filename);
  }
  await writeFile(path.join(consumer, "package.json"), JSON.stringify({ name: "nusus-release-consumer", private: true, type: "module" }));
  await command(consumer, "npm", [
    "install", "--no-save", "--package-lock=false", "--ignore-scripts", "--no-audit", "--no-fund",
    "--prefer-offline", "--fetch-timeout=15000", "--fetch-retries=0",
    sdkPath, mcpPath,
  ]);
  sdkPackage = JSON.parse(await readFile(path.join(consumer, "node_modules/nusus/package.json"), "utf8"));
  mcpPackage = JSON.parse(await readFile(path.join(consumer, "node_modules/nusus-mcp/package.json"), "utf8"));
}, 180_000);

afterAll(async () => {
  if (consumer) await rm(consumer, { recursive: true, force: true });
});

test("packed SDK includes the reusable skill and changelog, not private release artifacts", async () => {
  const skill = await readFile(path.join(consumer, "node_modules/nusus/docs/turath-research-SKILL.md"), "utf8");
  expect(skill).toContain("RATE_LIMITED");
  expect(skill).toContain("maxRetries");
  expect(await readFile(path.join(consumer, "node_modules/nusus/CHANGELOG.md"), "utf8")).toContain("nusus 0.8.0");
  const packed = await command(consumer, "npm", ["pack", "--ignore-scripts", "--dry-run", "--json", "./node_modules/nusus"]);
  const files: { path: string }[] = JSON.parse(packed)[0].files;
  expect(files.some((file) => /(?:^|\/)(?:\.pstack|\.cache|worker|tests|plugins|node_modules)(?:\/|$)/.test(file.path))).toBe(false);
});

test("packed SDK and CLI expose the approved version and request-policy flags under Node", async () => {
  expect(sdkPackage.version).toBe(sdkManifest.version);
  const entry = path.join(consumer, "node_modules/nusus/scripts/search.mjs");
  expect((await command(consumer, "node", [entry, "--version"])).trim()).toBe(sdkManifest.version);
  const help = await command(consumer, "node", [entry, "--help"]);
  for (const flag of ["--retry", "--retry-delay", "--max-retry-delay", "--concurrency", "--min-request-interval"]) {
    expect(help).toContain(flag);
  }
  const result = await command(consumer, "node", [entry, "find-books", "الأربعون", "--limit", "1"]);
  expect(result).toContain('"type":"book"');
  const imported = await command(consumer, "node", ["--input-type=module", "-e", 'import { createTurathClient } from "nusus/turath"; import { NususError } from "nusus"; const client = createTurathClient({ concurrency: 1, maxRetries: 1 }); console.log(JSON.stringify({ count: client.findBooks("الأربعون").length, error: new NususError("RATE_LIMITED", "test").code }));']);
  expect(JSON.parse(imported).count).toBeGreaterThan(0);
  expect(JSON.parse(imported).error).toBe("RATE_LIMITED");
});

type RpcResult = {
  serverInfo?: { version: string };
  tools?: { name: string }[];
  content?: { type: string; text: string }[];
  isError?: boolean;
};
type RpcParameters =
  | { protocolVersion: string; capabilities: Record<string, never>; clientInfo: { name: string; version: string } }
  | { name: string; arguments: { query: string } }
  | Record<string, never>;

test("packed MCP runs under Node, exposes twelve tools and uses the corrected SDK", async () => {
  expect(mcpPackage.version).toBe(mcpManifest.version);
  expect(mcpPackage.dependencies.nusus).toBe(mcpManifest.dependencies.nusus);
  const upstream = Bun.serve({
    port: 0,
    fetch: () => Response.json({ data: [], count: 0, error: "rate_limit_exceeded" }),
  });
  const child = spawn("node", [path.join(consumer, "node_modules/nusus-mcp/dist/index.js")], {
    cwd: consumer,
    env: { ...process.env, NUSUS_TURATH_BASE_URL: upstream.url.href },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const pending = new Map<number, { resolve: (result: RpcResult) => void; reject: (error: Error) => void }>();
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    const message = JSON.parse(line);
    const call = pending.get(message.id);
    if (!call) return;
    pending.delete(message.id);
    if (message.error) call.reject(new Error(JSON.stringify(message.error)));
    else call.resolve(message.result);
  });
  child.on("error", (error) => { for (const call of pending.values()) call.reject(error); });
  child.on("close", (code) => {
    for (const call of pending.values()) call.reject(new Error(`MCP closed ${code}: ${stderr}`));
  });
  let id = 0;
  const request = (method: string, params: RpcParameters): Promise<RpcResult> => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
  try {
    const init = await request("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "packed-release-check", version: "1.0.0" } });
    expect(init.serverInfo?.version).toBe(mcpManifest.version);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    const tools = await request("tools/list", {});
    expect(tools.tools?.map((tool) => tool.name).sort()).toEqual([
      "catalog_info", "find_authors", "find_books", "find_toc", "get_author", "get_book",
      "get_context", "get_page", "get_pages", "list_categories", "retrieve", "search",
    ]);
    const result = await request("tools/call", { name: "search", arguments: { query: "كتاب" } });
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content?.[0]?.text ?? "{}").code).toBe("RATE_LIMITED");
  } finally {
    child.stdin.end();
    child.kill();
    lines.close();
    upstream.stop(true);
  }
}, 30_000);
