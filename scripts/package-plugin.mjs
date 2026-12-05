#!/usr/bin/env bun
/**
 * Build the upload zip for platform.openai.com/plugins.
 *
 *   bun scripts/package-plugin.mjs
 *
 * The zip root is the plugin root (plugin.json, skills/, assets/), never plugins/ or
 * the repo. Writes .cache/plugin/nusus-plugin-<version>.zip.
 */
import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pluginDir = resolve(root, "plugins/nusus");
const outDir = resolve(root, ".cache/plugin");
const stageDir = resolve(outDir, "stage");

const manifest = JSON.parse(await readFile(resolve(pluginDir, "plugin.json"), "utf8"));
await rm(outDir, { recursive: true, force: true });
await mkdir(stageDir, { recursive: true });
await cp(pluginDir, stageDir, {
  recursive: true,
  filter: (src) => !src.endsWith(".DS_Store"),
});
const zipPath = resolve(outDir, `${manifest.name}-plugin-${manifest.version}.zip`);
// -X drops macOS extended attributes; zipping "." from the stage keeps files at the zip root.
const result = spawnSync("zip", ["-r", "-X", zipPath, "."], { cwd: stageDir, stdio: "inherit" });
if (result.status !== 0) throw new Error(`zip exited with status ${result.status}`);

console.log(zipPath);
