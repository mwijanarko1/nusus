# Coordinated npm release

`nusus 0.9.0` and `nusus-mcp 0.4.0` were published on 2026-12-27. MCP requires `nusus ^0.9.0`. The plugin is independently versioned at 0.2.0. npm publication, hosted deployment, and plugin submission are separate steps.

The previous releases, `nusus 0.8.2` and `nusus-mcp 0.3.2`, were published on 2026-12-19. Their npm registry tarballs matched the tested artifacts.

## Local verification

Use Node.js 20+ and Bun. Build the SDK tarball first, install it as the MCP development dependency without saving it, and then build the MCP tarball. CI follows the same order.

```bash
bun install --frozen-lockfile
release_dir="$PWD/.cache/release"
mkdir -p "$release_dir"
sdk_version=$(node -p 'require("./package.json").version')
npm pack --pack-destination "$release_dir"
(
  cd mcp
  npm install --no-save --package-lock=false --ignore-scripts --no-audit --no-fund "$release_dir/nusus-$sdk_version.tgz"
  npm pack --pack-destination "$release_dir"
)

NUSUS_PACKAGE_ARTIFACT_DIR="$release_dir" bun run test
bun run lint
bun run typecheck

(
  cd mcp
  bun test tests/server.test.ts
  bun run typecheck
)
```

The reusable research skill and changelog must ship in the SDK tarball. Tarballs must not include `.pstack`, `.cache`, tests, Worker source, plugin submission notes, credentials or local tarball dependencies. Verify both package manifests and the MCP handshake version. Use `npm pack --json` or `npm pack --dry-run --json` to inspect contents; both package `prepack` scripts build their own `dist` output.

Root package E2E runs the Node CLI and SDK exports and tests the packed MCP against a local HTTP upstream. It checks that an HTTP 200 rate-limit envelope is a tool error rather than empty results. The MCP suite also checks legacy/modern stdio and streamable HTTP. A skipped live Turath test is not a live-production pass; do not deliberately trigger a ban for release verification.

For already exported candidates in `.cache/release/`, run `NUSUS_PACKAGE_ARTIFACT_DIR=.cache/release bun run test:package`. This test-only override installs those exact tarballs instead of packing again. It verifies the exported release artifacts without publishing them.

Validate both research skills with the skill validator. The general copy is `docs/turath-research-SKILL.md`, installed as `turath-research/SKILL.md`. The plugin draft uses `plugins/nusus/skills/turath-research/SKILL.md`. Check the actual twelve-tool list, cooldown guidance, internal page semantics and the absence of any automatic Shamela fallback claim.

## Unpublished SDK and the age gate

Before publishing an SDK, do not expect its new version to resolve from the registry. After publication, Bun's global `minimumReleaseAge = 604800` can still reject an SDK less than seven days old. Do not disable the gate for application dependency verification.

Use the local SDK tarball for development, CI, and same-day verification. The release manifest keeps the registry range `nusus ^0.9.0`. Refresh `mcp/bun.lock` with `bun install` after the new SDK is available under the age policy. Use the local tarball setup until the lock is refreshed. The npm tarball excludes the lock and any local dependency override.

A user-approved CLI update is separate from dependency verification. Confirm which installation supplies `nusus` before updating it.

## Publication gate

Publication requires explicit approval. Before it, confirm the intended npm account, package ownership, effective Git identity if committing, clean artifact contents and the checks above. Inspect npm credentials through `npm whoami`, never by printing configuration tokens. Any commit, push or deployment also needs its own approval.

Once approved, publish the verified root SDK tarball first. Confirm its registry version and integrity, then verify and publish the MCP tarball. Refresh the development lock to the new registry SDK when it meets the age policy. Do not skip the local SDK check merely because npm now resolves the version.

Only after confirmed publication should changelog entries acquire a publication date or be marked released. No release date is inferred from a manifest bump or pack success.

## Future MCP deployment and plugin

Nusus does not provide a hosted MCP endpoint. Publishing npm does not deploy the Cloudflare Worker. If a future deployment is approved, verify the endpoint and its actual server version and tool list, then update the draft plugin URLs before submission.

Build the plugin upload artifact with `bun run plugin:package`. Verify `plugin.json`, `mcp.json`, `skills/turath-research/SKILL.md` and `assets/icon.png` at the zip root and exclude `.DS_Store`. Use the generated `.cache/plugin/nusus-plugin-0.2.0.zip`, not a stale root `plugins.zip`. Follow [the submission checklist](openai-plugin-submission.md); upload and directory acceptance are not established by local packaging.
