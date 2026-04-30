# OpenCode plugin for Obsidian


Give your notes AI capability by embedding Opencode [OpenCode](https://opencode.ai) AI assistant directly in Obsidian:

<img src="./assets/opencode_in_obsidian.png" alt="OpenCode embeded in Obsidian" />

**Use cases:**
- Summarize and distill long-form content
- Draft, edit, and refine your writing
- Query and explore your knowledge base
- Generate outlines and structured notes

This plugin uses OpenCode's web view that can be embedded directly into Obsidian window. Usually similar plugins would use the ACP protocol, but I want to see how how much is possible without having to implement (and manage) a custom chat UI - I want the full power of OpenCode in my Obsidian.

_Note: plugin author is not afiliated with OpenCode or Obsidian - this is a 3rd party software._

## Requirements

- Desktop only (uses Node.js child processes)
- An `opencode` binary — either installed system-wide ([OpenCode CLI](https://opencode.ai)),
  or shipped with the plugin via the xcopy install below
- [Bun](https://bun.sh) (only required if you build the plugin from source)

## Installation

### Xcopy install (recommended for first-time users)

Each tagged release on GitHub publishes two pre-built bundles that include
the plugin **and** a matching `opencode` binary:

- `opencode-obsidian-macos-v<version>.zip` (Apple Silicon + Intel)
- `opencode-obsidian-windows-v<version>.zip` (x64 + arm64)

To install:

1. Download the ZIP for your OS from the latest [release](https://github.com/mtymek/opencode-obsidian/releases).
2. Extract it. You will get a folder called `opencode-obsidian/`.
3. Drop that folder into `<your-vault>/.obsidian/plugins/`.
4. In Obsidian, open *Settings → Community plugins* and enable **OpenCode**.
5. In the OpenCode plugin settings, paste your provider API key into
   "Bundled provider API key".
6. Optional: turn on **Prefer bundled binary** if you also have a
   system-wide `opencode` and want the plugin to use the bundled one
   anyway.

The folder name on disk does not matter to the plugin — Obsidian
identifies plugins by the `id` in `manifest.json`. You can rename it.

The bundled config only takes effect when the bundled binary is the one
being spawned (i.e. the resolver returned a path inside the plugin
folder's `bin/`). It is layered *on top of* opencode's normal discovery:
project-level `opencode.json[c]`, `.opencode/`, AGENTS.md, CLAUDE.md,
skills, `~/.config/opencode/config.json`, and `~/.local/share/opencode/auth.json`
all continue to load.

### For Users (BRAT - Recommended for Beta Testing)

The easiest way to install this plugin during beta is via [BRAT](https://github.com/TfTHacker/obsidian42-brat) (Beta Reviewer's Auto-update Tool):

1. Install the BRAT plugin from Obsidian Community Plugins
2. Open BRAT settings and click "Add Beta plugin"
3. Enter: `mtymek/opencode-obsidian`
4. Click "Add Plugin" - BRAT will install the latest release automatically
5. Enable the OpenCode plugin in Obsidian Settings > Community Plugins

BRAT will automatically check for updates and notify you when new versions are available.

### For Developers

If you want to contribute or develop the plugin:

1. Clone to `.obsidian/plugins/obsidian-opencode` subdirectory under your vault's root:
   ```bash
   git clone https://github.com/mtymek/opencode-obsidian.git .obsidian/plugins/obsidian-opencode
   ```
2. Install dependencies and build:
   ```bash
   bun install && bun run build
   ```
3. Enable in Obsidian Settings > Community Plugins
4. Add AGENTS.md to your workspace root to guide the AI assistant

#### Deploying to a separate test vault

If your dev checkout is not inside the test vault (e.g. you develop in WSL
and test on the Windows side, or you keep the source out of any vault),
use the bundled deploy script:

```bash
# Build + push manifest.json/main.js/styles.css and the bundled config
# template to the target vault's plugin folder.
./scripts/deploy-test-vault.sh

# Also fetch the matching upstream Windows opencode binaries (one-time or
# whenever you bump BUNDLED_OPENCODE_VERSION) into <plugin>/bin/.
./scripts/deploy-test-vault.sh --bin

# Wipe runtime/opencode.json before redeploying (forces a fresh render
# at next server start — useful between manual tests).
./scripts/deploy-test-vault.sh --bin --clean
```

Override the target with the `TARGET_DIR` environment variable. The
default points at a Windows-side path under `/mnt/c/...` for WSL users —
edit the script (or export `TARGET_DIR`) to match your setup.

After every redeploy: `Ctrl+R` in Obsidian to reload, then click
**Restart Server** in OpenCode settings to spawn the new process.

#### Repository layout

```
src/
├── main.ts                        # Plugin entry
├── types.ts                       # OpenCodeSettings + DEFAULT_SETTINGS
├── bundled-opencode-version.ts    # BUNDLED_OPENCODE_VERSION (single source of truth)
├── server/
│   ├── ServerManager.ts           # Spawns opencode serve
│   ├── ExecutableResolver.ts      # System / bundled binary resolution
│   └── RuntimeConfigBuilder.ts    # Renders runtime/opencode.json from template + secrets
├── settings/SettingsTab.ts        # Settings UI
└── ...

bundle/config/
└── opencode.template.json         # Committed template (no secrets) shipped in xcopy ZIPs
```

Bumping the bundled opencode version is a one-line change to
`src/bundled-opencode-version.ts` — the release workflow downloads the
matching upstream binaries automatically.

## Usage

- Click the terminal icon in the ribbon, or
- `Cmd/Ctrl+Shift+O` to toggle the panel
- Server starts automatically when you open the panel


## Settings

### Bundled binary and bundled config (xcopy install)

When the plugin folder contains `bin/opencode-<arch>[.exe]` (the xcopy
ZIP, or files you placed there yourself), two new settings appear under
*Server Configuration*:

- **Prefer bundled binary** — when ON, the bundled binary is used in
  preference to any system-wide `opencode` on PATH. Default OFF, so
  existing users with a system install see no behavior change.
- **Use bundled provider/model config** — when ON (default), and the
  bundled binary is the one being spawned, the plugin renders
  `config/opencode.template.json` + your API key into
  `runtime/opencode.json` (mode `0600` on POSIX) and sets
  `OPENCODE_CONFIG=<that path>` for the spawned process.

Two text fields configure the rendered file:

- **Bundled provider API key** — written to `provider.<id>.options.apiKey`
  in the rendered config. Stored in Obsidian's `data.json` unencrypted,
  same trust model as every other plugin setting. Leave blank to fall
  back to opencode's own credential discovery (`auth.json`, env vars).
- **Bundled provider base URL** — optional override for
  `provider.<id>.options.baseURL`. Leave blank to use the template's
  default.

Setting `OPENCODE_CONFIG` does **not** disable opencode's normal config
discovery: project-level `opencode.json[c]`, `.opencode/`, AGENTS.md,
CLAUDE.md, skills, `~/.config/opencode/config.json`, and
`~/.local/share/opencode/auth.json` all continue to load. The bundled
config is layered underneath them.

If the template is missing, malformed, or has more than one provider, the
plugin logs a single diagnostic line and starts the binary without
`OPENCODE_CONFIG` — opencode falls back to its stock discovery and the
server still starts.

### Custom Command Mode

Enable "Use custom command" when you need more control over how OpenCode starts—for example, to add extra CLI flags, use a custom wrapper script, or run OpenCode through a container or virtual environment.

When using custom command:

- **Hostname and port must match** the values set in the Port and Hostname fields above
- You **must include `--cors app://obsidian.md`** to allow Obsidian to embed the OpenCode interface

Example:
```bash
opencode serve --port 14096 --hostname 127.0.0.1 --cors app://obsidian.md
```

Other settings (port, hostname, auto-start, view location, context injection) are available through the settings UI and are self-explanatory.

### Context injection (experimental)

This plugin can automatically inject context to the running OC instance: list of open notes and currently selected text.

Currently, this is work-in-progress feature with some limitations - it won't work when creating new session from OC interface.

## Windows Troubleshooting

If you see "Executable not found at 'opencode'" despite opencode being installed:

1. Find your opencode.cmd path:
   ```
   where opencode.cmd
   ```

2. Configure the full path in plugin settings:
   ```
   C:\Users\{username}\AppData\Roaming\npm\opencode.cmd
   ```

This is due to Electron/Obsidian not fully inheriting PATH on Windows.

