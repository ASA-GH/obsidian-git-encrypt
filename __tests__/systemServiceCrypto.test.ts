import { beforeEach, describe, expect, it, vi } from "vitest";
import type GitEncryptPlugin from "../src/main";
import { SystemService } from "../src/services/systemService";

let mobile = false;
const execMock = vi.fn();

vi.mock("../src/services/nodeContext", () => ({
  get isMobile() { return mobile; },
  getModule: () => ({ exec: execMock }),
}));

vi.mock("../src/services/cryptoGitService", () => ({
  getCryptoGitService: () => ({
    cryptoPull: async () => ({ success: false, error: "crypto failed" }),
    cryptoPush: async () => ({ success: false, error: "crypto failed" }),
    cryptoCommit: async () => ({ success: false, error: "crypto failed" }),
  }),
}));

/** Creates a minimal plugin for crypto-fallback and mobile guard tests. */
function createPlugin(): GitEncryptPlugin {
  return {
    settings: {
      remoteName: "origin",
      branch: "main",
    },
    app: {
      vault: {
        configDir: ".obsidian",
        adapter: { getBasePath: () => "/actual/vault" },
      },
    },
  } as unknown as GitEncryptPlugin;
}

describe("SystemService crypto operation failures", () => {
  beforeEach(() => {
    mobile = false;
    execMock.mockClear();
  });

  /** Verifies pull errors are propagated without executing plain git commands. */
  it("rejects pull without plaintext fallback", async () => {
    const service = new SystemService(createPlugin());

    await expect(service.cryptoPull()).rejects.toThrow("crypto failed");
    expect(execMock).not.toHaveBeenCalled();
  });

  /** Verifies push errors are propagated without executing plain git commands. */
  it("rejects push without plaintext fallback", async () => {
    const service = new SystemService(createPlugin());

    await expect(service.cryptoPush()).rejects.toThrow("crypto failed");
    expect(execMock).not.toHaveBeenCalled();
  });

  /** Verifies commit errors are propagated without executing plain git commands. */
  it("rejects commit without plaintext fallback", async () => {
    const service = new SystemService(createPlugin());

    await expect(service.cryptoCommit()).rejects.toThrow("crypto failed");
    expect(execMock).not.toHaveBeenCalled();
  });

  /** Verifies mobile returns an explicit unsupported error rather than a false success. */
  it("rejects crypto operations on mobile", async () => {
    mobile = true;
    const service = new SystemService(createPlugin());

    await expect(service.cryptoPush()).rejects.toThrow(
      "Encrypted synchronization is not supported on mobile",
    );
    expect(execMock).not.toHaveBeenCalled();
  });
});
