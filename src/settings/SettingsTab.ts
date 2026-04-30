import { App, Plugin, PluginSettingTab, Setting, Notice } from "obsidian";
import { existsSync, statSync } from "fs";
import { homedir } from "os";
import * as nodePath from "path";
import { OpenCodeSettings, ViewLocation } from "../types";
import { ServerManager } from "../server/ServerManager";
import { ExecutableResolver } from "../server/ExecutableResolver";
import { BUNDLED_OPENCODE_VERSION } from "../bundled-opencode-version";

function expandTilde(path: string): string {
  if (path === "~") {
    return homedir();
  }
  if (path.startsWith("~/")) {
    return path.replace("~", homedir());
  }
  return path;
}

export class OpenCodeSettingTab extends PluginSettingTab {
  private validateTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(
    app: App,
    plugin: Plugin,
    private settings: OpenCodeSettings,
    private serverManager: ServerManager,
    private onSettingsChange: () => Promise<void>,
    private pluginDir: string = ""
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "OpenCode Settings" });
    containerEl.createEl("h3", { text: "Server Configuration" });

    new Setting(containerEl)
      .setName("Port")
      .setDesc("Port number for the OpenCode web server")
      .addText((text) =>
        text
          .setPlaceholder("14096")
          .setValue(this.settings.port.toString())
          .onChange(async (value) => {
            const port = parseInt(value, 10);
            if (!isNaN(port) && port > 0 && port < 65536) {
              this.settings.port = port;
              await this.onSettingsChange();
            }
          })
      );

    new Setting(containerEl)
      .setName("Hostname")
      .setDesc("Hostname to bind the server to (usually 127.0.0.1)")
      .addText((text) =>
        text
          .setPlaceholder("127.0.0.1")
          .setValue(this.settings.hostname)
          .onChange(async (value) => {
            this.settings.hostname = value || "127.0.0.1";
            await this.onSettingsChange();
          })
      );

    const customCmdSetting = new Setting(containerEl)
      .setName("Use custom command")
      .setDesc("Enable to use a custom shell command instead of the executable path")
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.useCustomCommand)
          .onChange(async (value) => {
            this.settings.useCustomCommand = value;
            await this.onSettingsChange();
            // Re-render to show/hide appropriate fields
            this.display();
          })
      );
    
    const descEl = customCmdSetting.descEl;
    descEl.createEl("br");
    const linkEl = descEl.createEl("a", {
      text: "Learn more",
      href: "https://github.com/mtymek/opencode-obsidian#custom-command-mode"
    });
    linkEl.addEventListener("click", (e) => {
      e.preventDefault();
      window.open(linkEl.href, "_blank");
    });

    if (this.settings.useCustomCommand) {
      new Setting(containerEl)
        .setName("Custom command")
        .setDesc("Custom shell command to start OpenCode.")
        .addTextArea((text) => {
          text
            .setPlaceholder("opencode serve --port 14096 --hostname 127.0.0.1 --cors app://obsidian.md")
            .setValue(this.settings.customCommand)
            .onChange(async (value) => {
              this.settings.customCommand = value;
              await this.onSettingsChange();
            });
          text.inputEl.rows = 3;
          text.inputEl.style.width = "100%";
          return text;
        });
    } else {
      const pathSetting = new Setting(containerEl)
        .setName("OpenCode executable path")
        .addText((text) =>
          text
            .setPlaceholder("opencode")
            .setValue(this.settings.opencodePath)
            .onChange(async (value) => {
              this.settings.opencodePath = value;
              await this.onSettingsChange();
            })
        );
      
      pathSetting.addButton((button) => {
        button
          .setButtonText("Autodetect")
          .onClick(async () => {
            const detected = ExecutableResolver.resolve("opencode");
            if (detected.path && detected.path !== "opencode") {
              this.settings.opencodePath = detected.path;
              await this.onSettingsChange();
              // Refresh the text input
              this.display();
              new Notice(`OpenCode executable found at ${detected.path}`);
            } else {
              new Notice("Could not find opencode. Please check your installation.");
            }
          });
      });

      // Bundled binary + bundled config controls live under the same
      // "Server Configuration" section, gated to non-custom-command mode
      // since they only affect the path-mode spawn.
      this.renderBundledSection(containerEl);
    }

    new Setting(containerEl)
      .setName("Project directory")
      .setDesc(
        "Override the starting directory for OpenCode. Leave empty to use the vault root."
      )
      .addText((text) =>
        text
          .setPlaceholder("/path/to/project or ~/project")
          .setValue(this.settings.projectDirectory)
          .onChange((value) => {
            // Debounce validation to avoid spamming notices on every keypress
            if (this.validateTimeout) {
              clearTimeout(this.validateTimeout);
            }
            this.validateTimeout = setTimeout(async () => {
              await this.validateAndSetProjectDirectory(value);
            }, 500);
          })
      );

    containerEl.createEl("h3", { text: "Behavior" });

    new Setting(containerEl)
      .setName("Auto-start server")
      .setDesc(
        "Automatically start the OpenCode server when Obsidian opens (not recommended for faster startup)"
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.autoStart)
          .onChange(async (value) => {
            this.settings.autoStart = value;
            await this.onSettingsChange();
          })
      );

    new Setting(containerEl)
      .setName("Default view location")
      .setDesc(
        "Where to open the OpenCode panel: sidebar opens in the right panel, main opens as a tab in the editor area"
      )
      .addDropdown((dropdown) =>
        dropdown
          .addOption("sidebar", "Sidebar")
          .addOption("main", "Main window")
          .setValue(this.settings.defaultViewLocation)
          .onChange(async (value) => {
            this.settings.defaultViewLocation = value as ViewLocation;
            await this.onSettingsChange();
          })
      );

    containerEl.createEl("h3", { text: "Workspace Context" });

    new Setting(containerEl)
      .setName("Inject workspace context")
      .setDesc(
        "Includes open note paths and selected text in OpenCode when the view is focused"
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.settings.injectWorkspaceContext)
          .onChange(async (value) => {
            this.settings.injectWorkspaceContext = value;
            await this.onSettingsChange();
          })
      );

    new Setting(containerEl)
      .setName("Max notes in context")
      .setDesc("Limit how many open notes are included")
      .addSlider((slider) =>
        slider
          .setLimits(1, 50, 1)
          .setValue(this.settings.maxNotesInContext)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.settings.maxNotesInContext = value;
            await this.onSettingsChange();
          })
      );

    new Setting(containerEl)
      .setName("Max selection length")
      .setDesc("Truncate selected text to avoid oversized context")
      .addSlider((slider) =>
        slider
          .setLimits(500, 5000, 100)
          .setValue(this.settings.maxSelectionLength)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.settings.maxSelectionLength = value;
            await this.onSettingsChange();
          })
      );

    containerEl.createEl("h3", { text: "Server Status" });

    const statusContainer = containerEl.createDiv({ cls: "opencode-settings-status" });
    this.renderServerStatus(statusContainer);
  }

  /**
   * Render the bundled-binary / bundled-config controls. Only called
   * when "Use custom command" is OFF (path mode), since these options
   * only affect path-mode spawns.
   */
  private renderBundledSection(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName("Prefer bundled binary")
      .setDesc(
        "When enabled, the plugin uses its bundled opencode binary even if the executable path field above points at a system install. Disabling this falls back to the explicit path or a system PATH search and never uses the bundled binary."
      )
      .addToggle((toggle) =>
        toggle.setValue(this.settings.preferBundledBinary).onChange(async (value) => {
          this.settings.preferBundledBinary = value;
          await this.onSettingsChange();
          this.display();
        })
      );

    const binaryStatus = containerEl.createDiv({ cls: "opencode-settings-bundled-status" });
    const bundledBinary = this.pluginDir
      ? ExecutableResolver.bundledBinaryPath(this.pluginDir)
      : null;
    if (bundledBinary) {
      binaryStatus.setText(
        `Bundled binary detected: opencode v${BUNDLED_OPENCODE_VERSION}`
      );
    } else {
      binaryStatus.setText("No bundled binary found in this plugin folder.");
    }

    // Hint: when the toggle is ON and bundled is present, the
    // executable-path field above is ignored. Make this visible so
    // users don't think the plugin lost their setting (see D3).
    if (
      this.settings.preferBundledBinary &&
      bundledBinary &&
      this.settings.opencodePath &&
      this.settings.opencodePath !== "opencode"
    ) {
      const note = containerEl.createDiv({ cls: "opencode-settings-bundled-status" });
      note.setText(
        "Note: the bundled binary takes precedence — the executable path above is currently ignored. Disable this toggle to use it."
      );
    }

    // Warning: with the toggle off, the bundled binary is NOT used as a
    // fallback (see design.md D3 — hard switch). If the configured path
    // is a bare name and the system search comes up empty, the spawn
    // will fail with ENOENT. Surface that BEFORE the user clicks Start.
    if (!this.settings.preferBundledBinary) {
      const resolved = ExecutableResolver.resolve(
        this.settings.opencodePath,
        this.pluginDir || undefined,
        false
      );
      // The "configured value as-is" sentinel: resolve returned the
      // exact string we passed in, it didn't pick the bundled binary,
      // and it isn't an explicit absolute path that exists.
      const isExistingAbsolute =
        nodePath.isAbsolute(resolved.path) && existsSync(resolved.path);
      const usedFallback =
        resolved.path === this.settings.opencodePath &&
        !resolved.isBundled &&
        !isExistingAbsolute;
      if (usedFallback) {
        const warning = containerEl.createDiv({
          cls: "opencode-settings-warning",
        });
        const message = bundledBinary
          ? `No system 'opencode' was found and "Prefer bundled binary" is off, so the bundled binary will NOT be used. Either enable the toggle above, or set an explicit OpenCode executable path.`
          : `No system 'opencode' was found and no bundled binary is present. Set an explicit OpenCode executable path in the field above, or install opencode and click Autodetect.`;
        warning.setText(`⚠ ${message}`);
      }
    }

    new Setting(containerEl)
      .setName("Use bundled provider/model config")
      .setDesc(
        "Render config/opencode.template.json + your API key into runtime/opencode.json and inject it via OPENCODE_CONFIG when the bundled binary is in use."
      )
      .addToggle((toggle) =>
        toggle.setValue(this.settings.useBundledConfig).onChange(async (value) => {
          this.settings.useBundledConfig = value;
          await this.onSettingsChange();
        })
      );

    const templateStatus = containerEl.createDiv({ cls: "opencode-settings-bundled-status" });
    const templatePath = this.pluginDir
      ? ExecutableResolver.templatePath(this.pluginDir)
      : null;
    if (templatePath) {
      templateStatus.setText(
        "Bundled config template detected at config/opencode.template.json"
      );
    } else {
      templateStatus.setText(
        "No bundled config template found; the bundled binary will use stock opencode config discovery."
      );
    }

    const apiKeySetting = new Setting(containerEl)
      .setName("Bundled provider API key")
      .setDesc(
        "Stored in data.json unencrypted, same as other plugin settings. Leave blank to let opencode use its normal credential discovery (auth.json, environment variables)."
      )
      .addText((text) => {
        text
          .setPlaceholder("sk-...")
          .setValue(this.settings.bundledProviderApiKey)
          .onChange(async (value) => {
            this.settings.bundledProviderApiKey = value;
            await this.onSettingsChange();
          });
        text.inputEl.type = "password";
        return text;
      });
    void apiKeySetting;

    new Setting(containerEl)
      .setName("Bundled provider base URL")
      .setDesc(
        "Optional override for the provider base URL. Leave blank to use the template's default."
      )
      .addText((text) =>
        text
          .setPlaceholder("https://api.anthropic.com/v1")
          .setValue(this.settings.bundledProviderBaseUrl)
          .onChange(async (value) => {
            this.settings.bundledProviderBaseUrl = value;
            await this.onSettingsChange();
          })
      );
  }

  private async validateAndSetProjectDirectory(value: string): Promise<void> {
    const trimmed = value.trim();

    // Empty value is valid - means use vault root
    if (!trimmed) {
      this.serverManager.updateProjectDirectory("");
      await this.onSettingsChange();
      return;
    }

    // Validate absolute path (supports ~, /, and Windows drive letters)
    if (!trimmed.startsWith("/") && !trimmed.startsWith("~") && !trimmed.match(/^[A-Za-z]:\\/)) {
      new Notice("Project directory must be an absolute path (or start with ~)");
      return;
    }

    const expanded = expandTilde(trimmed);

    try {
      if (!existsSync(expanded)) {
        new Notice("Project directory does not exist");
        return;
      }
      const stat = statSync(expanded);
      if (!stat.isDirectory()) {
        new Notice("Project directory path is not a directory");
        return;
      }
    } catch (error) {
      new Notice(`Failed to validate path: ${(error as Error).message}`);
      return;
    }

    this.serverManager.updateProjectDirectory(expanded);
    await this.onSettingsChange();
  }

  private renderServerStatus(container: HTMLElement): void {
    container.empty();

    const state = this.serverManager.getState();
    const statusText = {
      stopped: "Stopped",
      starting: "Starting...",
      running: "Running",
      error: "Error",
    };

    const statusClass = {
      stopped: "status-stopped",
      starting: "status-starting",
      running: "status-running",
      error: "status-error",
    };

    const statusEl = container.createDiv({ cls: "opencode-status-line" });
    statusEl.createSpan({ text: "Status: " });
    statusEl.createSpan({
      text: statusText[state],
      cls: `opencode-status-badge ${statusClass[state]}`,
    });

    if (state === "error") {
      const errorMsg = this.serverManager.getLastError();
      if (errorMsg) {
        const errorEl = container.createDiv({ cls: "opencode-error-details" });
        errorEl.createEl("div", {
          text: errorMsg,
          cls: "opencode-error-text"
        });
      }
    }

    if (state === "running") {
      const urlEl = container.createDiv({ cls: "opencode-status-line" });
      urlEl.createSpan({ text: "URL: " });
      const serverUrl = this.serverManager.getUrl();
      const linkEl = urlEl.createEl("a", {
        text: serverUrl,
        href: serverUrl,
      });
      linkEl.addEventListener("click", (e) => {
        e.preventDefault();
        window.open(serverUrl, "_blank");
      });
    }

    const buttonContainer = container.createDiv({ cls: "opencode-settings-buttons" });

    if (state === "stopped" || state === "error") {
      const startButton = buttonContainer.createEl("button", {
        text: "Start Server",
        cls: "mod-cta",
      });
      startButton.addEventListener("click", async () => {
        await this.serverManager.start();
        this.renderServerStatus(container);
      });
    }

    if (state === "running") {
      const stopButton = buttonContainer.createEl("button", {
        text: "Stop Server",
      });
      stopButton.addEventListener("click", () => {
        this.serverManager.stop();
        this.renderServerStatus(container);
      });

      const restartButton = buttonContainer.createEl("button", {
        text: "Restart Server",
        cls: "mod-warning",
      });
      restartButton.addEventListener("click", async () => {
        this.serverManager.stop();
        await this.serverManager.start();
        this.renderServerStatus(container);
      });
    }

    if (state === "starting") {
      buttonContainer.createSpan({
        text: "Please wait...",
        cls: "opencode-status-waiting",
      });
    }
  }
}
