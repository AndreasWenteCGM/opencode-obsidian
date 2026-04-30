/**
 * The upstream opencode version this plugin release is built against.
 *
 * This is the single source of truth used by:
 * - The release workflow, which downloads matching upstream binaries
 *   from https://github.com/sst/opencode/releases/download/v<version>/.
 * - The settings UI, which displays the bundled version when a bundled
 *   binary is detected in the plugin folder.
 *
 * Bumping this constant + cutting a new tag is the entire upgrade path.
 */
export const BUNDLED_OPENCODE_VERSION = "1.14.30";
