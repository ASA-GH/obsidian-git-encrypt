import { describe, expect, it } from "vitest";
import type GitEncryptPlugin from "../src/main";
import {
  collectVaultMarkdownFiles,
  getVaultRoot,
  isVaultFileExcluded,
} from "../src/services/vaultFiles";

/**
 * Creates a plugin double with Markdown files and exclusion settings.
 *
 * @param filepaths - Markdown paths exposed by the mock Vault.
 * @param configDir - Configuration directory for the current vault.
 * @returns A plugin-compatible test double.
 */
function createPlugin(filepaths: string[], configDir = ".obsidian"): GitEncryptPlugin {
  return {
    settings: { excludePatterns: ".obsidian\n.trash\ntemp.*" },
    app: {
      vault: {
        configDir,
        adapter: { getBasePath: () => "/actual/vault" },
        getMarkdownFiles: () => filepaths.map((path) => ({ path })),
      },
    },
  } as unknown as GitEncryptPlugin;
}

describe("vault file selection", () => {
  /** Verifies the real adapter root is used instead of the deprecated localPath. */
  it("resolves the actual vault root through the adapter", () => {
    expect(getVaultRoot(createPlugin([]))).toBe("/actual/vault");
  });

  /** Verifies configDir, trash, and temporary files are excluded from staging. */
  it("excludes configuration, trash, and temporary notes", () => {
    const plugin = createPlugin([
      "note.md",
      ".obsidian/config.md",
      ".trash/deleted.md",
      "temp.md",
      "folder/temp.md",
      "folder/keep.md",
    ]);

    expect(collectVaultMarkdownFiles(plugin)).toEqual(["note.md", "folder/keep.md"]);
  });

  /** Verifies exclusions match exact paths and basenames without substring false positives. */
  it.each([
    [".obsidian", ".obsidian", true],
    ["nested/file.md", ".obsidian", false],
    ["nested/.obsidian/file.md", ".obsidian", false],
    ["nested/.obsidian", ".obsidian", true],
    ["folder/temp.md", "temp.*", true],
    ["folder/temp.txt", "temp.*", true],
    ["folder/keep.md", "temp.*", false],
    ["fixtures/secret/note.md", "fixtures/**", true],
    ["other/note.md", "fixtures/**", false],
  ])("evaluates %s against %s", (filepath, pattern, expected) => {
    expect(isVaultFileExcluded(filepath, [pattern], ".obsidian")).toBe(expected);
  });

  /** Verifies the actual configDir is excluded even when it differs from .obsidian. */
  it("uses the vault's actual configDir", () => {
    const plugin = createPlugin(["note.md", ".config/custom.md"], ".config");

    expect(collectVaultMarkdownFiles(plugin)).toEqual(["note.md"]);
  });
});
