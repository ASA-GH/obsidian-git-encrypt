import type { CryptoGitManager, RepoProfile, SecureBinaryData } from "git-remote-crypto";
import type GitEncryptPlugin from "../main";
import { getModule } from "./nodeContext";
import { collectVaultMarkdownFiles, getVaultRoot } from "./vaultFiles";

/** Result of a crypto Git operation. */
export type CryptoGitResult =
  | { success: true; output?: string; message: string }
  | { success: false; error: string };

/** Lazy-loaded desktop crypto Git service with cached key and profile manager. */
class CryptoGitService {
  private manager: CryptoGitManager | null = null;
  private managerSignature = "";
  private masterKey: CryptoKey | null = null;
  private keyLoaded = false;
  private keyHex = "";
  private legacyPathWarningShown = false;
  private readonly profileName = "git-encrypt-vault";

  /**
   * Converts a 64-character hexadecimal key into exactly 32 raw bytes.
   *
   * @param hexKey - Hexadecimal master key.
   * @returns Raw key bytes or null when the format is invalid.
   */
  private hexToBytes(hexKey: string): Uint8Array | null {
    const trimmed = hexKey.trim();
    if (!/^[0-9a-fA-F]{64}$/.test(trimmed)) return null;
    const bytes = new Uint8Array(32);
    for (let index = 0; index < 32; index++) {
      bytes[index] = Number.parseInt(trimmed.slice(index * 2, index * 2 + 2), 16);
    }
    return bytes;
  }

  /**
   * Imports a new master key and invalidates any manager created with older key material.
   *
   * @param keyHex - Hexadecimal master key to import.
   * @returns True when the key was imported successfully.
   */
  async loadKey(keyHex: string): Promise<boolean> {
    const bytes = this.hexToBytes(keyHex);
    if (!bytes) return false;

    const gitCrypto = getModule<typeof import("git-remote-crypto")>("git-remote-crypto");
    if (!gitCrypto) return false;

    this.manager = null;
    this.managerSignature = "";
    this.masterKey = null;
    this.keyLoaded = false;
    this.keyHex = "";

    try {
      this.masterKey = await gitCrypto.importMasterKey(bytes as SecureBinaryData);
      this.keyLoaded = true;
      this.keyHex = keyHex.trim();
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`GitEncrypt: Failed to load crypto master key: ${message}`);
      return false;
    }
  }

  /**
   * Builds the current HTTPS profile against the actual vault root.
   *
   * @param plugin - Main plugin instance with current settings.
   * @returns The validated profile for the new library contract.
   */
  private createProfile(plugin: GitEncryptPlugin): RepoProfile {
    if (!this.masterKey) throw new Error("Master key is not loaded");
    if (plugin.settings.transportType === "ssh") {
      throw new Error("SSH synchronization is not supported in this release");
    }

    const url = plugin.settings.repositoryUrl.trim();
    if (!url) throw new Error("Repository URL is required");

    const username = plugin.settings.httpUsername.trim() || undefined;
    const token = plugin.settings.httpToken.trim() || undefined;
    if (Boolean(username) !== Boolean(token)) {
      throw new Error("HTTPS username and token must be provided together");
    }

    if (
      plugin.settings.localPath.trim() &&
      plugin.settings.localPath.trim() !== "." &&
      !this.legacyPathWarningShown
    ) {
      this.legacyPathWarningShown = true;
      console.warn("GitEncrypt: localPath is deprecated; using the actual vault root instead");
    }

    return {
      name: this.profileName,
      dir: getVaultRoot(plugin),
      url,
      ref: plugin.settings.branch.trim() || "main",
      remote: plugin.settings.remoteName.trim() || "origin",
      masterKey: this.masterKey,
      runtime: "node",
      transport: { type: "https", username, token },
    };
  }

  /**
   * Returns a stable signature used to invalidate stale managers after settings changes.
   *
   * @param plugin - Main plugin instance with current settings.
   * @returns The current profile signature excluding key material.
   */
  private getProfileSignature(plugin: GitEncryptPlugin): string {
    return JSON.stringify({
      root: getVaultRoot(plugin),
      url: plugin.settings.repositoryUrl,
      branch: plugin.settings.branch,
      remote: plugin.settings.remoteName,
      transportType: plugin.settings.transportType,
      username: plugin.settings.httpUsername,
      token: plugin.settings.httpToken,
    });
  }

  /**
   * Returns the cached manager or creates a new one when profile settings have changed.
   *
   * @param plugin - Main plugin instance with current settings.
   * @returns The crypto Git manager or null when initialization fails.
   */
  private async getManager(plugin: GitEncryptPlugin): Promise<CryptoGitManager | null> {
    if (!this.keyLoaded || !this.masterKey) return null;
    const signature = this.getProfileSignature(plugin);
    if (this.manager && this.managerSignature === signature) return this.manager;

    try {
      const gitCrypto = getModule<typeof import("git-remote-crypto")>("git-remote-crypto");
      if (!gitCrypto) return null;

      const manager = gitCrypto.createCryptoGitContext();
      manager.addProfile(this.createProfile(plugin));
      this.manager = manager;
      this.managerSignature = signature;
      return manager;
    } catch (error) {
      this.manager = null;
      this.managerSignature = "";
      throw error;
    }
  }

  /**
   * Checks for an existing .git directory without assuming the process working directory.
   *
   * @param plugin - Main plugin instance with the current vault.
   * @returns True when the vault root already contains Git metadata.
   */
  private async hasLocalRepository(plugin: GitEncryptPlugin): Promise<boolean> {
    const fs = getModule<typeof import("node:fs")>("fs");
    const path = getModule<typeof import("node:path")>("path");
    if (!fs || !path) throw new Error("Node filesystem modules are unavailable");
    try {
      await fs.promises.access(path.join(getVaultRoot(plugin), ".git"));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Checks whether the remote contains branch history without hiding network or auth failures.
   *
   * @param plugin - Main plugin instance with repository and auth settings.
   * @returns True when at least one remote head exists.
   */
  private async hasRemoteHistory(plugin: GitEncryptPlugin): Promise<boolean> {
    const git = getModule<typeof import("isomorphic-git")>("isomorphic-git");
    const http = getModule<typeof import("isomorphic-git/http/node")>("isomorphic-git/http/node");
    if (!git || !http) throw new Error("Git remote inspection modules are unavailable");

    const username = plugin.settings.httpUsername.trim();
    const token = plugin.settings.httpToken.trim();
    const result = await git.getRemoteInfo({
      http: http.default,
      url: plugin.settings.repositoryUrl.trim(),
      onAuth: username && token
        ? () => ({ username, password: token })
        : undefined,
    });
    return Object.keys(result.heads ?? {}).length > 0;
  }

  /**
   * Initializes a new repository or clones an existing remote according to actual state.
   *
   * @param plugin - Main plugin instance with current settings.
   * @returns The lifecycle action result.
   */
  async initRepo(plugin: GitEncryptPlugin): Promise<CryptoGitResult> {
    try {
      const manager = await this.getManager(plugin);
      if (!manager) {
        return { success: false, error: "CryptoGitManager not available (mobile or init failed)" };
      }

      if (await this.hasLocalRepository(plugin)) {
        await manager.init(this.profileName);
        return { success: true, message: "Repository ready." };
      }

      if (await this.hasRemoteHistory(plugin)) {
        await manager.clone(this.profileName);
        return { success: true, message: "Repository cloned and decrypted." };
      }

      await manager.init(this.profileName);
      return { success: true, message: "Repository initialized." };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { success: false, error: `Init failed: ${message}` };
    }
  }

  /** Pulls and decrypts remote changes after ensuring repository state. */
  async cryptoPull(plugin: GitEncryptPlugin): Promise<CryptoGitResult> {
    try {
      const manager = await this.getManager(plugin);
      if (!manager) return { success: false, error: "CryptoGitManager not available" };

      const initialized = await this.initRepo(plugin);
      if (!initialized.success) return initialized;
      await manager.pull(this.profileName);
      plugin.app.workspace.trigger("vault:refresh");
      return { success: true, message: "Pulled and decrypted from remote." };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { success: false, error: `Pull failed: ${message}` };
    }
  }

  /** Encrypts and pushes the current plaintext branch after ensuring repository state. */
  async cryptoPush(plugin: GitEncryptPlugin): Promise<CryptoGitResult> {
    try {
      const manager = await this.getManager(plugin);
      if (!manager) return { success: false, error: "CryptoGitManager not available" };

      const initialized = await this.initRepo(plugin);
      if (!initialized.success) return initialized;
      await manager.push(this.profileName, plugin.settings.remoteName || "origin");
      return { success: true, message: "Pushed encrypted to remote." };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { success: false, error: `Push failed: ${message}` };
    }
  }

  /** Stages eligible vault Markdown files and creates a plaintext local commit. */
  async cryptoCommit(
    plugin: GitEncryptPlugin,
    message?: string,
  ): Promise<CryptoGitResult> {
    const commitMessage = message ||
      `Git Encrypt auto-commit ${new Date().toISOString().replace(/[:.]/g, "-")}`;
    const author = {
      name: plugin.settings.authorName || "Obsidian User",
      email: plugin.settings.authorEmail || "user@obsidian.md",
    };

    try {
      const manager = await this.getManager(plugin);
      if (!manager) return { success: false, error: "CryptoGitManager not available" };

      const initialized = await this.initRepo(plugin);
      if (!initialized.success) return initialized;
      const filepaths = collectVaultMarkdownFiles(plugin);
      if (filepaths.length === 0) {
        return { success: false, error: "No Markdown notes are eligible for staging" };
      }

      await manager.add(this.profileName, filepaths);
      const sha = await manager.commit(this.profileName, commitMessage, author);
      return {
        success: true,
        output: sha,
        message: `Committed: ${sha.slice(0, 12)}`,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { success: false, error: `Commit failed: ${message}` };
    }
  }
}

let instance: CryptoGitService | null = null;

/** Returns the process-wide lazy crypto Git service instance. */
export function getCryptoGitService(): CryptoGitService {
  if (!instance) instance = new CryptoGitService();
  return instance;
}

/** Resets the singleton so tests can start with fresh key and manager state. */
export function resetCryptoGitServiceForTests(): void {
  instance = null;
}
