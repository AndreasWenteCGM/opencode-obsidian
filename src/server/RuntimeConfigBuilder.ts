import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "fs";
import { join, dirname } from "path";

/**
 * Inputs to {@link RuntimeConfigBuilder.build}.
 */
export interface RuntimeConfigInputs {
  /** Absolute plugin directory (the folder under `.obsidian/plugins/`). */
  pluginDir: string;
  /** API key to inject under `provider.<id>.options.apiKey`. Empty string omits the field entirely. */
  apiKey: string;
  /** Optional override for `provider.<id>.options.baseURL`. Empty string preserves the template's value. */
  baseUrlOverride: string;
}

/**
 * Renders the runtime opencode config from the bundled template plus the
 * user's settings, on every server start in bundled mode.
 *
 * The template at `<pluginDir>/config/opencode.template.json` is the
 * source of truth for the default provider, model, and base URL. The
 * builder applies the user's API key (if any) and base URL override (if
 * any) under the *single* provider's `options` key, writes the result to
 * `<pluginDir>/runtime/opencode.json` (mode `0600` on POSIX), and returns
 * the absolute path so `ServerManager` can set `OPENCODE_CONFIG`.
 *
 * Any failure in this pipeline (missing template, parse error, multi-
 * provider template, write error) returns `null` after a single
 * diagnostic log line. The caller spawns the binary without
 * `OPENCODE_CONFIG` in that case.
 */
export class RuntimeConfigBuilder {
  /**
   * @returns true if `<pluginDir>/config/opencode.template.json` exists.
   */
  static templateExists(pluginDir: string): boolean {
    if (!pluginDir) {
      return false;
    }
    return existsSync(join(pluginDir, "config", "opencode.template.json"));
  }

  /**
   * Render the runtime config to `<pluginDir>/runtime/opencode.json`.
   *
   * @returns The absolute path of the rendered file, or `null` on any
   *   failure (template missing, parse error, zero/multi provider, write
   *   error). Failures emit exactly one diagnostic log line.
   */
  static build(inputs: RuntimeConfigInputs): string | null {
    const templatePath = join(inputs.pluginDir, "config", "opencode.template.json");
    const outPath = join(inputs.pluginDir, "runtime", "opencode.json");

    // 1. Template missing.
    if (!existsSync(templatePath)) {
      console.warn(
        `[OpenCode] Bundled config template not found at ${templatePath}; skipping runtime config injection`
      );
      return null;
    }

    // 2. Read + parse.
    let parsed: any;
    try {
      const raw = readFileSync(templatePath, "utf-8");
      parsed = JSON.parse(raw);
    } catch (err) {
      console.warn(
        `[OpenCode] Failed to parse bundled config template at ${templatePath}: ${(err as Error).message}`
      );
      return null;
    }

    // 3. Validate exactly one provider.
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !parsed.provider ||
      typeof parsed.provider !== "object"
    ) {
      console.warn(
        `[OpenCode] Bundled config template at ${templatePath} is missing a 'provider' object; skipping runtime config injection`
      );
      return null;
    }
    const providerKeys = Object.keys(parsed.provider);
    if (providerKeys.length !== 1) {
      console.warn(
        `[OpenCode] Bundled config template at ${templatePath} must define exactly one provider (found ${providerKeys.length}); skipping runtime config injection`
      );
      return null;
    }
    const providerId = providerKeys[0];

    // 4. Apply overrides under the single provider's options.
    const providerEntry = parsed.provider[providerId];
    if (!providerEntry || typeof providerEntry !== "object") {
      parsed.provider[providerId] = {};
    }
    const options = (parsed.provider[providerId].options =
      parsed.provider[providerId].options &&
      typeof parsed.provider[providerId].options === "object"
        ? parsed.provider[providerId].options
        : {});

    if (inputs.apiKey && inputs.apiKey.length > 0) {
      options.apiKey = inputs.apiKey;
    } else {
      // Make sure no stale apiKey leaks through if the template ever had
      // one. (The committed template MUST NOT, but we are defensive.)
      if ("apiKey" in options) {
        delete options.apiKey;
      }
    }

    if (inputs.baseUrlOverride && inputs.baseUrlOverride.length > 0) {
      options.baseURL = inputs.baseUrlOverride;
    }
    // else: leave the template's baseURL intact.

    // 5. Write to disk with secure perms on POSIX.
    try {
      mkdirSync(dirname(outPath), { recursive: true });
      const isWindows = process.platform === "win32";
      const writeOptions: { encoding: BufferEncoding; mode?: number } = {
        encoding: "utf-8",
      };
      if (!isWindows) {
        writeOptions.mode = 0o600;
      }
      writeFileSync(outPath, JSON.stringify(parsed, null, 2), writeOptions);
      if (!isWindows) {
        // `mode` on writeFileSync only applies when creating the file;
        // re-chmod is cheap and guarantees `0600` even on overwrite.
        try {
          chmodSync(outPath, 0o600);
        } catch {
          // best-effort; file is already written
        }
      }
    } catch (err) {
      console.warn(
        `[OpenCode] Failed to write runtime config to ${outPath}: ${(err as Error).message}`
      );
      return null;
    }

    return outPath;
  }
}
