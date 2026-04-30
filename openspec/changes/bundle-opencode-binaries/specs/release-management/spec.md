## ADDED Requirements

### Requirement: Bundled OpenCode Version Constant
The repository SHALL expose a single constant `BUNDLED_OPENCODE_VERSION` (in `src/bundled-opencode-version.ts`) that pins the upstream `opencode` release the plugin is built against, and the release workflow SHALL use this constant as the source of truth when fetching upstream binaries.

#### Scenario: Constant is the single source of truth
- **WHEN** the release workflow runs
- **THEN** it reads `BUNDLED_OPENCODE_VERSION` from `src/bundled-opencode-version.ts`
- **AND** it does NOT use any other version string for the bundled opencode

#### Scenario: Bumping the version
- **GIVEN** a maintainer wants to ship a new upstream opencode
- **WHEN** the maintainer changes only the value of `BUNDLED_OPENCODE_VERSION`
- **THEN** the next release pulls the matching upstream binaries automatically

### Requirement: Xcopy Release Asset Production
When a version tag is pushed, the GitHub Actions release workflow SHALL produce two additional xcopy release assets in addition to the existing standard plugin assets.

#### Scenario: macOS xcopy ZIP produced
- **GIVEN** a tag `v<version>` is pushed
- **WHEN** the release workflow runs
- **THEN** the workflow downloads the upstream archives `opencode-darwin-arm64.zip` and `opencode-darwin-x64.zip` from `https://github.com/sst/opencode/releases/download/v<BUNDLED_OPENCODE_VERSION>/`
- **AND** the workflow extracts each archive and renames the binaries to `opencode-arm64` and `opencode-x64`
- **AND** the workflow assembles a folder `opencode-obsidian/` containing `manifest.json`, `main.js`, `styles.css`, `bin/opencode-arm64`, `bin/opencode-x64`, and `config/opencode.template.json` (copied verbatim from `bundle/config/opencode.template.json`)
- **AND** both POSIX binaries have the executable bit set (`chmod +x`)
- **AND** the folder is zipped as `opencode-obsidian-macos-v<version>.zip`
- **AND** the ZIP is uploaded as a GitHub Release asset

#### Scenario: Windows xcopy ZIP produced
- **GIVEN** a tag `v<version>` is pushed
- **WHEN** the release workflow runs
- **THEN** the workflow downloads the upstream archives `opencode-windows-x64-baseline.zip` and `opencode-windows-arm64.zip` from `https://github.com/sst/opencode/releases/download/v<BUNDLED_OPENCODE_VERSION>/`
- **AND** the workflow extracts each archive and renames the binaries to `opencode-x64.exe` and `opencode-arm64.exe`
- **AND** the workflow assembles a folder `opencode-obsidian/` containing `manifest.json`, `main.js`, `styles.css`, `bin/opencode-x64.exe`, `bin/opencode-arm64.exe`, and `config/opencode.template.json` (copied verbatim from `bundle/config/opencode.template.json`)
- **AND** the folder is zipped as `opencode-obsidian-windows-v<version>.zip`
- **AND** the ZIP is uploaded as a GitHub Release asset

#### Scenario: Standard release assets are still produced
- **GIVEN** a tag `v<version>` is pushed
- **WHEN** the release workflow runs successfully
- **THEN** the existing required assets `manifest.json`, `main.js`, and `styles.css` are still uploaded to the release alongside the two new xcopy ZIPs

### Requirement: Bundled Config Template Is Committed Without Secrets
The repository SHALL contain a committed config template at `bundle/config/opencode.template.json` that defines the default provider and model for bundled mode and that SHALL NOT contain any API key or other secret.

#### Scenario: Template exists and is well-formed
- **WHEN** a maintainer inspects the repository
- **THEN** `bundle/config/opencode.template.json` exists
- **AND** it parses as JSON
- **AND** it has exactly one key under `provider`
- **AND** that provider's `options.baseURL` is set
- **AND** that provider's `options` does NOT contain `apiKey`
- **AND** the top-level `model` is `"<provider-id>/<model-id>"` matching the provider key

#### Scenario: Runtime-rendered config is gitignored
- **WHEN** a maintainer inspects `.gitignore`
- **THEN** `runtime/opencode.json` (or the `runtime/` directory) is excluded from version control

### Requirement: Xcopy Release Workflow Failure Handling
If any step of the xcopy bundling fails, the workflow SHALL fail the job without uploading partial assets.

#### Scenario: Upstream download failure aborts xcopy
- **GIVEN** one of the four upstream opencode ZIPs cannot be downloaded
- **WHEN** the release workflow runs
- **THEN** the xcopy bundling step fails with a non-zero exit code
- **AND** neither `opencode-obsidian-macos-v<version>.zip` nor `opencode-obsidian-windows-v<version>.zip` is uploaded

#### Scenario: Standard plugin release independence
- **GIVEN** the standard plugin build (manifest.json, main.js, styles.css) succeeded
- **AND** the xcopy bundling step is implemented as a dependent job
- **WHEN** the xcopy bundling step fails
- **THEN** the failure is visible in the Actions tab
- **AND** the standard plugin assets that were already uploaded remain on the release
