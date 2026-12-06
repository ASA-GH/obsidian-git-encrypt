# Application architecture

## Scope

Git Encrypt is an Obsidian desktop plugin that synchronizes actual vault Markdown files with an encrypted Git remote. The verified runtime is Obsidian Desktop/Electron with Node integration and HTTPS transport.

The local vault and primary `.git` are plaintext. Newly pushed protected fields are encrypted on the remote.

## Main modules

```text
src/
├── main.ts                         # Plugin lifecycle, settings, keychain loading
├── services/
│   ├── cryptoGitService.ts         # Profile, lifecycle, commit/pull/push
│   ├── systemService.ts            # Native operations, status, errors, keychain
│   ├── nodeContext.ts              # Guarded Node/Electron module loading
│   └── vaultFiles.ts               # Vault root and Markdown exclusion filters
├── settings/                       # Profile and migration settings UI
└── ui/ribbon.ts                    # Serialized user operations and Notices
```

`git-remote-crypto` is loaded dynamically through `nodeContext`. The current local `.tgz` package supplies the validated Node HTTPS manager, object transformation, shadow repository, and encrypted synchronization pipeline.

## Repository layout

The repository root is the actual value returned by `app.vault.adapter.getBasePath()`:

```text
<actual vault root>/
├── .git/
│   ├── objects/                    # Plaintext local object database
│   └── remote-crypto/              # Shadow encrypted object database
├── <actual configDir>/             # Excluded by the consumer
└── Markdown notes                  # Plaintext working files
```

The legacy `localPath` is deprecated and ignored. The actual `app.vault.configDir`, `.trash`, `temp.*`, and user exclusions are filtered from Markdown paths before staging.

## Profile contract

```ts
{
  name: "git-encrypt-vault",
  dir: actualVaultRoot,
  url: repositoryUrl,
  ref: branch,
  remote: remoteName,
  masterKey,
  runtime: "node",
  transport: {
    type: "https",
    username: httpUsername,
    token: httpToken,
  },
}
```

The master key encrypts data. HTTPS credentials only authorize remote access. A profile is recreated when repository settings change, and loading a new master key invalidates the previous manager.

SSH and mobile return explicit unsupported errors instead of using a fallback.

## Repository lifecycle

```text
getManager(profile)
    ↓
Does <vault>/.git exist?
    ├── Yes → init/configure and reuse the plaintext repository
    └── No
         ↓
Does the remote have heads?
         ├── Yes → clone and decrypt remote history
         └── No  → initialize and configure an empty repository
```

`getRemoteInfo` performs the remote-history check without hiding network or authentication failures. Local filesystem checks use the actual vault root, never the process working directory.

## Commit and push flow

1. `app.vault.getMarkdownFiles()` supplies candidate paths.
2. The consumer applies `configDir`, `.trash`, `temp.*`, and configured glob exclusions.
3. The manager stages only those paths and creates a normal plaintext commit with the configured author.
4. `git-remote-crypto` recursively transforms blobs, tree entry names, and commit messages into an encrypted shadow graph.
5. The shadow ref is updated only after complete conversion.
6. Node HTTPS pushes the encrypted ref with `onAuth` credentials.

A failed transformation or network operation returns a visible error and never executes plain Git pull, push, or commit.

## Clone and pull flow

1. Encrypted refs and packfiles are fetched into the shadow repository.
2. Individual objects are decrypted into the primary plaintext object database.
3. The original plaintext branch root is restored and written to the local branch.
4. Clone checks out the restored root; pull fast-forwards or merges it into the current branch.
5. `app.workspace.trigger("vault:refresh")` updates the visible vault state after a successful pull.

Merge conflicts and filesystem errors are propagated instead of being hidden.

## Error and concurrency model

- Validation errors are returned with operation-specific messages.
- Crypto failures never invoke plain Git fallback.
- Mobile operations return an explicit unsupported error.
- The ribbon allows only one operation at a time and does not report a null result as success.
- Independent library profiles can operate independently, while operations on the vault profile are serialized.
- `.git` and shadow changes must be excluded from recursive synchronization and Vault watchers.

## Verification architecture

The Vitest configuration aliases `obsidian` to a test-only mock and uses Node integration tests for Electron-compatible behavior.

The suite covers:

- profile validation and lifecycle decisions;
- actual vault-root and exclusion handling;
- settings changes and manager invalidation;
- explicit mobile and SSH failures;
- absence of plain Git fallback;
- a real vault-to-smart-HTTP integration with Basic auth;
- independent ciphertext and `git fsck` checks;
- fresh-vault restoration and subsequent pull.
