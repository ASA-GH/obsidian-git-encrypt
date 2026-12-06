import type GitEncryptPlugin from "../main";

/** Normalizes a vault-relative path or glob pattern for comparison. */
function normalize(value: string): string {
  return value.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+|\/+$/g, "");
}

/** Checks whether a path equals a directory or lies below it. */
function isWithinDirectory(filepath: string, directory: string): boolean {
  return filepath === directory || filepath.startsWith(`${directory}/`);
}

/** Converts a glob with * and ** wildcards into an anchored regular expression. */
function globToRegExp(pattern: string): RegExp {
  let source = "";
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index]!;
    if (char === "*" && pattern[index + 1] === "*") {
      source += ".*";
      index++;
    } else if (char === "*") {
      source += "[^/]*";
    } else {
      source += /[\\^$.|?+()[\]{}]/.test(char) ? `\\${char}` : char;
    }
  }
  return new RegExp(`^${source}$`);
}

/**
 * Checks whether a vault-relative file is excluded by configDir or glob patterns.
 *
 * @param filepath - Vault-relative Markdown file path.
 * @param patterns - Exclusion globs from plugin settings.
 * @param configDir - Actual Obsidian configuration directory for the current vault.
 * @returns True when the file must not be staged.
 */
export function isVaultFileExcluded(
  filepath: string,
  patterns: string[],
  configDir: string,
): boolean {
  const normalizedPath = normalize(filepath);
  const normalizedConfigDir = normalize(configDir);
  if (normalizedConfigDir && isWithinDirectory(normalizedPath, normalizedConfigDir)) {
    return true;
  }

  const basename = normalizedPath.split("/").pop() ?? normalizedPath;
  return patterns.some((rawPattern) => {
    const pattern = normalize(rawPattern);
    if (!pattern) return false;
    if (!pattern.includes("*")) {
      return isWithinDirectory(normalizedPath, pattern) || basename === pattern;
    }
    const regex = globToRegExp(pattern);
    return regex.test(normalizedPath) || regex.test(basename);
  });
}

/**
 * Resolves the real desktop vault root used as the Git working tree.
 *
 * @param plugin - Main plugin instance with the current vault.
 * @returns The absolute vault root supplied by Obsidian's filesystem adapter.
 * @throws {Error} If the adapter cannot provide a root path.
 */
export function getVaultRoot(plugin: GitEncryptPlugin): string {
  const adapter = plugin.app.vault.adapter as { getBasePath?: () => string };
  if (typeof adapter.getBasePath !== "function") {
    throw new Error("Obsidian vault adapter does not expose getBasePath()");
  }
  const root = adapter.getBasePath();
  if (typeof root !== "string" || !root.trim()) {
    throw new Error("Obsidian vault root is empty");
  }
  return root;
}

/**
 * Collects Markdown files eligible for staging after configDir and exclude filters.
 *
 * @param plugin - Main plugin instance with vault and exclusion settings.
 * @returns Vault-relative Markdown paths that the consumer may stage.
 */
export function collectVaultMarkdownFiles(plugin: GitEncryptPlugin): string[] {
  const patterns = plugin.settings.excludePatterns
    .split(/[\n,]+/)
    .map((pattern) => pattern.trim())
    .filter(Boolean);
  const configDir = plugin.app.vault.configDir;

  return plugin.app.vault.getMarkdownFiles()
    .map((file) => file.path)
    .filter((filepath) => !isVaultFileExcluded(filepath, patterns, configDir));
}
