# Git Encrypt for Obsidian

Git Encrypt synchronizes Obsidian Markdown notes with a standard Git remote. Notes remain plaintext on your device, while newly pushed note contents, file and directory names, and commit messages are encrypted on the remote.

The current verified workflow is **desktop Obsidian with Node integration over HTTPS**. Mobile and SSH synchronization are explicitly unsupported.

## How it works

```text
Vault notes → plaintext local commit → encrypted Git remote
Encrypted Git remote → fresh vault clone → readable plaintext notes
```

The plugin uses the actual vault root as the Git working tree:

```text
<actual vault root>/
├── .git/
├── <actual Obsidian configDir>/
├── your Markdown notes
```

A regular Git client without the plugin and master key sees a valid repository with encrypted protected fields. Local files and the primary `.git` remain plaintext on your device.

## Setup

1. Create an empty GitHub/GitLab repository or choose an existing encrypted repository.
2. Open **Settings → Git Encrypt → Repository connection**.
3. Enter the HTTPS repository URL, branch, and remote name.
4. Enter your Git hosting username and personal access token.
5. Configure the commit author.
6. Generate or import a 64-character hexadecimal master key and save a secure backup.

The master key is not your GitHub token. It encrypts notes and is required on every device that should read them. Losing the key makes encrypted data unrecoverable.

## Daily operations

Use the **Git encrypt** ribbon icon:

- **Stage & commit** stages eligible vault Markdown files and creates a plaintext local commit.
- **Push (encrypt)** transforms the history and pushes encrypted objects.
- **Pull (decrypt)** fetches, decrypts, integrates, and refreshes the vault view.
- **Status** shows local Git status in the actual vault root.
- **Merge branch** runs local Git merge in the vault root.

If the remote is empty, the plugin initializes the repository. If it already contains history and the local `.git` is absent, the plugin clones and decrypts it. Existing local repositories are reused and configured.

## Exclusions

Before staging, the plugin filters files from `app.vault.getMarkdownFiles()`:

- the actual `app.vault.configDir`;
- `.trash`;
- `temp.*`;
- custom comma- or newline-separated glob patterns from Advanced settings.

Excluding a file does not delete it from the vault or from earlier Git history.

## Security and limitations

- Back up the master key on every device and in a secure secondary location.
- Newly pushed note contents, note names, and commit messages are encrypted. Git history structure, object types, author/committer metadata, and timestamps remain visible.
- Deterministic encryption reveals equality of contents and names under one key.
- Existing plaintext history is not automatically rewritten or deleted.
- Crypto or authentication failures produce visible errors. The plugin never falls back to plain `git pull`, `git push`, or `git commit`.
- Mobile and SSH return explicit unsupported errors rather than a false success.
- Key rotation and multiple recipients are not supported.

## Migration notes

- `localPath` is deprecated and ignored. Git operations always use the actual vault root. Existing non-empty values produce a migration warning.
- SSH is shown as unsupported. Choose HTTPS and an HTTPS repository URL; no HTTPS or plain-Git fallback is performed.
- Earlier plaintext commits are not removed automatically. Handle migration of historical plaintext separately if required.

## Development and verification

Install dependencies:

```bash
npm ci
```

Run checks:

```bash
npm run build
npm run lint
./node_modules/.bin/vitest run
```

The test suite includes unit tests and a real desktop vault integration scenario. The integration starts a local authenticated Git smart-HTTP backend and verifies:

- vault-root profile construction and exclusions;
- encrypted note contents, names, and commit messages on the remote;
- `git fsck` validity of the remote graph;
- a fresh vault restoring exact note paths and bytes;
- a second commit followed by a successful pull;
- no plaintext fallback after crypto failures.

For development, `git-remote-crypto` is supplied as a local `git-remote-crypto-1.0.0.tgz`. To refresh it from the sibling repository:

```bash
cd /home/asa/oge/git-remote-crypto
npm run build
npm pack
cp git-remote-crypto-1.0.0.tgz /home/asa/oge/obsidian-git-encrypt/git-remote-crypto-1.0.0.tgz
cd /home/asa/oge/obsidian-git-encrypt
npm install ./git-remote-crypto-1.0.0.tgz
```

## License

MIT © [ASA-GH](https://github.com)
