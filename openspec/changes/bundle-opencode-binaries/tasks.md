## 1. Repo Scaffolding

- [x] 1.1 Create `src/bundled-opencode-version.ts` exporting `BUNDLED_OPENCODE_VERSION` as a string constant (initial value: pinned upstream opencode version)
- [x] 1.2 Create `bundle/config/opencode.template.json` with exactly one provider, no `apiKey`, a default `baseURL`, and matching top-level `model` field
- [x] 1.3 Add `runtime/` (or `runtime/opencode.json`) to `.gitignore`
- [x] 1.4 Add a header comment to `bundle/config/opencode.template.json` (or a sibling README) explaining it is a template — local edits should go in `~/.config/opencode/config.json` or a project-level `opencode.json`

## 2. Settings Model

- [x] 2.1 In `src/types.ts`, extend `OpenCodeSettings` with `preferBundledBinary: boolean`, `useBundledConfig: boolean`, `bundledProviderApiKey: string`, `bundledProviderBaseUrl: string`
- [x] 2.2 Update `DEFAULT_SETTINGS` so the new fields default to `false`, `true`, `""`, `""` respectively
- [x] 2.3 Verify settings persistence round-trips the new fields (load → mutate → save → reload)

## 3. Plugin Directory Resolution

- [x] 3.1 In `src/main.ts`, import `FileSystemAdapter` and `path`, then compute `pluginDir = path.join(adapter.getBasePath(), this.manifest.dir ?? "")`
- [x] 3.2 Pass `pluginDir` to the `ServerManager` constructor
- [x] 3.3 Pass `pluginDir` to the settings tab so it can call detection helpers

## 4. Executable Resolver

- [x] 4.1 In `src/server/ExecutableResolver.ts`, define `interface ResolvedExecutable { path: string; isBundled: boolean }`
- [x] 4.2 Add a static helper `bundledBinaryFilename()` that returns the platform/arch-specific name (`opencode-arm64`, `opencode-x64`, with `.exe` on `win32`)
- [x] 4.3 Add a static helper `bundledBinaryPath(pluginDir): string | null` returning the full path if the file exists, else `null`
- [x] 4.4 Add a static helper `templatePath(pluginDir): string | null` returning `<pluginDir>/config/opencode.template.json` if it exists, else `null`
- [x] 4.5 Change the signature of `resolve()` to `resolve(configuredPath, pluginDir?, preferBundled = false): ResolvedExecutable`
- [x] 4.6 Implement the precedence order: explicit absolute path → system search (only if `!preferBundled`) → bundled binary → system search (only if `preferBundled`) → configured value as-is
- [x] 4.7 Set `isBundled = true` only when the returned path equals the bundled binary path
- [x] 4.8 Update all existing callers to consume the new return shape

## 5. Runtime Config Builder

- [x] 5.1 Create `src/server/RuntimeConfigBuilder.ts` with the `RuntimeConfigInputs` interface (`pluginDir`, `apiKey`, `baseUrlOverride`)
- [x] 5.2 Implement `RuntimeConfigBuilder.templateExists(pluginDir): boolean`
- [x] 5.3 Implement `RuntimeConfigBuilder.build(inputs): string | null` that loads the template, validates exactly one provider key, applies overrides, writes `<pluginDir>/runtime/opencode.json`, and returns its absolute path
- [x] 5.4 Ensure the runtime directory is created on demand (`fs.mkdirSync(..., { recursive: true })`)
- [x] 5.5 On POSIX, set the runtime file mode to `0600` (e.g., write then `fs.chmodSync(path, 0o600)`, or pass `mode` to `writeFileSync`)
- [x] 5.6 Return `null` and log a single diagnostic line on each failure mode: missing template, parse error, zero/multi provider, write error
- [x] 5.7 If `apiKey` is empty string, omit `provider.<id>.options.apiKey` entirely from the rendered output
- [x] 5.8 If `baseUrlOverride` is empty string, leave the template's `baseURL` intact

## 6. Server Manager Integration

- [x] 6.1 Update `ServerManager` constructor to accept `pluginDir: string` and store it
- [x] 6.2 In the start path, call `ExecutableResolver.resolve(settings.opencodePath, pluginDir, settings.preferBundledBinary)`
- [x] 6.3 If `resolved.isBundled && settings.useBundledConfig`, invoke `RuntimeConfigBuilder.build({ pluginDir, apiKey: settings.bundledProviderApiKey, baseUrlOverride: settings.bundledProviderBaseUrl })`
- [x] 6.4 If the builder returned a non-null path, add `OPENCODE_CONFIG=<path>` to the spawn env (otherwise leave env unchanged)
- [x] 6.5 Emit exactly one log line at start: `"[OpenCode] Using bundled config: <path>"` or `"[OpenCode] Using stock opencode config discovery"`
- [x] 6.6 Verify no other env-var redirection (`HOME`, `XDG_*`, `OPENCODE_DISABLE_*`) is added by this code path

## 7. Settings UI

- [x] 7.1 In `src/settings/SettingsTab.ts`, in the Server Configuration section (visible only when "Use custom command" is off), add a "Prefer bundled binary" toggle bound to `preferBundledBinary`
- [x] 7.2 Below the toggle, render a status line using `ExecutableResolver.bundledBinaryPath(pluginDir)`: present → `"Bundled binary detected: opencode v<BUNDLED_OPENCODE_VERSION>"`; absent → `"No bundled binary found in this plugin folder."`
- [x] 7.3 Add a "Use bundled provider/model config" toggle bound to `useBundledConfig` (default on)
- [x] 7.4 Below the toggle, render a status line using `ExecutableResolver.templatePath(pluginDir)`: present → indicates the template at `config/opencode.template.json`; absent → indicates that no bundled config was found and the bundled binary will use stock discovery
- [x] 7.5 Add a masked (password-style) text input for the bundled-provider API key bound to `bundledProviderApiKey`
- [x] 7.6 Add a plain text input for the bundled-provider base URL override bound to `bundledProviderBaseUrl`, with placeholder showing the template's default base URL
- [x] 7.7 Add a short help text below the API key field noting that the value is stored in `data.json` unencrypted, same as other plugin settings, and that leaving it blank causes opencode to use its normal credential discovery (`auth.json`, env vars)

## 8. Release Workflow

- [x] 8.1 In `.github/workflows/release.yml`, add a step (or dependent job) that reads `BUNDLED_OPENCODE_VERSION` from `src/bundled-opencode-version.ts` into a workflow output
- [x] 8.2 Download the four upstream archives from `https://github.com/sst/opencode/releases/download/v<BUNDLED_OPENCODE_VERSION>/`: `opencode-darwin-arm64.zip`, `opencode-darwin-x64.zip`, `opencode-windows-x64-baseline.zip`, `opencode-windows-arm64.zip`
- [x] 8.3 Extract each archive and rename to `opencode-arm64`, `opencode-x64`, `opencode-x64.exe`, `opencode-arm64.exe`
- [x] 8.4 Build the macOS folder tree `opencode-obsidian/{manifest.json,main.js,styles.css,bin/{opencode-arm64,opencode-x64},config/opencode.template.json}` with `chmod +x` on the two POSIX binaries; zip it as `opencode-obsidian-macos-v<version>.zip`
- [x] 8.5 Build the Windows folder tree `opencode-obsidian/{manifest.json,main.js,styles.css,bin/{opencode-x64.exe,opencode-arm64.exe},config/opencode.template.json}`; zip it as `opencode-obsidian-windows-v<version>.zip`
- [x] 8.6 Upload both ZIPs as additional GitHub Release assets via `softprops/action-gh-release` alongside the existing `manifest.json`, `main.js`, `styles.css`
- [x] 8.7 Make the xcopy step fail the job on any download/extract/zip error so partial assets are never published

## 9. Documentation

- [x] 9.1 Add an "Xcopy install (recommended for first-time users)" section to `README.md` covering: download → extract → drop into `<vault>/.obsidian/plugins/` → enable in Obsidian → paste API key → optional "Prefer bundled binary" toggle
- [x] 9.2 Note in the README that the extracted folder name does not affect the plugin (manifest id is what matters)
- [x] 9.3 Update `AGENTS.md` project-structure section to mention `src/bundled-opencode-version.ts` and `src/server/RuntimeConfigBuilder.ts`
- [x] 9.4 Document the bundled-config behavior in the README (only applies in bundled mode; project `opencode.json`, AGENTS.md, `~/.config/opencode`, `auth.json` continue to load)

## 10. Verification

- [x] 10.1 Run `bun run build` — TypeScript type-check + esbuild bundle must succeed
- [ ] 10.2 Manual test: rename the local `opencode` to ensure system search misses, drop a built binary in `<pluginDir>/bin/opencode-<arch>` (with `chmod +x` on POSIX), enable the plugin, verify "Bundled binary detected" status and successful server start
- [ ] 10.3 Manual test: with bundled binary present and an API key configured, start the server and confirm `<pluginDir>/runtime/opencode.json` is written with mode `0600` (POSIX) and contains `provider.<id>.options.apiKey`
- [ ] 10.4 Manual test: clear the API key in settings, restart the server, confirm the rendered file no longer contains `apiKey` and the log line still says `"Using bundled config"`
- [ ] 10.5 Manual test: corrupt the template (invalid JSON), restart, confirm log line says `"Using stock opencode config discovery"` and the server still starts
- [ ] 10.6 Manual test: with `preferBundledBinary = false` and a system opencode on PATH, confirm the resolver picks the system path and no `OPENCODE_CONFIG` is set
- [ ] 10.7 Manual test: flip `preferBundledBinary = true` with both system and bundled present, confirm the bundled path is used
- [ ] 10.8 Push a test tag against a branch and confirm the release workflow produces both `opencode-obsidian-macos-v<version>.zip` and `opencode-obsidian-windows-v<version>.zip` with correct contents
- [x] 10.9 Run `openspec validate "bundle-opencode-binaries" --strict` to confirm specs and tasks are coherent
