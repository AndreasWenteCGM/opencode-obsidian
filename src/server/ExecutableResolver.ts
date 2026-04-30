import { existsSync, statSync } from "fs";
import { homedir, platform } from "os";
import { join, basename, isAbsolute } from "path";
import { execSync } from "child_process";

/**
 * Result of resolving the opencode executable.
 *
 * `isBundled` is true if and only if the resolved `path` is the
 * plugin-local `<pluginDir>/bin/opencode-<arch>[.exe]` file. Bundled-mode
 * behavior (e.g. config injection in `ServerManager`) keys off this flag
 * so the path comparison lives in exactly one place.
 */
export interface ResolvedExecutable {
  path: string;
  isBundled: boolean;
}

/**
 * Resolves the opencode executable path across different platforms.
 *
 * `preferBundled` is a HARD SWITCH that outranks every other input
 * (see design.md D3):
 *
 *   - `preferBundled === true` → if a bundled binary exists, it is
 *     ALWAYS chosen, even when the user has set an explicit absolute
 *     `opencodePath`. The explicit path / system search are only
 *     consulted as fallbacks when no bundled binary is present.
 *     Order: bundled binary → explicit absolute path → system search →
 *     configured value as-is.
 *   - `preferBundled === false` → bundled binary is NEVER returned,
 *     even as a last-resort fallback.
 *     Order: explicit absolute path → system search → configured value
 *     as-is.
 *
 * Rationale: a toggle named "Prefer bundled binary" must actually
 * switch binaries when flipped. If an explicit path could silently win
 * over the toggle, the UI control would lie to the user.
 */
export class ExecutableResolver {
  /**
   * Resolve the executable path based on configuration, platform, and
   * the user's bundled-binary preference.
   *
   * @param configuredPath The path configured in settings (e.g.
   *   `"opencode"` or `"/path/to/opencode"`).
   * @param pluginDir Optional absolute plugin folder used to locate the
   *   bundled binary. When undefined, the bundled step is skipped.
   * @param preferBundled When true, the bundled binary is preferred over
   *   a system PATH match.
   */
  static resolve(
    configuredPath: string,
    pluginDir?: string,
    preferBundled = false
  ): ResolvedExecutable {
    const execName = basename(configuredPath) || configuredPath;
    const bundledPath = pluginDir ? this.bundledBinaryPath(pluginDir) : null;

    if (preferBundled) {
      // 1a. Bundled binary outranks EVERYTHING when the toggle is on.
      //     This is what makes the toggle's name honest: flipping it
      //     to "on" actually switches binaries, regardless of an
      //     existing absolute path in `opencodePath`.
      if (bundledPath) {
        console.log("[OpenCode] Using bundled binary at:", bundledPath);
        return { path: bundledPath, isBundled: true };
      }

      // 1b. Bundled missing — fall back to explicit path then system.
      if (isAbsolute(configuredPath) && existsSync(configuredPath)) {
        return { path: configuredPath, isBundled: false };
      }
      const systemHit = this.findOnSystem(execName);
      if (systemHit) {
        console.log("[OpenCode] Found executable at:", systemHit);
        return { path: systemHit, isBundled: false };
      }
    } else {
      // 2. Hard switch: bundled is OFF. Only the user's explicit path
      //    or the system search may be returned.
      if (isAbsolute(configuredPath) && existsSync(configuredPath)) {
        return { path: configuredPath, isBundled: false };
      }
      const systemHit = this.findOnSystem(execName);
      if (systemHit) {
        console.log("[OpenCode] Found executable at:", systemHit);
        return { path: systemHit, isBundled: false };
      }
    }

    // 3. Fallback: let spawn fail naturally.
    console.log(
      "[OpenCode] Executable not found in common paths, using configured:",
      configuredPath
    );
    return { path: configuredPath, isBundled: false };
  }

  /**
   * Combined system search: first walk the well-known per-platform
   * directories (cheap, sync), then fall back to the OS resolver
   * (`where` on Windows, `which` on POSIX) so PATH-installed binaries
   * are honored even when they live in a directory we don't probe.
   */
  private static findOnSystem(execName: string): string | null {
    const dirHit = this.searchSystemDirectories(execName);
    if (dirHit) {
      return dirHit;
    }
    return this.resolveFromPath(execName);
  }

  /**
   * Filename of the bundled binary for the current platform/arch, e.g.
   * `opencode-arm64`, `opencode-x64`, `opencode-x64.exe`.
   */
  static bundledBinaryFilename(): string {
    const arch = process.arch === "arm64" ? "arm64" : "x64";
    const ext = process.platform === "win32" ? ".exe" : "";
    return `opencode-${arch}${ext}`;
  }

  /**
   * Absolute path to the bundled binary if it exists in the plugin
   * folder, otherwise `null`.
   */
  static bundledBinaryPath(pluginDir: string): string | null {
    if (!pluginDir) {
      return null;
    }
    const candidate = join(pluginDir, "bin", this.bundledBinaryFilename());
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // fall through
    }
    return null;
  }

  /**
   * Absolute path to the bundled config template if it exists in the
   * plugin folder, otherwise `null`.
   */
  static templatePath(pluginDir: string): string | null {
    if (!pluginDir) {
      return null;
    }
    const candidate = join(pluginDir, "config", "opencode.template.json");
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // fall through
    }
    return null;
  }

  /**
   * Check if executable exists in PATH
   * @param execName Name of executable to search for
   * @returns Full path if found in PATH, null otherwise
   */
  static resolveFromPath(execName: string): string | null {
    try {
      // Use 'which' on Unix systems, 'where' on Windows
      const command = platform() === "win32" ? "where" : "which";
      const result = execSync(`${command} "${execName}"`, { encoding: "utf-8", stdio: ["pipe", "pipe", "ignore"] });
      const path = result.trim().split("\n")[0];
      if (path && existsSync(path)) {
        return path;
      }
    } catch {
      // Command not found in PATH
    }
    return null;
  }

  /**
   * Walk the per-platform candidate directories and return the first
   * existing match for `execName`, or null.
   *
   * On Windows, each candidate directory is probed against every
   * extension in `PATHEXT` (defaults to `.COM;.EXE;.BAT;.CMD`). If the
   * basename already carries an extension we honor it as-is (and still
   * also try the bare name, e.g. for Scoop shims that ship as `.cmd`).
   */
  private static searchSystemDirectories(execName: string): string | null {
    const searchDirs = this.getSearchDirectories();
    const candidates = this.expandWithExtensions(execName);
    for (const dir of searchDirs) {
      for (const candidate of candidates) {
        const fullPath = join(dir, candidate);
        if (existsSync(fullPath)) {
          return fullPath;
        }
      }
    }
    return null;
  }

  /**
   * Expand an executable basename into the list of filenames to probe.
   *
   * - On POSIX, returns `[execName]` unchanged (no extension dance).
   * - On Windows, returns:
   *   - `[execName]` (in case the user already typed `opencode.exe` or
   *     the directory holds a no-extension file like a Bun-shim);
   *   - `<execName><ext>` for every entry in `PATHEXT`.
   *
   * Order matters — earlier entries win in `searchSystemDirectories`,
   * which mirrors the order Windows itself uses when resolving
   * commands.
   */
  private static expandWithExtensions(execName: string): string[] {
    if (platform() !== "win32") {
      return [execName];
    }

    const candidates: string[] = [execName];

    // Read PATHEXT from the env, falling back to the documented default.
    const pathext =
      process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC";
    const extensions = pathext
      .split(";")
      .map((e) => e.trim())
      .filter((e) => e.length > 0);

    // Avoid duplicating the extension if the user already typed one.
    const lower = execName.toLowerCase();
    const alreadyHasExt = extensions.some((ext) => lower.endsWith(ext.toLowerCase()));

    if (!alreadyHasExt) {
      for (const ext of extensions) {
        candidates.push(`${execName}${ext}`);
      }
    }

    return candidates;
  }

  /**
   * Get platform-specific directories to search for executables.
   */
  private static getSearchDirectories(): string[] {
    const currentPlatform = platform();
    const homeDir = homedir();
    const searchDirs: string[] = [];

    if (currentPlatform === "linux" || currentPlatform === "darwin") {
      // User directories
      searchDirs.push(
        join(homeDir, ".local", "bin"),
        join(homeDir, ".opencode", "bin"),
        join(homeDir, ".bun", "bin"),
        join(homeDir, ".npm-global", "bin")
      );

      // nvm directories (expand wildcard)
      const nvmDirs = this.expandNvmDirectories(homeDir);
      searchDirs.push(...nvmDirs);

      // System directories
      searchDirs.push("/usr/local/bin", "/usr/bin");

      // macOS-specific directories
      if (currentPlatform === "darwin") {
        searchDirs.push("/opt/homebrew/bin");
      }
    } else if (currentPlatform === "win32") {
      // Windows directories with environment variable expansion.
      const localAppData = process.env.LOCALAPPDATA || join(homeDir, "AppData", "Local");
      const appData = process.env.APPDATA || join(homeDir, "AppData", "Roaming");
      const userProfile = process.env.USERPROFILE || homeDir;
      const programFiles = process.env.ProgramFiles || "C:\\Program Files";
      const programFilesX86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
      const chocoInstall = process.env.ChocolateyInstall || "C:\\ProgramData\\chocolatey";

      searchDirs.push(
        // opencode's own installer
        join(localAppData, "opencode", "bin"),
        // Bun-installed binaries
        join(userProfile, ".bun", "bin"),
        // mirror of POSIX `~/.local/bin` for users who use it
        join(userProfile, ".local", "bin"),
        // npm global (npm install -g)
        join(appData, "npm"),
        // Scoop shims
        join(userProfile, "scoop", "shims"),
        // Chocolatey
        join(chocoInstall, "bin"),
        // Per-machine installer locations
        join(programFiles, "opencode"),
        join(programFiles, "opencode", "bin"),
        join(programFilesX86, "opencode"),
        join(programFilesX86, "opencode", "bin")
      );
    }

    return searchDirs;
  }

  /**
   * Expand nvm wildcard directories
   * Searches ~/.nvm/versions/node/ for installed versions
   */
  private static expandNvmDirectories(homeDir: string): string[] {
    const nvmBaseDir = join(homeDir, ".nvm", "versions", "node");
    const nvmDirs: string[] = [];

    try {
      if (existsSync(nvmBaseDir)) {
        const { readdirSync } = require("fs");
        const versions = readdirSync(nvmBaseDir, { withFileTypes: true });
        for (const version of versions) {
          if (version.isDirectory()) {
            nvmDirs.push(join(nvmBaseDir, version.name, "bin"));
          }
        }
      }
    } catch {
      // nvm directory doesn't exist or is not accessible
    }

    return nvmDirs;
  }
}
