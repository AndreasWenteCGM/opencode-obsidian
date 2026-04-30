## Why

Today users must install the `opencode` CLI separately before this plugin will work, which is a major adoption barrier — Obsidian's community plugin store can only deliver `main.js`, `manifest.json`, and `styles.css`, so the binary has to come from somewhere else. We want a "drop the folder into `.obsidian/plugins/` and it just works" xcopy install on macOS and Windows, with a sensible default provider/model preconfigured so the user only needs to paste an API key.

## What Changes

- Ship platform-specific xcopy release ZIPs (macOS arm64+x64, Windows x64+arm64) containing the plugin files, the matching `opencode` binary under `bin/`, and a provider/model config template under `config/`.
- Pin the bundled opencode version via a single `BUNDLED_OPENCODE_VERSION` constant; the release workflow downloads the matching upstream binaries automatically.
- Extend executable resolution to fall back to (or prefer) `<pluginDir>/bin/opencode-<arch>[.exe]` selected from `process.arch`, with a new `preferBundledBinary` user setting.
- Render a runtime config from `config/opencode.template.json` + plugin settings (API key, optional baseURL override) into `runtime/opencode.json` on every server start in bundled mode, and inject it via `OPENCODE_CONFIG`. The template ships with no secrets; the API key lives in plugin settings only.
- Add a `useBundledConfig` toggle so power users can disable the injected config and let opencode use stock discovery.
- Settings UI: API key (masked), optional base URL override, "Prefer bundled binary" toggle, "Use bundled provider/model config" toggle, plus detection status lines for the binary and template.
- Existing users with a system opencode keep working unchanged; bundled-mode behavior only activates when the resolver returns the plugin-local binary.

No breaking changes: defaults preserve current behavior for users who already have opencode on PATH.

## Capabilities

### New Capabilities
- `bundled-runtime`: Locating, selecting, and configuring a plugin-bundled opencode binary, including platform/arch resolution, the `preferBundledBinary` precedence rule, runtime config rendering from a template + secrets, and `OPENCODE_CONFIG` injection into the spawn env.

### Modified Capabilities
- `001-mvp-opencode-embed`: Server spawn must accept and apply an extended environment (for `OPENCODE_CONFIG`); executable resolution gains the bundled-binary fallback step and a `preferBundledBinary` setting; settings persistence covers the new fields (`preferBundledBinary`, `useBundledConfig`, `bundledProviderApiKey`, `bundledProviderBaseUrl`).
- `release-management`: Release workflow additionally produces and uploads `opencode-obsidian-macos-v<version>.zip` and `opencode-obsidian-windows-v<version>.zip` containing the bundled binaries and config template, sourced from the pinned `BUNDLED_OPENCODE_VERSION`.

## Impact

- **Code**: `src/types.ts` (settings + defaults), `src/server/ExecutableResolver.ts` (new resolution step + return shape), `src/server/ServerManager.ts` (env injection, plugin dir), `src/main.ts` (compute absolute plugin dir, pass through), `src/settings/SettingsTab.ts` (new toggles + status), plus new `src/bundled-opencode-version.ts` and `src/server/RuntimeConfigBuilder.ts`.
- **Repo assets**: New `bundle/config/opencode.template.json` (committed, no secrets); `runtime/` directory gitignored.
- **CI/CD**: `.github/workflows/release.yml` extended to download upstream opencode ZIPs for four platform/arch combos and publish two new release assets.
- **Docs**: `README.md` xcopy install section; `AGENTS.md` project-structure update.
- **Runtime FS**: Plugin writes `<pluginDir>/runtime/opencode.json` (mode 0600 on POSIX) on each bundled-mode start.
- **Secrets**: API key persisted in Obsidian's `data.json` (unencrypted) and rendered into the runtime config file on disk. Documented in settings/help text.
- **Out of scope**: Linux xcopy bundle, auto-update of bundled binary, code-signing/notarization, download-on-first-run fallback.
