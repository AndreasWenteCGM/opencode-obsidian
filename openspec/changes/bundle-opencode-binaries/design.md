## Context

`obsidian-opencode` is an Obsidian plugin (desktop only) that spawns a local `opencode serve` process and embeds its web UI in an iframe. Today the plugin assumes the user has installed `opencode` separately — either on PATH or via an explicit path setting. The Obsidian community plugin store delivers only `main.js`, `manifest.json`, and `styles.css`, which makes it impossible to ship a native binary through the standard install flow.

We do already publish GitHub Releases via `.github/workflows/release.yml`. That gives us a side channel: we can produce additional release artifacts that are *not* the standard plugin payload — namely, ZIPs that contain the plugin files plus the matching `opencode` binary plus a default config template. Users extract such a ZIP into `<vault>/.obsidian/plugins/`, which is a fully writable directory that the plugin can also read at runtime via `this.manifest.dir`.

Constraints:
- Desktop-only is fine; the code already gates Node `child_process` usage to desktop.
- macOS quarantine is avoided when binaries are extracted via the system `unzip` (CLI), not browser-downloaded — so no `xattr -d` step is needed for the xcopy install.
- We must not break existing users who already have `opencode` installed system-wide.
- Secrets (provider API keys) cannot be committed; Obsidian's `data.json` is the only secret store available to the plugin and is unencrypted at rest.

Stakeholders: end users (xcopy install path), existing power users (must stay unaffected), maintainers (release workflow simplicity).

## Goals / Non-Goals

**Goals:**
- One-step install: extract a platform ZIP into the plugins folder, enable the plugin, paste an API key, done.
- A single source of truth (`BUNDLED_OPENCODE_VERSION`) drives both the binary the user gets and the version label shown in settings.
- Bundled provider/model defaults apply automatically when running the bundled binary, without redirecting `HOME`/`XDG_*` or disabling normal opencode discovery.
- Existing system-opencode users see no behavior change unless they explicitly opt in to bundled mode.
- A user can opt in/out independently along two axes: (a) which binary to run, (b) whether the bundled config is injected.

**Non-Goals:**
- Linux xcopy bundle (deferred; Linux works fine via PATH today).
- Auto-update / version-pinning UI — bundled version is fixed at release time.
- Code-signing / notarization of bundled binaries — we rely on upstream `sst/opencode` signed binaries, and the CLI-extraction path avoids quarantine.
- Download-on-first-run for community-store-installed users — Obsidian community store cannot deliver our binary, and we do not want a runtime download fallback.
- Multi-provider templates — exactly one provider/model per template, by design.
- Encrypting the API key on disk — same trust model as every other Obsidian plugin setting.

## Decisions

### D1: Xcopy ZIP, not runtime download

**Choice:** Ship two pre-built ZIPs (`opencode-obsidian-macos-v<version>.zip`, `opencode-obsidian-windows-v<version>.zip`) as additional GitHub Release assets. The plugin never downloads anything at runtime.

**Rationale:** Removes any runtime network dependency, sidesteps macOS quarantine entirely (CLI-extracted binaries do not get the `com.apple.quarantine` xattr), and keeps the plugin's own startup path simple. Users have already accepted "manual install" as a tradeoff by going to Releases.

**Alternatives considered:**
- *Download-on-first-run from the community-store install*: introduces network failure modes, certificate pinning concerns, and would need quarantine handling on macOS. Rejected.
- *Submit binaries to the community plugin store*: not supported by Obsidian's distribution model.

### D2: Binary location inside the plugin folder, arch-suffixed filenames

**Choice:** `<pluginDir>/bin/opencode-<arch>[.exe]`, where `<arch>` is `arm64` or `x64` driven by `process.arch`. The plugin folder is resolved from `(this.app.vault.adapter as FileSystemAdapter).getBasePath()` joined with `this.manifest.dir`.

**Rationale:** Keeps everything self-contained in the plugin folder. Arch suffix means we ship both arm64 and x64 in each platform ZIP and pick at runtime — no install-time choice required, and Apple Silicon vs Intel Macs both work from the same artifact.

**Alternatives considered:**
- *One ZIP per arch*: doubles the artifact count, and users would need to know their CPU. Rejected.
- *Putting the binary outside the plugin folder (e.g., in vault root)*: pollutes the vault and complicates uninstall. Rejected.

### D3: Resolution order — `preferBundledBinary` is the supreme switch

**Choice:** `preferBundledBinary` outranks every other input. Its precise effect:

- When `preferBundledBinary === true`:
  1. The bundled binary at `<pluginDir>/bin/opencode-<arch>[.exe]` if it exists — **chosen even when the user has an explicit absolute `opencodePath` set**.
  2. Explicit absolute `opencodePath` if it exists (fallback when no bundled binary is present).
  3. System search by basename (fallback when neither of the above match).
  4. Configured value as-is so `spawn` produces the natural error.
- When `preferBundledBinary === false`:
  1. Explicit absolute `opencodePath` if it exists.
  2. System search by basename.
  3. Configured value as-is so `spawn` produces the natural error.
  - **The bundled binary is never returned.**

**Rationale:** A toggle named "Prefer bundled binary" has to actually switch binaries when flipped, otherwise the UI control is a lie. An earlier draft put the explicit absolute path above the toggle so the resolver had an unambiguous "user-said-this-exact-path" channel; in practice the path field accumulates left-over Autodetect results that silently override the toggle. The current rule resolves that conflict by giving the toggle final say:
- Toggle on, bundled present → bundled. Always.
- Toggle on, bundled missing → explicit path → system search. The path field is now an explicit-fallback hint, not an override.
- Toggle off → never bundled. Explicit path / system search / fail. The settings UI warns when this combination yields nothing (see D7).

**System search internals.** The "system search" step itself does two things in order: (a) walk a per-platform list of well-known install directories (`~/.local/bin`, `~/.bun/bin`, `/usr/local/bin`, `/opt/homebrew/bin` on POSIX; `%LOCALAPPDATA%\opencode\bin`, `%USERPROFILE%\.bun\bin`, `%APPDATA%\npm`, `%USERPROFILE%\scoop\shims`, `%ChocolateyInstall%\bin`, `%ProgramFiles%\opencode\[bin]` on Windows) — on Windows each candidate is probed against every extension in `PATHEXT` so Scoop `.cmd` shims and bare `.exe` installs both resolve; (b) fall back to the OS resolver (`which` on POSIX, `where` on Windows) so anything reachable from `PATH` works regardless of how it was installed.

**Alternatives considered:**
- *Explicit absolute path outranks toggle*: original design. Rejected because Autodetect leaves an absolute path in `opencodePath` that silently wins over the toggle, making "Prefer bundled binary = on" a no-op for most users.
- *Bundled as a silent fallback*: kept by an earlier draft. Rejected once we observed it surprising users on Windows where the system-search list misses common install locations.
- *Bundled-first by default*: would silently change the binary for existing users on plugin update. Rejected — too surprising.
- *No explicit toggle, always pick bundled if present*: same problem. Rejected.
- *Auto-clear `opencodePath` when toggle flips on*: data-loss risk; users may have legitimately curated that path for the system-mode fallback. Rejected.

### D4: `isBundled` flag returned from the resolver

**Choice:** `ExecutableResolver.resolve()` returns `{ path, isBundled }`. `isBundled` is true only when the resolved path is the plugin-local `bin/...` file.

**Rationale:** Bundled-mode-specific behavior (config injection) needs to know unambiguously whether the spawned binary came from us. Computing this anywhere else would duplicate the path comparison and risk drift.

### D5: Render runtime config from a template + secrets, inject via `OPENCODE_CONFIG`

**Choice:** Ship `bundle/config/opencode.template.json` (committed, no secrets). At each bundled-mode start, `RuntimeConfigBuilder.build()` reads the template, applies the user's API key (if set) and base URL override (if set), writes `<pluginDir>/runtime/opencode.json` with mode `0600` on POSIX, and returns its absolute path. `ServerManager` sets `OPENCODE_CONFIG=<that path>` in the spawn env.

**Rationale:**
- `OPENCODE_CONFIG` is opencode's documented "force-load this config file" knob. It does **not** disable other discovery (project `opencode.json`, AGENTS.md, `~/.config/opencode`, auth.json, skills, `.opencode/`), which is exactly what we want — power users layering their own config on top still works.
- Keeping the template in the repo (no API key) lets us iterate on provider/model defaults via normal PRs.
- Re-rendering on every start guarantees the runtime file always reflects the current setting; no stale-key risk if the user rotates keys.
- `0600` on POSIX is the standard "user-readable only" stance for tool config files containing secrets.

**Alternatives considered:**
- *Use `OPENCODE_CONFIG_CONTENT` (inline JSON env var)*: would put the API key on the process command line / env and increases the surface for accidental logging. Disk-with-`0600` is more conventional. Rejected.
- *Mutate `~/.config/opencode/config.json`*: invasive, affects other tools, and races with the user's own edits. Rejected.
- *Set `XDG_CONFIG_HOME` / `HOME` to a plugin-private dir*: would cut the user off from skills, auth, and project config. Rejected.

### D6: Single-provider invariant, discovered from the template

**Choice:** The template must contain exactly one key under `provider`. `RuntimeConfigBuilder` discovers the provider id by reading that single key, applies overrides under `provider.<that-id>.options`, and refuses (returns `null`, log a warning) if the template has zero or multiple providers.

**Rationale:** Avoids hard-coding "anthropic" or any specific provider in TypeScript. The maintainer can swap to another provider purely by editing the template.

**Alternatives considered:**
- *Hardcode the provider id*: tight coupling between code and template. Rejected.
- *Walk every provider and inject `apiKey` everywhere*: violates the "ship one default" simplicity goal, and most providers won't share an API key anyway. Rejected.

### D7: Two independent toggles — `preferBundledBinary` and `useBundledConfig`

**Choice:** `preferBundledBinary` controls binary selection (hard switch — see D3); `useBundledConfig` controls whether to write `OPENCODE_CONFIG`. Both default to safe values (`false` and `true` respectively): default users get zero behavior change, xcopy users get the full happy path automatically once they enable `preferBundledBinary`.

The settings UI surfaces a warning when `preferBundledBinary` is off and the configured `opencodePath` is a bare name that the system search cannot resolve. The warning instructs the user to either enable the bundled toggle or configure an explicit absolute path. This compensates for the hard-switch semantics (D3) by making the "no binary available" state visible *before* the user clicks Start.

**Rationale:** A power user might want the bundled binary (for ABI/version determinism) but their own config discovery. Separating the concerns costs almost nothing and avoids hidden coupling.

### D8: Failure modes degrade silently to "stock opencode behavior"

**Choice:** Any failure in the runtime-config pipeline (template missing, JSON parse error, multi-provider template, write error, permission failure) results in *no* `OPENCODE_CONFIG` being set, with a single log line explaining why. The binary still spawns.

**Rationale:** A broken config injection should never prevent opencode from starting; users should always be able to fall back to manual `opencode auth login` and project configs. The log line is enough for diagnosis.

### D9: API key in plugin settings, masked input

**Choice:** API key lives in Obsidian `data.json` like every other plugin setting. Settings UI shows it with a password input. We never deletion-sweep or encrypt it.

**Rationale:** Matches the existing trust model and the way every Obsidian plugin handles credentials. Encryption would require a master password UX that's out of scope. The privacy posture is documented in the settings help text.

### D10: Release workflow does all repackaging on Linux

**Choice:** The Ubuntu runner downloads the four upstream opencode ZIPs, extracts and renames the binaries, builds two folder trees (macOS one with both Mach-O binaries, Windows one with both PE binaries), zips them, and uploads as additional release assets via `softprops/action-gh-release`.

**Rationale:** Single runner, no per-OS matrix, no signing concerns (we don't sign anything; upstream's signature stays on the binary). `chmod +x` on the extracted POSIX binaries is preserved by zip.

**Alternatives considered:**
- *Matrix build on macOS/Windows runners*: unnecessary; we're not compiling, just repackaging. Rejected (cost + complexity).

## Risks / Trade-offs

- **[Risk] Bundled binary version drifts from upstream.** A user who installed via xcopy is locked to whatever `BUNDLED_OPENCODE_VERSION` was at release time, even if a critical opencode fix lands upstream. → **Mitigation**: bumping the constant + cutting a new release is a 1-line change; document a maintainer cadence (e.g., refresh on each plugin release).
- **[Risk] API key on disk in plaintext (`runtime/opencode.json`).** Anyone with read access to the user's home directory can read it. → **Mitigation**: `chmod 0600` on POSIX; document that this is the same trust model as `~/.config/opencode/config.json` and `data.json`. Provide an opt-out by clearing the API key field and using `opencode auth login` instead.
- **[Risk] User edits the bundled `config/opencode.template.json` thinking it's the live config.** Their edits will get partially overwritten on the next render (specifically, baseURL and apiKey under the single provider's options). → **Mitigation**: clearly comment in the file that it is a template, and that local edits should go in `~/.config/opencode/config.json` or a project-level `opencode.json`. The settings UI status line points at `config/opencode.template.json` so we don't suggest the file is the live config.
- **[Risk] `process.arch` returns `x64` on Apple Silicon if the user runs Obsidian under Rosetta.** They'd get the x64 binary, which still works but is suboptimal. → **Mitigation**: acceptable; this is a rare misconfiguration and the ZIP includes both binaries so `spawn` succeeds.
- **[Risk] Plugin folder rename.** If the user renames the plugin folder, the resolver still works (`this.manifest.dir` reflects the actual folder name) but README assumes `opencode-obsidian/`. → **Mitigation**: a sentence in the README "the folder name doesn't matter to the plugin, but Obsidian's plugin id must remain `opencode-obsidian`."
- **[Trade-off] We do not delete `runtime/opencode.json` on `onunload()`.** A stale file with an old API key could outlive the plugin if the user disables it. → **Accepted**: re-rendering on every start makes the worst case a "last value persisted while the plugin was last running"; deleting on unload would mostly add complexity for no real benefit.
- **[Trade-off] Two extra release assets per tag.** The release page becomes noisier. → **Accepted**: clearly named and only relevant to the xcopy install path.

## Migration Plan

This is additive; there is nothing to migrate.

- Existing users with system opencode pull the next plugin update from the community store and see no behavior change. The new settings exist with safe defaults (`preferBundledBinary=false`, `useBundledConfig=true`, empty API key, empty base URL override).
- Xcopy users discover the new install path via README; they are net-new, so no migration applies.
- Rollback: if the release surfaces a regression, revert `src/server/ExecutableResolver.ts` and `src/server/ServerManager.ts` to skip the bundled paths; the rest of the change (settings fields, release workflow) is harmless on its own.

## Open Questions

- Which provider/model should the maintainer pin in the initial `bundle/config/opencode.template.json`? The plan uses `anthropic/claude-sonnet-4-5` as illustrative; the actual choice is a release-time decision and may depend on which provider's pricing/T&Cs we want to default new users to. To be confirmed before the first xcopy release.
- Should the settings UI surface a "Test connection" button that posts a minimal request to the configured provider with the entered API key? Useful but adds a small attack surface (could be used to validate stolen keys). Defer until after first release.
- Do we want a separate `OPENCODE_BUNDLED_CONFIG_DEBUG=1` env var to dump the rendered config (with the API key redacted) to a log file? Helpful for support; could be a v2.
