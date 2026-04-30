# Xcopy Deployment Plan: Bundled OpenCode Binaries

This document describes the plan for making `obsidian-opencode` xcopy-deployable on Windows and macOS, with the `opencode` binary pre-bundled inside the plugin folder so users do not need to install opencode separately.

## Goals

- A user can drop the plugin folder into `.obsidian/plugins/opencode-obsidian/` and have everything work out of the box.
- No internet connection required at runtime; no pre-installed `opencode` required.
- Existing users with a system-installed opencode keep working unchanged.
- Single source of truth for which opencode version is bundled.
- Targets: macOS arm64, macOS x64, Windows x64, Windows arm64.
- Ship a **bundled provider/model configuration** that the bundled opencode picks up automatically. Other discovery (project `opencode.json`, `.opencode/` folders, AGENTS.md, skills, `~/.claude/`, etc.) keeps working as opencode does by default.

## Background

Obsidian's community plugin store only delivers three files (`main.js`, `manifest.json`, `styles.css`), so it cannot ship a native binary directly. The xcopy approach sidesteps this by publishing a separate release ZIP that includes both the plugin files and the platform-appropriate opencode binaries. Users install it manually by extracting the ZIP into `.obsidian/plugins/`.

Plugin folders are fully writable at runtime and accessible via `this.manifest.dir`. The plugin can locate and spawn a binary placed at `<pluginDir>/bin/opencode[-arch][.exe]`.

### macOS Gatekeeper note

When a binary is extracted from a ZIP via the command line (rather than downloaded by a browser), macOS does not set the `com.apple.quarantine` xattr. Therefore the xcopy install does not need an `xattr -d` step. (This would be required only for the download-on-first-run model, which is not used here.)

## Decisions

| Decision | Choice |
|---|---|
| Deployment model | Xcopy release ZIP only (no runtime download) |
| Target platforms | macOS arm64, macOS x64, Windows x64, Windows arm64 |
| OpenCode version | Pinned to plugin release version |
| Binary storage | Inside the plugin folder (`<pluginDir>/bin/`) |
| macOS arch selection | At runtime via `process.arch` (ship both arm64 + x64) |
| Fallback to system opencode | Kept; user-controlled via new "Prefer bundled binary" setting |
| Config bundling | Ship a template at `<pluginDir>/config/opencode.template.json` and **render** a runtime config at `<pluginDir>/runtime/opencode.json` on every server start. Inject via `OPENCODE_CONFIG` env var. Only used in bundled mode. |
| Config isolation scope | Minimal: only the rendered runtime config is force-loaded. opencode's normal discovery (global `~/.config/opencode`, project walk, AGENTS.md, `.opencode/`, skills, `.claude/`, auth.json) remains untouched. |
| Provider config shape | Single provider with one model and one base URL. API key is **never** committed to git; it lives in plugin settings (Obsidian `data.json`) and is injected into the runtime config at spawn time. Base URL has a default in the template; the user may override it via plugin settings. |

## Resolution order at runtime

1. If the user-configured `opencodePath` is absolute and exists on disk -> use it directly.
2. If `preferBundled === false` (default): run existing system-path search (`~/.local/bin`, `~/.bun/bin`, `/usr/local/bin`, etc.).
3. Check the plugin-local `bin/` folder:
   - Windows: `<pluginDir>/bin/opencode-x64.exe` or `opencode-arm64.exe`, based on `process.arch`.
   - macOS/Linux: `<pluginDir>/bin/opencode-arm64` or `opencode-x64`, based on `process.arch`.
4. If `preferBundled === true`: fall back to system-path search if no bundled binary was found.
5. Final fallback: return the configured path as-is (let `spawn` fail naturally).

A binary is considered to be running in **bundled mode** when the resolved path is the plugin-local `bin/...` file (step 3). Bundled-mode-specific behavior (config injection, see next section) only kicks in when the resolver returns a path inside `<pluginDir>/bin/`.

## Bundled configuration

The plugin ships a **template** at `<pluginDir>/config/opencode.template.json` that pre-configures one provider with one model and one default base URL. The template is committed to the repo and shipped in the xcopy release ZIPs - it contains **no secrets**. At every server start in bundled mode, the plugin renders the template into a runtime file at `<pluginDir>/runtime/opencode.json`, injecting the user-supplied API key and (optionally) overriding the base URL with the user's setting. opencode is then pointed at the runtime file via `OPENCODE_CONFIG`.

### Provider config shape

The bundled template targets a **single provider**. It is identified by a maintainer-chosen provider id (e.g. `anthropic`, `openai`, or a custom key). Required template structure:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "model": "<provider-id>/<model-id>",
  "provider": {
    "<provider-id>": {
      "options": {
        "baseURL": "https://api.example.com/v1"   // default; overridable via settings
        // apiKey is intentionally absent here - injected at runtime
      }
    }
  }
}
```

The plugin maintainer commits this file to `bundle/config/opencode.template.json` and updates it whenever the bundled provider/model changes.

### Runtime rendering

At server start (in bundled mode), the plugin executes the following pipeline:

1. Load and JSON-parse `<pluginDir>/config/opencode.template.json`.
2. If the user has set a non-empty **base URL override** in plugin settings, replace `provider.<provider-id>.options.baseURL` with that value.
3. If the user has set a non-empty **API key** in plugin settings, set `provider.<provider-id>.options.apiKey` to that value. (If empty, the field is omitted entirely - opencode will fall back to its normal credential discovery, e.g. `auth.json` or env vars.)
4. Write the rendered JSON to `<pluginDir>/runtime/opencode.json` (creating the directory on the fly, with permissions `0600` on POSIX).
5. Set `OPENCODE_CONFIG=<pluginDir>/runtime/opencode.json` in the spawn env.

Re-rendered every start, so any setting change picked up immediately on next restart. The runtime file is gitignored.

### Provider id discovery

The plugin needs to know which key in the `provider` object to mutate. To avoid hardcoding it, the runtime builder reads the **first** (and only) key under `provider` in the template. If the template has zero or more than one provider, the builder logs a warning and falls back to spawning without `OPENCODE_CONFIG` (so opencode behaves as if no bundled config existed). This keeps the build simple while enforcing the "single provider" invariant.

### Mechanism summary

| Source | Status in bundled mode |
|---|---|
| Rendered `<pluginDir>/runtime/opencode.json` | **Loaded** via `OPENCODE_CONFIG` |
| Bundled template `<pluginDir>/config/opencode.template.json` | Read by plugin only; never loaded by opencode directly |
| `.well-known/opencode` (remote) | Unchanged |
| Global `~/.config/opencode/config.json` | Unchanged (loaded, may be overridden by the rendered file on conflicting keys) |
| Project walk (`opencode.json[c]`, `.opencode/`, AGENTS.md, CLAUDE.md, skills) | Unchanged |
| `OPENCODE_CONFIG_CONTENT` (inline) | Unchanged |
| Org / Console config | Unchanged |
| System-managed (`/etc/opencode`, `%ProgramData%\opencode`, macOS MDM) | Unchanged |
| Auth (`~/.local/share/opencode/auth.json`) | Unchanged - if the user prefers `opencode auth login` over the plugin API key field, they can leave the API key field empty and configure auth normally. |

The plugin does **not** redirect `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `HOME`, or set any `OPENCODE_DISABLE_*` flag.

### Secret handling

- The API key is stored in Obsidian's `data.json` (per-vault, in the plugin folder). This is the same place all other plugin settings live. Obsidian does not encrypt this file at rest.
- The settings UI uses a password input (text type masked) for the API key.
- The rendered `runtime/opencode.json` contains the API key in plaintext on disk. It is created with mode `0600` on POSIX so only the current user can read it. On Windows, NTFS default ACLs already restrict to the user's profile.
- On `onunload()` the runtime file is **not** deleted (it would only be re-created on next start anyway), but the plugin overwrites it on each start so a stale key never lingers from a previous setting value.

### Resolution semantics for `OPENCODE_CONFIG`

- `OPENCODE_CONFIG` is set **only** when (a) the resolver returns a bundled binary, (b) `useBundledConfig` is true, (c) the template parses cleanly, and (d) the runtime file is written successfully. Any failure falls back to no env var (stock opencode discovery) with a log line.
- If the user is running a system-installed opencode (default behavior), the env var is never set and the system opencode behaves identically to before this change.
- The user can disable the bundled config injection via a setting (`useBundledConfig = false`) without disabling the bundled binary itself - useful for power users who want stock opencode discovery.

## File changes

### New files

#### `src/bundled-opencode-version.ts`

```typescript
/**
 * The opencode version bundled with this plugin release.
 * Used by .github/workflows/release.yml to fetch the correct binaries
 * and (optionally) for diagnostic display in the settings UI.
 *
 * Bump this when cutting a new plugin release tested against a newer opencode.
 */
export const BUNDLED_OPENCODE_VERSION = "1.14.30";
```

#### `bundle/config/opencode.template.json`

Editable source of the bundled opencode config template. Copied verbatim into the xcopy release ZIPs at `<pluginDir>/config/opencode.template.json`. Holds provider/model defaults that the bundled opencode binary should always start with.

Required shape: exactly one provider entry under `provider`, with at minimum a `baseURL` in `options`. **Must not contain `apiKey`** - that field is injected at runtime from plugin settings.

Initial template (illustrative; the maintainer pins the actual provider and model when shipping a release):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "model": "anthropic/claude-sonnet-4-5",
  "provider": {
    "anthropic": {
      "options": {
        "baseURL": "https://api.anthropic.com/v1"
      }
    }
  }
}
```

Bumped together with `BUNDLED_OPENCODE_VERSION` when the upstream provider/model defaults change.

#### `src/server/RuntimeConfigBuilder.ts`

Pure helper class responsible for rendering the runtime config from the template + plugin settings. API:

```typescript
export interface RuntimeConfigInputs {
  pluginDir: string;
  apiKey: string;       // empty string = omit
  baseUrlOverride: string; // empty string = use template default
}

export class RuntimeConfigBuilder {
  /**
   * Reads <pluginDir>/config/opencode.template.json, applies overrides,
   * writes <pluginDir>/runtime/opencode.json (chmod 0600), returns the
   * absolute path to the rendered file. Returns null on any failure
   * (missing template, parse error, multi-provider template, write error).
   */
  static build(inputs: RuntimeConfigInputs): string | null;

  /** Returns true if <pluginDir>/config/opencode.template.json exists. */
  static templateExists(pluginDir: string): boolean;
}
```

### Edited files

#### `src/types.ts`

- Add `preferBundledBinary: boolean` to `OpenCodeSettings` (default `false`).
- Add `useBundledConfig: boolean` to `OpenCodeSettings` (default `true`).

Semantics:
- `preferBundledBinary = false` (default): prefer system-installed opencode if detected, otherwise use bundled binary.
- `preferBundledBinary = true`: always use bundled binary, ignoring any system opencode.
- `useBundledConfig = true` (default): when running the bundled binary, set `OPENCODE_CONFIG` to `<pluginDir>/config/opencode.json` (if it exists).
- `useBundledConfig = false`: do not inject `OPENCODE_CONFIG`; bundled binary uses pure stock config discovery.

#### `src/server/ExecutableResolver.ts`

- Change `resolve()` to return both the path and whether it is the bundled binary, e.g.:
  ```typescript
  interface ResolvedExecutable {
    path: string;
    isBundled: boolean; // true only when the path is <pluginDir>/bin/...
  }

  static resolve(configuredPath: string, pluginDir?: string, preferBundled = false): ResolvedExecutable
  ```
- Implement the resolution order described above. `isBundled` is `true` only on the step-3 hit.
- Add a helper to compute the bundled-binary filename for the current platform/arch:
  - `win32` + `arm64` -> `bin/opencode-arm64.exe`
  - `win32` + other  -> `bin/opencode-x64.exe`
  - `darwin`/`linux` + `arm64` -> `bin/opencode-arm64`
  - `darwin`/`linux` + other  -> `bin/opencode-x64`
- Add a static helper `bundledConfigPath(pluginDir): string | null` that returns `<pluginDir>/config/opencode.json` if it exists, else `null`. Used by `ServerManager` for env-var injection.

#### `src/server/ServerManager.ts`

- Constructor accepts an additional `pluginDir: string` and stores it.
- When calling `ExecutableResolver.resolve(...)`, pass `pluginDir` and `settings.preferBundledBinary`.
- After resolving, build the spawn env. If `resolved.isBundled === true` **and** `settings.useBundledConfig === true` **and** `ExecutableResolver.bundledConfigPath(pluginDir)` returns a non-null path, add `OPENCODE_CONFIG=<that path>` to the spawn env. Otherwise spawn unchanged.
- Log a single line at startup describing which config strategy is in effect (e.g. `"[OpenCode] Using bundled config: <path>"` or `"[OpenCode] Using stock opencode config discovery"`) for diagnostics.

#### `src/main.ts`

- Compute the absolute plugin directory:
  ```typescript
  import { FileSystemAdapter } from "obsidian";
  import * as path from "path";

  const basePath = (this.app.vault.adapter as FileSystemAdapter).getBasePath();
  const pluginDir = path.join(basePath, this.manifest.dir ?? "");
  ```
- Pass `pluginDir` to the `ServerManager` constructor.

#### `src/settings/SettingsTab.ts`

In the Server Configuration section, visible only when "Use custom command" is off, add:

- **Prefer bundled binary** toggle:
  > Use the opencode binary bundled with this plugin instead of a system-installed version. Enable this if you installed via the xcopy ZIP release.

  Below the toggle, show a status line:
  - "Bundled binary detected: opencode v<BUNDLED_OPENCODE_VERSION>" if a matching `bin/opencode[-arch][.exe]` exists.
  - "No bundled binary found in this plugin folder." otherwise.

- **Use bundled provider/model config** toggle (default on, only meaningful when the bundled binary is in use):
  > Apply the plugin's bundled opencode config (providers and default model) when running the bundled binary. Other opencode config sources (project opencode.json, AGENTS.md, ~/.config/opencode, auth.json) are unaffected.

  Below the toggle, show a status line:
  - "Bundled config present at config/opencode.json" if it exists.
  - "No bundled config found - bundled binary will use stock discovery." otherwise.

#### `.github/workflows/release.yml`

Extend the existing release job (or add a new `bundle` job that depends on it) to publish two extra release assets:
- `opencode-obsidian-macos-v<version>.zip`
- `opencode-obsidian-windows-v<version>.zip`

Steps (Ubuntu runner, all repackaging done from Linux):

1. Checkout the repository and run `bun install`.
2. Build the plugin (`bun run build`) to produce `main.js`.
3. Read `BUNDLED_OPENCODE_VERSION` from `src/bundled-opencode-version.ts` (e.g. via `grep` + `sed`, or a small `bun` script).
4. Download the four opencode release ZIPs from `https://github.com/sst/opencode/releases/download/v<OPENCODE_VERSION>/`:
   - `opencode-darwin-arm64.zip`
   - `opencode-darwin-x64.zip`
   - `opencode-windows-x64-baseline.zip`
   - `opencode-windows-arm64.zip`
5. Extract each ZIP. Each archive contains a single binary (`opencode` or `opencode.exe`). Rename them:
   - `opencode-arm64`     (from darwin-arm64)
   - `opencode-x64`       (from darwin-x64)
   - `opencode-x64.exe`   (from windows-x64-baseline)
   - `opencode-arm64.exe` (from windows-arm64)
6. Build the macOS folder structure:
   ```
   opencode-obsidian/
     manifest.json
     main.js
     styles.css
     bin/
       opencode-arm64   (chmod +x)
       opencode-x64     (chmod +x)
     config/
       opencode.json    (copied verbatim from bundle/config/opencode.json)
   ```
   Zip it as `opencode-obsidian-macos-v<version>.zip`.
7. Build the Windows folder structure:
   ```
   opencode-obsidian/
     manifest.json
     main.js
     styles.css
     bin/
       opencode-x64.exe
       opencode-arm64.exe
     config/
       opencode.json    (copied verbatim from bundle/config/opencode.json)
   ```
   Zip it as `opencode-obsidian-windows-v<version>.zip`.
8. Upload both ZIPs to the GitHub Release via `softprops/action-gh-release` alongside the existing `manifest.json`, `main.js`, and `styles.css` assets.

#### `README.md`

Add an "Xcopy install (recommended for first-time users)" section:

1. Download `opencode-obsidian-macos-v<version>.zip` or `opencode-obsidian-windows-v<version>.zip` from the GitHub Releases page.
2. Extract the ZIP. The resulting folder must be named `opencode-obsidian`.
3. Move the folder into `<your-vault>/.obsidian/plugins/`.
4. In Obsidian, open Settings -> Community plugins -> Installed plugins, and enable "OpenCode-Obsidian".
5. (Optional) In the plugin settings, toggle "Prefer bundled binary" if you want to ignore any system-installed opencode.

#### `AGENTS.md`

Update the project structure section to mention `src/bundled-opencode-version.ts`.

## File summary

| File | Type | Description |
|---|---|---|
| `src/bundled-opencode-version.ts` | New | Version constant for the bundled opencode binary |
| `bundle/config/opencode.json` | New | Editable source of the bundled provider/model config (copied into release ZIPs) |
| `src/types.ts` | Edit | Add `preferBundledBinary` and `useBundledConfig` to settings + defaults |
| `src/server/ExecutableResolver.ts` | Edit | Accept `pluginDir` + `preferBundled`, return `{path, isBundled}`, expose `bundledConfigPath()` |
| `src/server/ServerManager.ts` | Edit | Accept `pluginDir`, inject `OPENCODE_CONFIG` env var when running bundled binary |
| `src/main.ts` | Edit | Resolve absolute plugin directory and pass it through |
| `src/settings/SettingsTab.ts` | Edit | "Prefer bundled binary" toggle + "Use bundled provider/model config" toggle with detection statuses |
| `.github/workflows/release.yml` | Edit | Add steps to produce two xcopy release ZIPs (binaries + bundled config) |
| `README.md` | Edit | Document xcopy install procedure and bundled-config behavior |
| `AGENTS.md` | Edit | Reflect new files in the project structure |

## User experience after implementation

### Xcopy install (no opencode preinstalled)

1. Download the platform-appropriate ZIP from the Releases page.
2. Extract into `<vault>/.obsidian/plugins/`.
3. Enable the plugin in Obsidian. It works immediately - no `opencode` install required.
4. Settings show "Bundled binary detected: opencode v<version>" and "Bundled config present at config/opencode.json".
5. The bundled provider/model defaults are applied automatically on first run. The user can still add a project-level `opencode.json` to their vault, an `AGENTS.md`, custom skills, etc. - all of it loads on top of the bundled defaults.

### Existing users (system opencode)

- No change in default behavior; system opencode is still auto-detected and used.
- The new "Prefer bundled binary" toggle is off by default and never needs to be touched.
- The bundled config is **only** applied when the bundled binary is the one being spawned, so a system-opencode user is never affected by it.

## Out of scope

- Linux xcopy bundle (the plugin already works on Linux via system PATH; can be added later).
- Auto-update of the bundled binary (the bundled version is pinned at release time).
- Code-signing / notarization of the bundled binaries (we rely on the upstream sst/opencode signed binaries; the xcopy extraction path avoids macOS quarantine).
- Download-on-first-run fallback for community-store-installed users.
