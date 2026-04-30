# Manual Testing Checklist — bundle-opencode-binaries

This checklist covers tasks **10.2 – 10.8** in `tasks.md`. It assumes:

- An Obsidian vault you can dev against. Below we use `~/ObsidianVaults/Test`
  as a placeholder — substitute your real vault path everywhere.
- A built plugin folder at
  `<vault>/.obsidian/plugins/opencode-obsidian/` containing at least
  `manifest.json`, `main.js`, `styles.css`. (Run `bun run build` and copy
  the outputs, or symlink the repo into the plugins folder.)
- A real upstream `opencode` binary somewhere you can copy from. You can
  grab one with:

  ```bash
  # Linux/macOS quick-grab (adjust arch as needed)
  curl -L -o /tmp/opencode.zip \
    "https://github.com/sst/opencode/releases/download/v1.14.30/opencode-linux-x64.zip"
  unzip -o /tmp/opencode.zip -d /tmp/opencode-bin
  ```

Set these convenience variables at the top of a shell so the commands
below copy/paste cleanly:

```bash
export VAULT="$HOME/ObsidianVaults/Test"
export PLUGIN_DIR="$VAULT/.obsidian/plugins/opencode-obsidian"
# Pick the right filename for your platform:
#   linux/macOS arm64 → opencode-arm64
#   linux/macOS x64   → opencode-x64
#   windows x64       → opencode-x64.exe
#   windows arm64     → opencode-arm64.exe
export BUNDLED_NAME="opencode-x64"
```

To see the plugin's `console.log(...)` output, open Obsidian and press
`Ctrl+Shift+I` (Linux/Windows) or `Cmd+Option+I` (macOS) to reveal the
DevTools Console. Filter on `[OpenCode]` for the log lines this plugin
emits.

After every settings change, **toggle the plugin off and on** (Settings
→ Community plugins → toggle the switch next to "OpenCode Obsidian") to
force `onload()` and pick up new settings paths cleanly. Reloading the
vault (`Ctrl+R`) also works.

---

## Pre-flight

```bash
# Confirm the plugin folder is laid out correctly
ls "$PLUGIN_DIR"
# Expect at least: manifest.json  main.js  styles.css

# Make sure no stale runtime config from a prior test is lying around
rm -rf "$PLUGIN_DIR/runtime"
```

In Obsidian, open the OpenCode plugin settings tab once and verify it
renders without errors. Note the **vault path** that the plugin reports
(if displayed) and the **port** the server will bind to — you will need
those later.

---

## 10.2 Bundled binary detection + successful start

**Goal:** With no system `opencode` reachable and a bundled binary in
place, the plugin must show the "Bundled binary detected" status and
the server must start.

### Setup

```bash
# 1. Make sure the system opencode is not reachable. Easiest is to
#    rename the only one we know about. If you have multiple, rename
#    each.
which opencode
sudo mv "$(which opencode)" "$(which opencode).bak"   # restore later!
hash -r
which opencode    # should now print nothing

# 2. Drop a bundled binary into the plugin folder
mkdir -p "$PLUGIN_DIR/bin"
cp /tmp/opencode-bin/opencode "$PLUGIN_DIR/bin/$BUNDLED_NAME"
chmod +x "$PLUGIN_DIR/bin/$BUNDLED_NAME"   # POSIX only
ls -l "$PLUGIN_DIR/bin/"

# 3. Drop the config template (only needed for 10.3+, but harmless here)
mkdir -p "$PLUGIN_DIR/config"
cp bundle/config/opencode.template.json "$PLUGIN_DIR/config/"
```

### Verify

1. Reload the plugin (toggle off/on).
2. Open OpenCode plugin settings.
3. Under "Server Configuration", confirm the **status line** under
   "Prefer bundled binary" reads:

   ```
   Bundled binary detected: opencode v1.14.30
   ```

   *(If it instead says "No bundled binary found in this plugin folder.",
   double-check `$BUNDLED_NAME` matches your platform/arch.)*
4. Start the server (open the OpenCode panel via the ribbon icon, or
   run the "Toggle OpenCode panel" command).
5. In DevTools console, expect to see:

   ```
   [OpenCode] Using bundled binary at: <PLUGIN_DIR>/bin/opencode-x64
   [OpenCode] Using bundled config: <PLUGIN_DIR>/runtime/opencode.json
   [OpenCode] Starting server: { ... command: '<PLUGIN_DIR>/bin/opencode-x64', ... }
   ```
6. The OpenCode iframe should load (you may see an auth prompt — that is
   fine; the point is that the server is up).

### Cleanup

```bash
# Restore the system binary so 10.6 / 10.7 work later
sudo mv "$(which opencode 2>/dev/null || echo /usr/local/bin/opencode).bak" \
        "${$(which opencode 2>/dev/null || echo /usr/local/bin/opencode).bak%.bak}"
hash -r
```

✅ **Pass criteria:** status line shows the version, console shows
"Using bundled binary" + "Using bundled config", server starts.

---

## 10.3 Runtime config written with mode 0600 + apiKey present

**Goal:** With the bundled binary + template + an API key configured,
the rendered runtime file lives at the documented path, has secure
permissions on POSIX, and contains the API key.

### Setup

Building on 10.2, leave the bundled binary + template in place. Then in
**OpenCode plugin settings**:

- Toggle "Prefer bundled binary" → **on**
- Toggle "Use bundled provider/model config" → **on**
- "Bundled provider API key" → enter any non-empty test value, e.g.
  `sk-test-1234`
- Leave "Bundled provider base URL" blank

### Verify

```bash
# Wipe any leftovers, then start the server (via Obsidian) and inspect
rm -f "$PLUGIN_DIR/runtime/opencode.json"
# (start the server inside Obsidian here)

ls -l "$PLUGIN_DIR/runtime/opencode.json"
# Linux/macOS expect:  -rw-------  (mode 600)
# Windows: ACLs will differ; just confirm the file exists.

# Confirm the apiKey is injected under the single provider's options
cat "$PLUGIN_DIR/runtime/opencode.json"
# Expect roughly:
# {
#   "$schema": "https://opencode.ai/config.json",
#   "provider": {
#     "CGM-AI": {
#       ...
#       "options": {
#         "baseURL": "https://cgm-openai-demo-apps.services.ai.azure.com/anthropic/v1",
#         "apiKey": "sk-test-1234"
#       },
#       ...
#     }
#   },
#   ...
# }
```

In DevTools, confirm the start log line is:

```
[OpenCode] Using bundled config: <PLUGIN_DIR>/runtime/opencode.json
```

✅ **Pass criteria:**
- File exists at `<PLUGIN_DIR>/runtime/opencode.json`.
- POSIX: mode is `600`. (`stat -c '%a' "$PLUGIN_DIR/runtime/opencode.json"`
  prints `600`.)
- JSON contains `provider.CGM-AI.options.apiKey === "sk-test-1234"`.

---

## 10.4 Empty API key omits the field

**Goal:** Clearing the API key in settings must produce a runtime config
with no `apiKey` field, but the plugin still uses bundled config.

### Setup

In OpenCode plugin settings:

- Clear the "Bundled provider API key" text input (leave it empty).
- Keep "Use bundled provider/model config" **on**.
- Keep "Prefer bundled binary" **on**.

### Verify

```bash
rm -f "$PLUGIN_DIR/runtime/opencode.json"
# Restart the plugin or the server

cat "$PLUGIN_DIR/runtime/opencode.json"
# Expect: NO "apiKey" key anywhere under provider.<id>.options.
# The "baseURL" should still be present (from the template).
grep -c '"apiKey"' "$PLUGIN_DIR/runtime/opencode.json"
# Expect: 0
```

DevTools console should still show:

```
[OpenCode] Using bundled config: <PLUGIN_DIR>/runtime/opencode.json
```

(*not* the "stock discovery" line.)

✅ **Pass criteria:** rendered file is missing `apiKey` entirely; log line
still says "Using bundled config".

---

## 10.5 Corrupt template falls back to stock discovery

**Goal:** When the template is unparseable, the builder must skip
runtime-config injection, log the fallback, and the server must still
start.

### Setup

```bash
# Backup the good template, then corrupt it
cp "$PLUGIN_DIR/config/opencode.template.json" \
   "$PLUGIN_DIR/config/opencode.template.json.bak"
printf '{ this is not valid json' > "$PLUGIN_DIR/config/opencode.template.json"

# Make sure the runtime file is not lingering from previous tests
rm -f "$PLUGIN_DIR/runtime/opencode.json"
```

### Verify

Restart the plugin/server in Obsidian. In DevTools console expect **two**
lines:

```
[OpenCode] Failed to parse bundled config template at <PLUGIN_DIR>/config/opencode.template.json: ...
[OpenCode] Using stock opencode config discovery
```

```bash
# The runtime config must NOT have been written
ls "$PLUGIN_DIR/runtime/opencode.json" 2>&1
# Expect: "No such file or directory"
```

The OpenCode panel should still load (server starts, just without
`OPENCODE_CONFIG`).

### Cleanup

```bash
mv "$PLUGIN_DIR/config/opencode.template.json.bak" \
   "$PLUGIN_DIR/config/opencode.template.json"
```

✅ **Pass criteria:** parse-error log line + "Using stock opencode config
discovery" + server still runs + no `runtime/opencode.json` written.

---

## 10.6 preferBundledBinary = false is a hard switch

**Goal:** When the toggle is off, the resolver must NEVER return the
bundled binary — even if the system search comes up empty. With a
system `opencode` present, it picks the system path; with no system
binary, the spawn must fail with the natural "executable not found"
error (and the settings UI must show the warning *before* the user
clicks Start).

### Part A — system binary present, toggle off

```bash
# Confirm both are reachable
which opencode                                   # system one
ls "$PLUGIN_DIR/bin/$BUNDLED_NAME"                # bundled one
```

In OpenCode plugin settings:

- "Prefer bundled binary" → **off**
- "Use bundled provider/model config" → **on** (irrelevant here, but
  proves the plugin won't accidentally inject when not bundled)
- API key set or unset — does not matter for this test.

```bash
rm -f "$PLUGIN_DIR/runtime/opencode.json"
# Restart the plugin/server in Obsidian
```

DevTools console:

```
[OpenCode] Found executable at: /usr/local/bin/opencode    ← system path
[OpenCode] Using stock opencode config discovery
[OpenCode] Starting server: { ... command: '/usr/local/bin/opencode', ... }
```

```bash
# No runtime file should have been written
ls "$PLUGIN_DIR/runtime/opencode.json" 2>&1
# Expect: "No such file or directory"
```

### Part B — system binary missing, toggle off (hard-switch test)

```bash
# Hide the system binary
sudo mv "$(which opencode)" "$(which opencode).bak"
hash -r
which opencode    # should print nothing
```

Make sure the bundled binary is still in place:

```bash
ls "$PLUGIN_DIR/bin/$BUNDLED_NAME"   # must exist
```

Reload the plugin and **open the OpenCode settings tab** (don't start
the server yet). You should see a warning under the "Prefer bundled
binary" toggle that reads roughly:

> ⚠ No system 'opencode' was found and "Prefer bundled binary" is off,
> so the bundled binary will NOT be used. Either enable the toggle
> above, or set an explicit OpenCode executable path.

Now try to start the server. It must **fail**:

- DevTools console:

  ```
  [OpenCode] Executable not found in common paths, using configured: opencode
  [OpenCode] Using stock opencode config discovery
  ```
- The plugin shows an "Executable not found" error.
- `$PLUGIN_DIR/runtime/opencode.json` is **not** created.

This is the regression check: the bundled binary must NOT be used as a
silent fallback.

### Cleanup

```bash
sudo mv "$(which opencode 2>/dev/null || echo /usr/local/bin/opencode).bak" \
        "${$(which opencode 2>/dev/null || echo /usr/local/bin/opencode).bak%.bak}"
hash -r
```

✅ **Pass criteria:**
- Part A: "Found executable at <system path>", "Using stock opencode
  config discovery", no runtime file.
- Part B: settings UI shows the warning; server start fails with the
  natural "executable not found" error; **no** "Using bundled binary at"
  log line appears.

---

## 10.7 preferBundledBinary = true outranks system path AND explicit path

**Goal:** With both available, flipping the toggle on makes the resolver
return the bundled binary and `OPENCODE_CONFIG` is set — even when the
"OpenCode executable path" field is set to the absolute path of a
system install (e.g. left over from a previous Autodetect click).

### Setup

Same as 10.6 (system + bundled both present), then in plugin settings:

- "OpenCode executable path" → click **Autodetect** so the field is
  populated with the absolute path of the system binary (e.g.
  `/usr/local/bin/opencode` or `C:\Users\…\scoop\shims\opencode.exe`).
  Confirm the field is non-empty and *does not* equal the bundled path.
- "Prefer bundled binary" → **on**
- "Use bundled provider/model config" → **on**
- Set an API key (any non-empty string).

You should see a "Note: the bundled binary takes precedence — the
executable path above is currently ignored." line under the bundled
status.

### Verify

```bash
rm -f "$PLUGIN_DIR/runtime/opencode.json"
# Restart the plugin/server in Obsidian
```

DevTools console:

```
[OpenCode] Using bundled binary at: <PLUGIN_DIR>/bin/opencode-x64
[OpenCode] Using bundled config: <PLUGIN_DIR>/runtime/opencode.json
[OpenCode] Starting server: { ... command: '<PLUGIN_DIR>/bin/opencode-x64', ... }
```

```bash
# Runtime config file exists with mode 0600
stat -c '%a %n' "$PLUGIN_DIR/runtime/opencode.json"
# Expect: 600 <PLUGIN_DIR>/runtime/opencode.json
```

✅ **Pass criteria:**
- The bundled binary path is in the `command:` field of the start log,
  NOT the absolute system path that was in the executable-path field.
- "Using bundled config" log line is emitted.
- Runtime file exists at `<PLUGIN_DIR>/runtime/opencode.json` with mode
  `600` on POSIX.
- The "Note: the bundled binary takes precedence …" hint appears in
  settings while the toggle is on AND the executable-path field is
  non-empty.

---

## 10.8 Release workflow produces correct ZIPs

**Goal:** Pushing a tag triggers `release.yml`, which produces both
`opencode-obsidian-macos-v<version>.zip` and
`opencode-obsidian-windows-v<version>.zip` with the correct internal
layout.

### Setup

```bash
# From a feature branch (do NOT push to main):
git checkout -b release-test/bundle-binaries
# Bump or just reuse the manifest version. Pick a tag that does not yet
# exist on the remote so the workflow has something to react to.
TAG="v0.0.0-test-$(date +%Y%m%d%H%M)"
git tag "$TAG"
git push origin "$TAG"
```

Wait for the workflow run on GitHub → Actions to finish.

### Verify (on the GitHub release page)

The release page for `$TAG` must list **all five** assets:

- `manifest.json`
- `main.js`
- `styles.css`
- `opencode-obsidian-macos-v<version>.zip`
- `opencode-obsidian-windows-v<version>.zip`

Download each ZIP and inspect:

```bash
unzip -l opencode-obsidian-macos-v*.zip
# Expected entries (paths under "opencode-obsidian/"):
#   opencode-obsidian/manifest.json
#   opencode-obsidian/main.js
#   opencode-obsidian/styles.css
#   opencode-obsidian/bin/opencode-arm64
#   opencode-obsidian/bin/opencode-x64
#   opencode-obsidian/config/opencode.template.json

unzip -l opencode-obsidian-windows-v*.zip
# Expected entries:
#   opencode-obsidian/manifest.json
#   opencode-obsidian/main.js
#   opencode-obsidian/styles.css
#   opencode-obsidian/bin/opencode-x64.exe
#   opencode-obsidian/bin/opencode-arm64.exe
#   opencode-obsidian/config/opencode.template.json
```

```bash
# After extracting the macOS ZIP, the POSIX binaries must be executable
unzip -o opencode-obsidian-macos-v*.zip -d /tmp/macos-zip-test
ls -l /tmp/macos-zip-test/opencode-obsidian/bin/
# Expect mode bits like -rwxr-xr-x for both opencode-arm64 and opencode-x64
```

### Cleanup

```bash
# Delete the test tag and release if you want a clean history
git push origin --delete "$TAG"
gh release delete "$TAG" --yes   # if gh CLI is configured
git tag -d "$TAG"
```

✅ **Pass criteria:** workflow exits green; both ZIPs exist on the
release; macOS ZIP has executable POSIX binaries; Windows ZIP has the
two `.exe` files; both ZIPs contain the template under `config/`.

---

## Reset state after testing

```bash
# Optional but recommended before going back to "normal" use
rm -rf "$PLUGIN_DIR/runtime"
# Restore the system opencode binary if you renamed it during 10.2.
# Set "Prefer bundled binary" back to your preferred default in settings.
```
