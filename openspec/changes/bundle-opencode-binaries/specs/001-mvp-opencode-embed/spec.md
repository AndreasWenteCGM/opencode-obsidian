## MODIFIED Requirements

### Requirement: Server Process Spawning
The plugin SHALL spawn the OpenCode server process using the resolved executable, configured port, and hostname when the user initiates server start, optionally extending the spawn environment when running a plugin-bundled binary.

#### Scenario: Successful server spawn
- **WHEN** the user starts the server
- **THEN** the plugin spawns `opencode serve --port <port> --hostname <hostname> --cors app://obsidian.md`
- **AND** the process runs with the vault directory as the working directory

#### Scenario: Spawn env extension in bundled mode
- **GIVEN** the resolved executable is a plugin-bundled binary inside `<pluginDir>/bin/`
- **AND** the `useBundledConfig` setting is true
- **AND** a runtime config was rendered successfully at `<pluginDir>/runtime/opencode.json`
- **WHEN** the user starts the server
- **THEN** the spawn environment includes `OPENCODE_CONFIG=<pluginDir>/runtime/opencode.json` in addition to the inherited environment

#### Scenario: Spawn env unchanged for system binary
- **GIVEN** the resolved executable is NOT a plugin-bundled binary
- **WHEN** the user starts the server
- **THEN** the spawn environment does NOT include `OPENCODE_CONFIG` set by the plugin
- **AND** the server behaves identically to the pre-bundle behavior

### Requirement: Settings Configuration
The plugin SHALL provide configurable settings for server port, hostname, executable path, project directory, auto-start behavior, default view location, bundled-binary preference, bundled-config preference, bundled-provider API key, and bundled-provider base URL override.

#### Scenario: Settings persistence
- **WHEN** the user modifies settings
- **THEN** changes are persisted to plugin data
- **AND** the process manager is updated with new settings

#### Scenario: Default view location options
- **WHEN** the user configures default view location
- **THEN** the options available are "sidebar" and "main"
- **AND** the default value is "sidebar"

#### Scenario: Bundled-binary preference defaults
- **WHEN** the plugin loads settings for the first time
- **THEN** `preferBundledBinary` defaults to `false`
- **AND** `useBundledConfig` defaults to `true`
- **AND** the bundled-provider API key defaults to an empty string
- **AND** the bundled-provider base URL override defaults to an empty string

#### Scenario: API key input is masked
- **WHEN** the bundled-provider API key field is rendered in the settings UI
- **THEN** the input uses a password-style (masked) input

## ADDED Requirements

### Requirement: Executable Resolution
The plugin SHALL resolve the executable path to spawn using a deterministic precedence order that includes a plugin-local bundled binary, and SHALL report whether the resolved path is the bundled binary.

#### Scenario: Explicit absolute path takes precedence in system mode
- **GIVEN** `preferBundledBinary === false`
- **AND** the user-configured `opencodePath` is an absolute path
- **AND** that path exists on disk
- **WHEN** resolution runs
- **THEN** that path is returned as the resolved executable
- **AND** the result reports `isBundled = false`

#### Scenario: System search when not preferring bundled
- **GIVEN** `preferBundledBinary === false`
- **AND** no usable explicit absolute path is set
- **AND** a system `opencode` is found on PATH or one of the standard locations (`~/.local/bin`, `~/.bun/bin`, `/usr/local/bin`, plus on Windows `%LOCALAPPDATA%\opencode\bin`, `%APPDATA%\npm`, `%USERPROFILE%\scoop\shims`, `%ChocolateyInstall%\bin`, `%ProgramFiles%\opencode\[bin]`)
- **WHEN** resolution runs
- **THEN** the system path is returned
- **AND** the result reports `isBundled = false`

#### Scenario: No bundled fallback when toggle is off
- **GIVEN** `preferBundledBinary === false`
- **AND** no usable explicit absolute path is set
- **AND** no system `opencode` is found
- **AND** the bundled binary exists at `<pluginDir>/bin/opencode-<arch>[.exe]`
- **WHEN** resolution runs
- **THEN** the configured value is returned unchanged (NOT the bundled binary)
- **AND** the result reports `isBundled = false`
- **AND** the subsequent spawn surfaces the natural error from the OS

#### Scenario: Prefer bundled outranks an explicit absolute path
- **GIVEN** `preferBundledBinary === true`
- **AND** the bundled binary exists at `<pluginDir>/bin/opencode-<arch>[.exe]`
- **AND** the user-configured `opencodePath` is an absolute path that also exists on disk (e.g. left over from a previous Autodetect)
- **WHEN** resolution runs
- **THEN** the bundled binary path is returned (NOT the explicit path)
- **AND** the result reports `isBundled = true`

#### Scenario: Prefer bundled outranks system search
- **GIVEN** `preferBundledBinary === true`
- **AND** the bundled binary exists at `<pluginDir>/bin/opencode-<arch>[.exe]`
- **AND** a system `opencode` is also installed on PATH
- **WHEN** resolution runs
- **THEN** the bundled binary path is returned
- **AND** the result reports `isBundled = true`

#### Scenario: Prefer bundled with no bundled present falls back to explicit path
- **GIVEN** `preferBundledBinary === true`
- **AND** the bundled binary does NOT exist for the current platform/arch
- **AND** the user-configured `opencodePath` is an absolute path that exists
- **WHEN** resolution runs
- **THEN** that explicit path is returned
- **AND** the result reports `isBundled = false`

#### Scenario: Prefer bundled with no bundled and no explicit path falls back to system
- **GIVEN** `preferBundledBinary === true`
- **AND** the bundled binary does NOT exist for the current platform/arch
- **AND** no usable explicit absolute path is set
- **AND** a system `opencode` is found on PATH
- **WHEN** resolution runs
- **THEN** the system path is returned
- **AND** the result reports `isBundled = false`

#### Scenario: Final fallback returns configured value as-is
- **GIVEN** no explicit absolute path matches
- **AND** no system binary is found
- **AND** no bundled binary is present (or `preferBundledBinary === false`)
- **WHEN** resolution runs
- **THEN** the configured value is returned unchanged
- **AND** the result reports `isBundled = false`
- **AND** the subsequent spawn surfaces the natural error from the OS

### Requirement: Plugin Directory Resolution
The plugin SHALL compute the absolute filesystem path of its own plugin folder at startup and pass it to the components that need it (executable resolution, runtime config rendering).

#### Scenario: Plugin directory derived from vault adapter
- **WHEN** the plugin loads
- **THEN** the plugin directory is computed as the vault base path joined with `this.manifest.dir`
- **AND** the result is an absolute path
- **AND** the same path is provided to the server manager and resolver

### Requirement: Bundled Binary Settings UI
The settings UI SHALL expose toggles and status indicators for the bundled-binary feature when "Use custom command" is off.

#### Scenario: Prefer bundled binary toggle
- **WHEN** the settings UI is rendered with "Use custom command" off
- **THEN** a "Prefer bundled binary" toggle is shown
- **AND** changing it persists to the `preferBundledBinary` setting

#### Scenario: Bundled binary status — present
- **GIVEN** a bundled binary exists for the current platform/arch
- **WHEN** the settings UI is rendered
- **THEN** a status line shows `"Bundled binary detected: opencode v<BUNDLED_OPENCODE_VERSION>"`

#### Scenario: Bundled binary status — absent
- **GIVEN** no bundled binary exists for the current platform/arch
- **WHEN** the settings UI is rendered
- **THEN** a status line shows `"No bundled binary found in this plugin folder."`

#### Scenario: Warning when bundled toggle is off and no system binary is reachable
- **GIVEN** `preferBundledBinary === false`
- **AND** the configured `opencodePath` is a bare name (e.g. `"opencode"`) and is not found by the system search
- **WHEN** the settings UI is rendered
- **THEN** a visible warning indicates that no opencode binary will be available and the user should either enable "Prefer bundled binary" or set an explicit path

#### Scenario: Use bundled config toggle
- **WHEN** the settings UI is rendered with "Use custom command" off
- **THEN** a "Use bundled provider/model config" toggle is shown
- **AND** it is on by default
- **AND** changing it persists to the `useBundledConfig` setting

#### Scenario: Bundled config status — present
- **GIVEN** the template file exists at `<pluginDir>/config/opencode.template.json`
- **WHEN** the settings UI is rendered
- **THEN** a status line indicates the template is present at `config/opencode.template.json`

#### Scenario: Bundled config status — absent
- **GIVEN** the template file does NOT exist
- **WHEN** the settings UI is rendered
- **THEN** a status line indicates that no bundled config was found and the bundled binary will use stock discovery

#### Scenario: Bundled provider API key field
- **WHEN** the settings UI is rendered
- **THEN** a masked input is shown for the bundled-provider API key
- **AND** changing the value persists to settings
- **AND** the value is not echoed in plaintext in the UI
