// @vitest-environment node

import fs from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import git from "isomorphic-git";
import type { FsClient } from "isomorphic-git";
import type GitEncryptPlugin from "../src/main";
import {
  getCryptoGitService,
  resetCryptoGitServiceForTests,
} from "../src/services/cryptoGitService";
import { importMasterKey, type SecureBinaryData } from "git-remote-crypto";
import { startGitHttpBackend, type GitHttpBackend } from "./helpers/gitHttpBackend.js";

const fsClient = fs.promises as unknown as FsClient;
const nativeRequire = createRequire(import.meta.url);
const gitAvailable = spawnSync("git", ["--version"], { stdio: "ignore" }).status === 0;

let tempRoot: string;
let remoteGitdir: string;
let backend: GitHttpBackend;

/** Imports one deterministic master key shared by both vault clients. */
beforeAll(async () => {
  const rawKey = new Uint8Array(32) as SecureBinaryData;
  for (let index = 0; index < rawKey.length; index++) rawKey[index] = index;
  await importMasterKey(rawKey);
  await mkdir(".tmp", { recursive: true });
});

/** Starts a bare authenticated remote and an isolated vault fixture root. */
beforeEach(async () => {
  resetCryptoGitServiceForTests();
  Object.assign(globalThis, { window: { require: nativeRequire } });
  tempRoot = await mkdtemp(join(".tmp", "vault-https-"));
  remoteGitdir = join(tempRoot, "repo.git");
  await git.init({ fs: fsClient, dir: remoteGitdir, bare: true, defaultBranch: "main" });
  await git.setConfig({
    fs: fsClient,
    dir: remoteGitdir,
    gitdir: remoteGitdir,
    path: "http.receivepack",
    value: "true",
  });
  backend = await startGitHttpBackend({
    gitdir: remoteGitdir,
    auth: { username: "test-user", password: "test-token" },
  });
});

/** Stops the local server and removes all vaults and remote data. */
afterEach(async () => {
  if (backend) await backend.close();
  delete (globalThis as { window?: unknown }).window;
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
});

/** Writes a note with its parent directories. */
async function writeNote(root: string, filepath: string, contents: string): Promise<void> {
  const absolute = join(root, filepath);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, contents, "utf8");
}

/** Creates all eligible and excluded notes in a temporary vault. */
async function createVaultFiles(root: string): Promise<void> {
  await writeNote(root, "notes/secret.md", "Secret alpha\n");
  await writeNote(root, "folder/keep.md", "Keep this note\n");
  await writeNote(root, ".obsidian/config.md", "Do not sync config\n");
  await writeNote(root, ".trash/deleted.md", "Do not sync trash\n");
  await writeNote(root, "temp.md", "Do not sync temp\n");
  await writeNote(root, "folder/temp.md", "Do not sync nested temp\n");
}

/** Creates an Obsidian plugin double backed by a real vault directory. */
function createVaultPlugin(root: string): GitEncryptPlugin {
  const filepaths = [
    "notes/secret.md",
    "folder/keep.md",
    ".obsidian/config.md",
    ".trash/deleted.md",
    "temp.md",
    "folder/temp.md",
  ];
  return {
    settings: {
      transportType: "https",
      repositoryUrl: backend.url,
      localPath: ".git-encrypted",
      branch: "main",
      remoteName: "origin",
      httpUsername: "test-user",
      httpToken: "test-token",
      excludePatterns: ".obsidian\n.trash\ntemp.*",
      authorName: "Vault Test",
      authorEmail: "vault@example.com",
    },
    app: {
      vault: {
        configDir: ".obsidian",
        adapter: { getBasePath: () => root },
        getMarkdownFiles: () => filepaths.map((path) => ({ path })),
      },
      workspace: { trigger: vi.fn() },
    },
  } as unknown as GitEncryptPlugin;
}

/** Runs an independent Git command against the bare remote. */
function gitRemote(args: string[]) {
  return spawnSync("git", ["--git-dir", remoteGitdir, ...args], { encoding: "utf8" });
}

describe("desktop vault HTTPS integration", () => {
  /** Verifies encrypted vault push, exclusions, fresh-vault restore, and subsequent pull. */
  it.skipIf(!gitAvailable)("synchronizes actual vault notes without plaintext fallback", async () => {
    const firstRoot = join(tempRoot, "first-vault");
    await createVaultFiles(firstRoot);
    const firstPlugin = createVaultPlugin(firstRoot);
    const service = getCryptoGitService();
    await service.loadKey("00".repeat(32));

    expect(await service.initRepo(firstPlugin)).toEqual({
      success: true,
      message: "Repository initialized.",
    });
    const firstCommit = await service.cryptoCommit(firstPlugin, "first vault commit");
    expect(firstCommit.success).toBe(true);
    const firstOid = firstCommit.output!;
    expect(await service.cryptoPush(firstPlugin)).toEqual({
      success: true,
      message: "Pushed encrypted to remote.",
    });

    expect(gitRemote(["fsck", "--no-dangling"]).status).toBe(0);
    const remoteTree = gitRemote(["ls-tree", "-r", "--name-only", "main"]);
    expect(remoteTree.status).toBe(0);
    for (const plaintext of ["secret.md", "keep.md", "config.md", "deleted.md", "temp.md", "notes", "folder"]) {
      expect(remoteTree.stdout).not.toContain(plaintext);
    }
    expect(gitRemote(["grep", "Secret alpha", "main"]).status).not.toBe(0);
    expect(gitRemote(["log", "-1", "--pretty=%B", "main"]).stdout)
      .not.toContain("first vault commit");

    const secondRoot = join(tempRoot, "second-vault");
    const secondPlugin = createVaultPlugin(secondRoot);
    const pulled = await service.cryptoPull(secondPlugin);

    expect(pulled.success).toBe(true);
    expect(await readFile(join(secondRoot, "notes/secret.md"), "utf8")).toBe("Secret alpha\n");
    expect(await readFile(join(secondRoot, "folder/keep.md"), "utf8")).toBe("Keep this note\n");
    for (const excluded of [".obsidian/config.md", ".trash/deleted.md", "temp.md", "folder/temp.md"]) {
      await expect(readFile(join(secondRoot, excluded), "utf8")).rejects.toThrow();
    }
    expect(await git.resolveRef({ fs: fsClient, dir: secondRoot, ref: "main" })).toBe(firstOid);
    expect(secondPlugin.app.workspace.trigger).toHaveBeenCalledWith("vault:refresh");

    await writeNote(firstRoot, "notes/secret.md", "Secret beta\n");
    const secondCommit = await service.cryptoCommit(firstPlugin, "second vault commit");
    expect(secondCommit.success).toBe(true);
    const secondOid = secondCommit.output!;
    expect((await service.cryptoPush(firstPlugin)).success).toBe(true);
    expect((await service.cryptoPull(secondPlugin)).success).toBe(true);

    expect(await readFile(join(secondRoot, "notes/secret.md"), "utf8")).toBe("Secret beta\n");
    expect(await git.resolveRef({ fs: fsClient, dir: secondRoot, ref: "main" })).toBe(secondOid);
  }, 120_000);
});
