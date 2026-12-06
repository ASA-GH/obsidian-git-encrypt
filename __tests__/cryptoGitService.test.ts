import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CryptoGitManager } from "git-remote-crypto";
import type GitEncryptPlugin from "../src/main";
import {
  getCryptoGitService,
  resetCryptoGitServiceForTests,
} from "../src/services/cryptoGitService";
import nodePath from "node:path";

const mockGetModule = vi.fn<(...args: string[]) => unknown>();

vi.mock("../src/services/nodeContext", () => ({
  getModule: (...args: string[]) => mockGetModule(...args),
}));

/** Creates a manager double with spies for every public operation. */
function createMockManager(): CryptoGitManager {
  return {
    addProfile: vi.fn(),
    init: vi.fn(),
    clone: vi.fn(),
    add: vi.fn(),
    commit: vi.fn().mockResolvedValue("commit-oid"),
    pull: vi.fn(),
    push: vi.fn(),
    removeProfile: vi.fn(),
    getProfile: vi.fn(),
    getProfileFs: vi.fn(),
  };
}

/** Creates a plugin with a real vault root, Markdown files, and HTTPS settings. */
function createPlugin(): GitEncryptPlugin {
  return {
    settings: {
      transportType: "https",
      repositoryUrl: "https://example.com/repo.git",
      localPath: ".git-encrypted",
      branch: "main",
      remoteName: "origin",
      httpUsername: "test-user",
      httpToken: "test-token",
      excludePatterns: ".obsidian\n.trash\ntemp.*",
      authorName: "Test Author",
      authorEmail: "author@example.com",
    },
    app: {
      vault: {
        configDir: ".obsidian",
        adapter: { getBasePath: () => "/actual/vault" },
        getMarkdownFiles: () => [
          { path: "note.md" },
          { path: ".obsidian/config.md" },
          { path: ".trash/deleted.md" },
          { path: "temp.md" },
          { path: "folder/temp.md" },
          { path: "folder/keep.md" },
        ],
      },
      workspace: { trigger: vi.fn() },
    },
  } as unknown as GitEncryptPlugin;
}

describe("CryptoGitService", () => {
  let manager: CryptoGitManager;
  let remoteInfo: ReturnType<typeof vi.fn>;
  let access: ReturnType<typeof vi.fn>;
  let createContext: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    resetCryptoGitServiceForTests();
    vi.clearAllMocks();
    manager = createMockManager();
    remoteInfo = vi.fn().mockResolvedValue({ heads: { main: "remote-oid" } });
    access = vi.fn().mockResolvedValue(undefined);
    createContext = vi.fn(() => manager);

    mockGetModule.mockImplementation((name: string) => {
      if (name === "git-remote-crypto") {
        return {
          createCryptoGitContext: createContext,
          importMasterKey: vi.fn().mockResolvedValue({ mock: "master-key" }),
        };
      }
      if (name === "isomorphic-git") return { getRemoteInfo: remoteInfo };
      if (name === "isomorphic-git/http/node") return { default: {} };
      if (name === "fs") return { promises: { access } };
      if (name === "path") return nodePath;
      return null;
    });
  });

  /** Verifies existing repositories use the actual vault root and skip remote inspection. */
  it("initializes an existing vault repository with the new profile contract", async () => {
    const plugin = createPlugin();
    const service = getCryptoGitService();
    await service.loadKey("00".repeat(32));

    const result = await service.initRepo(plugin);

    expect(result).toEqual({ success: true, message: "Repository ready." });
    expect(remoteInfo).not.toHaveBeenCalled();
    expect(manager.addProfile).toHaveBeenCalledWith(expect.objectContaining({
      dir: "/actual/vault",
      runtime: "node",
      masterKey: expect.any(Object),
      transport: { type: "https", username: "test-user", token: "test-token" },
    }));
    expect(manager.init).toHaveBeenCalledWith("git-encrypt-vault");
    expect(manager.clone).not.toHaveBeenCalled();
  });

  /** Verifies a missing local repository with remote history is cloned and decrypted. */
  it("clones when local metadata is missing and remote has history", async () => {
    access.mockRejectedValue(new Error("missing"));
    const plugin = createPlugin();
    const service = getCryptoGitService();
    await service.loadKey("00".repeat(32));

    const result = await service.initRepo(plugin);

    expect(result).toEqual({ success: true, message: "Repository cloned and decrypted." });
    expect(remoteInfo).toHaveBeenCalledOnce();
    expect(manager.clone).toHaveBeenCalledWith("git-encrypt-vault");
  });

  /** Verifies an empty remote is initialized instead of cloned. */
  it("initializes when the remote has no heads", async () => {
    access.mockRejectedValue(new Error("missing"));
    remoteInfo.mockResolvedValue({ heads: {} });
    const plugin = createPlugin();
    const service = getCryptoGitService();
    await service.loadKey("00".repeat(32));

    const result = await service.initRepo(plugin);

    expect(result).toEqual({ success: true, message: "Repository initialized." });
    expect(manager.init).toHaveBeenCalledWith("git-encrypt-vault");
    expect(manager.clone).not.toHaveBeenCalled();
  });

  /** Verifies only eligible vault Markdown files are staged with the configured author. */
  it("stages only eligible notes and applies exclude patterns", async () => {
    const plugin = createPlugin();
    const service = getCryptoGitService();
    await service.loadKey("00".repeat(32));

    const result = await service.cryptoCommit(plugin, "test commit");

    expect(result).toEqual({
      success: true,
      output: "commit-oid",
      message: "Committed: commit-oid",
    });
    expect(manager.add).toHaveBeenCalledWith("git-encrypt-vault", [
      "note.md",
      "folder/keep.md",
    ]);
    expect(manager.commit).toHaveBeenCalledWith("git-encrypt-vault", "test commit", {
      name: "Test Author",
      email: "author@example.com",
    });
  });

  /** Verifies pull updates the vault view after successful decryption. */
  it("refreshes the vault after pull", async () => {
    const plugin = createPlugin();
    const service = getCryptoGitService();
    await service.loadKey("00".repeat(32));

    const result = await service.cryptoPull(plugin);

    expect(result.success).toBe(true);
    expect(manager.pull).toHaveBeenCalledWith("git-encrypt-vault");
    expect(plugin.app.workspace.trigger).toHaveBeenCalledWith("vault:refresh");
  });

  /** Verifies push uses the configured remote name. */
  it("pushes encrypted history through the manager", async () => {
    const plugin = createPlugin();
    const service = getCryptoGitService();
    await service.loadKey("00".repeat(32));

    const result = await service.cryptoPush(plugin);

    expect(result.success).toBe(true);
    expect(manager.push).toHaveBeenCalledWith("git-encrypt-vault", "origin");
  });

  /** Verifies SSH returns a clear unsupported error instead of a generic initialization failure. */
  it("rejects SSH explicitly without a protocol fallback", async () => {
    const plugin = createPlugin();
    plugin.settings.transportType = "ssh";
    const service = getCryptoGitService();
    await service.loadKey("00".repeat(32));

    const result = await service.cryptoPush(plugin);

    expect(result).toEqual({
      success: false,
      error: "Push failed: SSH synchronization is not supported in this release",
    });
  });

  /** Verifies profile settings changes invalidate a previously cached manager. */
  it("recreates the manager when profile settings change", async () => {
    const plugin = createPlugin();
    const service = getCryptoGitService();
    await service.loadKey("00".repeat(32));
    await service.initRepo(plugin);

    plugin.settings.repositoryUrl = "https://example.com/other.git";
    await service.initRepo(plugin);

    expect(createContext).toHaveBeenCalledTimes(2);
  });
});
