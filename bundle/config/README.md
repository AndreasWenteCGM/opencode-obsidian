# Bundled opencode config template

`opencode.template.json` in this directory is a **template**, not a live config.

At plugin release time it is copied verbatim into the xcopy bundle at
`<plugin-folder>/config/opencode.template.json`.

At runtime, when "Use bundled provider/model config" is enabled and the
bundled binary is in use, the plugin reads this template, applies the API
key and optional base URL override from the plugin's own settings, and
renders the result to `<plugin-folder>/runtime/opencode.json` (mode `0600`
on POSIX). The plugin then sets `OPENCODE_CONFIG=<that path>` for the
spawned `opencode serve` process.

## What this means for users

- **Do not edit** `config/opencode.template.json` to add your API key — the
  field is overridden on every server start. Set it in plugin settings
  instead.
- **Local edits should go in** `~/.config/opencode/config.json` or a
  project-level `opencode.json` / `.opencode/`. Setting `OPENCODE_CONFIG`
  does **not** disable opencode's normal discovery for those files.

## Constraints

- The `provider` object MUST have exactly one key. The plugin reads that
  single key to determine where to inject the API key. A template with
  zero or multiple providers is rejected at runtime, falling back to
  stock opencode discovery.
- The committed template MUST NOT contain `apiKey` — secrets only ever
  live in Obsidian's `data.json` and the rendered runtime file.
- `model` SHOULD be `<provider-id>/<model-id>` so it stays consistent if
  the provider key is renamed.
