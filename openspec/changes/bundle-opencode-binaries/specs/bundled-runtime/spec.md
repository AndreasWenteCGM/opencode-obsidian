## ADDED Requirements

### Requirement: Bundled Binary Filename Convention
The plugin SHALL locate the bundled `opencode` binary at `<pluginDir>/bin/opencode-<arch>[.exe]`, where `<arch>` is `arm64` or `x64`, selected at runtime from `process.arch`, and the `.exe` suffix is appended on `win32`.

#### Scenario: Apple Silicon macOS resolution
- **WHEN** the plugin runs on `darwin` with `process.arch === "arm64"`
- **THEN** the bundled binary path is `<pluginDir>/bin/opencode-arm64`

#### Scenario: Intel macOS resolution
- **WHEN** the plugin runs on `darwin` with `process.arch === "x64"`
- **THEN** the bundled binary path is `<pluginDir>/bin/opencode-x64`

#### Scenario: Windows arm64 resolution
- **WHEN** the plugin runs on `win32` with `process.arch === "arm64"`
- **THEN** the bundled binary path is `<pluginDir>/bin/opencode-arm64.exe`

#### Scenario: Windows x64 resolution
- **WHEN** the plugin runs on `win32` with `process.arch !== "arm64"`
- **THEN** the bundled binary path is `<pluginDir>/bin/opencode-x64.exe`

#### Scenario: Linux fallback uses POSIX naming
- **WHEN** the plugin runs on `linux`
- **THEN** the bundled binary path follows the POSIX (`darwin`/`linux`) naming with no `.exe` suffix, selected by `process.arch`

### Requirement: Bundled Binary Detection
The plugin SHALL report whether a usable bundled binary exists for the current platform and architecture.

#### Scenario: Bundled binary present
- **WHEN** the file at the platform/arch-specific bundled path exists and is a regular file
- **THEN** detection reports the binary as available
- **AND** the file path is exposed for use by the resolver

#### Scenario: Bundled binary absent
- **WHEN** no file exists at the platform/arch-specific bundled path
- **THEN** detection reports the binary as unavailable

### Requirement: Bundled Mode Determination
The plugin SHALL classify a server start as running in "bundled mode" if and only if the resolved executable path is the plugin-local `<pluginDir>/bin/...` file.

#### Scenario: Bundled binary spawned
- **WHEN** the executable resolver returns a path inside `<pluginDir>/bin/`
- **THEN** the start is classified as bundled mode
- **AND** bundled-mode behavior (config injection) is eligible to apply

#### Scenario: System binary spawned
- **WHEN** the executable resolver returns a path outside `<pluginDir>/bin/`
- **THEN** the start is NOT classified as bundled mode
- **AND** no bundled-mode behavior applies

### Requirement: Bundled Provider Config Template
The plugin SHALL ship a provider/model configuration template at `<pluginDir>/config/opencode.template.json` containing exactly one provider entry, no API key, and a default `baseURL`.

#### Scenario: Template is valid
- **WHEN** the shipped template is parsed
- **THEN** it contains a top-level `provider` object with exactly one key
- **AND** that provider's `options.baseURL` is a non-empty string
- **AND** that provider's `options` does NOT contain an `apiKey` field
- **AND** the top-level `model` field is set to `"<provider-id>/<model-id>"` matching the provider key

#### Scenario: Template absence is detectable
- **WHEN** the template file does not exist at `<pluginDir>/config/opencode.template.json`
- **THEN** the plugin reports template absence to the settings UI

### Requirement: Runtime Config Rendering
The plugin SHALL render a runtime config at `<pluginDir>/runtime/opencode.json` from the template plus user-supplied API key and optional base URL override on each server start in bundled mode.

#### Scenario: Render with API key and base URL override
- **GIVEN** the template defines provider `<id>` with `options.baseURL = "https://default.example/v1"`
- **AND** the user has set the API key to `"sk-test"` in plugin settings
- **AND** the user has set the base URL override to `"https://custom.example/v1"` in plugin settings
- **WHEN** the runtime config is rendered
- **THEN** the rendered file at `<pluginDir>/runtime/opencode.json` contains `provider.<id>.options.apiKey = "sk-test"`
- **AND** `provider.<id>.options.baseURL = "https://custom.example/v1"`
- **AND** the top-level `model` and `$schema` fields are preserved verbatim from the template

#### Scenario: Render without API key
- **GIVEN** the user has left the API key empty in plugin settings
- **WHEN** the runtime config is rendered
- **THEN** the rendered file does NOT contain `provider.<id>.options.apiKey`
- **AND** the rest of the template is preserved

#### Scenario: Render without base URL override
- **GIVEN** the user has left the base URL override empty in plugin settings
- **WHEN** the runtime config is rendered
- **THEN** `provider.<id>.options.baseURL` equals the value from the template

#### Scenario: Runtime directory is created on demand
- **WHEN** the runtime config is rendered and `<pluginDir>/runtime/` does not yet exist
- **THEN** the directory is created
- **AND** the rendered file is then written successfully

#### Scenario: Re-render on every start
- **GIVEN** a previously rendered runtime config exists with a stale API key value
- **WHEN** the user changes the API key setting and starts the server
- **THEN** the runtime config file is overwritten with the new value before spawn

### Requirement: Runtime Config File Permissions
On POSIX platforms, the rendered runtime config file SHALL be created or chmod'd to mode `0600` (owner read/write only).

#### Scenario: POSIX permission applied
- **WHEN** the runtime config is rendered on `darwin` or `linux`
- **THEN** `<pluginDir>/runtime/opencode.json` has filesystem mode `0600`

#### Scenario: Windows permission strategy
- **WHEN** the runtime config is rendered on `win32`
- **THEN** the plugin does not modify ACLs and relies on the default user-profile NTFS permissions

### Requirement: Runtime Config Failure Modes
The plugin SHALL fail gracefully if the runtime config cannot be rendered, falling back to spawning the binary without `OPENCODE_CONFIG` set.

#### Scenario: Template missing
- **WHEN** the runtime renderer is invoked and `<pluginDir>/config/opencode.template.json` does not exist
- **THEN** the renderer returns no rendered path
- **AND** the plugin logs a single diagnostic line indicating template absence
- **AND** the binary is spawned without `OPENCODE_CONFIG` set

#### Scenario: Template parse error
- **WHEN** the template file is not valid JSON
- **THEN** the renderer returns no rendered path
- **AND** the plugin logs a single diagnostic line indicating the parse failure
- **AND** the binary is spawned without `OPENCODE_CONFIG` set

#### Scenario: Multi-provider template rejected
- **WHEN** the template's `provider` object has zero or more than one key
- **THEN** the renderer returns no rendered path
- **AND** the plugin logs a single diagnostic line indicating the single-provider invariant violation
- **AND** the binary is spawned without `OPENCODE_CONFIG` set

#### Scenario: Write failure
- **WHEN** the runtime file cannot be written (e.g., permission denied or disk full)
- **THEN** the renderer returns no rendered path
- **AND** the plugin logs a single diagnostic line indicating the write failure
- **AND** the binary is spawned without `OPENCODE_CONFIG` set

### Requirement: OPENCODE_CONFIG Injection Conditions
The plugin SHALL set the `OPENCODE_CONFIG` environment variable for the spawned process if and only if all of the following hold: the resolver returned a bundled binary, the `useBundledConfig` setting is true, and the runtime config was rendered successfully.

#### Scenario: All conditions met
- **GIVEN** the resolved binary is in `<pluginDir>/bin/`
- **AND** `useBundledConfig === true`
- **AND** the runtime config rendered successfully
- **WHEN** the server is spawned
- **THEN** the spawn environment includes `OPENCODE_CONFIG=<pluginDir>/runtime/opencode.json`

#### Scenario: System binary in use
- **GIVEN** the resolved binary is outside `<pluginDir>/bin/`
- **WHEN** the server is spawned
- **THEN** the spawn environment does NOT include `OPENCODE_CONFIG`

#### Scenario: User opted out of bundled config
- **GIVEN** the resolved binary is bundled
- **AND** `useBundledConfig === false`
- **WHEN** the server is spawned
- **THEN** the spawn environment does NOT include `OPENCODE_CONFIG`
- **AND** the runtime config file is not written

#### Scenario: Render failed
- **GIVEN** the resolved binary is bundled
- **AND** `useBundledConfig === true`
- **AND** the runtime config render returned no path (any failure mode above)
- **WHEN** the server is spawned
- **THEN** the spawn environment does NOT include `OPENCODE_CONFIG`

### Requirement: Bundled Config Discovery Preservation
The plugin SHALL NOT redirect `HOME`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, or set any `OPENCODE_DISABLE_*` flag when injecting `OPENCODE_CONFIG`.

#### Scenario: Other config sources remain active
- **WHEN** the bundled binary is spawned with `OPENCODE_CONFIG` set
- **THEN** opencode's normal discovery for project `opencode.json[c]`, `.opencode/`, AGENTS.md, CLAUDE.md, skills, `~/.config/opencode/config.json`, and `~/.local/share/opencode/auth.json` continues to function
- **AND** no environment variable that disables those sources is set by the plugin

### Requirement: Bundled Mode Diagnostic Logging
The plugin SHALL log exactly one line at server start describing which configuration strategy is in effect.

#### Scenario: Bundled config in use
- **WHEN** the server starts and `OPENCODE_CONFIG` is set by the plugin
- **THEN** a log line is emitted of the form `"[OpenCode] Using bundled config: <absolute path>"`

#### Scenario: Stock discovery in use
- **WHEN** the server starts and `OPENCODE_CONFIG` is NOT set by the plugin
- **THEN** a log line is emitted of the form `"[OpenCode] Using stock opencode config discovery"`

### Requirement: Bundled Version Identification
The plugin SHALL expose a single constant `BUNDLED_OPENCODE_VERSION` that identifies the upstream `opencode` version intended to be bundled with the current plugin release.

#### Scenario: Version constant exported
- **WHEN** another module imports `BUNDLED_OPENCODE_VERSION`
- **THEN** it receives a non-empty semver-like string (e.g., `"1.14.30"`)

#### Scenario: Settings UI shows the version
- **WHEN** a bundled binary is detected
- **THEN** the settings UI displays a status line containing `BUNDLED_OPENCODE_VERSION`
