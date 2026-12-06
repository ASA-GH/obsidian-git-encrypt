# ADR-0001: Vault repository layout

- Status: `Proposed`
- Date: 2026-12-07

## Context

The plugin must synchronize actual Obsidian notes, not an unrelated directory. Earlier integration used a configurable `.git-encrypted` directory and staged its contents, which did not represent the vault. It also made the repository location depend on the process working directory and could trigger plaintext Git fallback after crypto failures.

The target model is plaintext notes on the local device and encrypted protected fields on the standard Git remote.

## Decision

### Repository root

Use the actual vault root returned by `app.vault.adapter.getBasePath()` as the Git working tree:

```text
<actual vault root>/
├── .git/
├── <actual configDir>/
├── notes and other synchronized user files
```

- `.git` contains local plaintext history and the shadow object database used by `git-remote-crypto`.
- The actual `app.vault.configDir` is excluded by the consumer before staging.
- `.trash`, `temp.*`, and user-configured exclusion patterns are applied by the consumer, not by the library.
- No separate `.git-encrypted` directory is created or used for synchronization.

### Legacy localPath

`localPath` is deprecated and ignored for repository selection. New profiles default it to an empty string. Existing non-empty values produce a migration warning in settings and logs but cannot redirect Git operations away from the vault root.

### File selection and operations

- Markdown paths come from `app.vault.getMarkdownFiles()` and are filtered before staging.
- `init` is used for an empty remote, `clone` for a remote with history, and an existing local `.git` is reused and configured.
- `add`, `commit`, `push`, and `pull` use the validated Node HTTPS profile with one master key.
- Plain Git pull, push, or commit fallback after a crypto failure is forbidden.
- Mobile and SSH return explicit unsupported errors rather than false success or protocol fallback.
- Ribbon operations are serialized, and the vault view is refreshed after a successful pull.

## Alternatives

- **A separate `.git-encrypted` working tree:** rejected because it does not contain the actual notes and requires a second filesystem/layout contract.
- **Blind `add(".")`:** rejected because configuration, trash, and user exclusions must be applied by the consumer through the Vault API.
- **Plain Git fallback:** rejected because it can publish plaintext and hides crypto or authentication failures.
- **Automatically moving the vault repository:** rejected because changing repository location must not silently move or delete user data.

## Consequences

- Local notes and the primary `.git` remain plaintext on the device; local-at-rest encryption is not provided.
- The vault root becomes the only supported repository location for the verified desktop HTTPS workflow.
- Users with legacy `localPath` settings must review the migration warning before their first new commit or pull.
- Excluding files does not delete them from the vault or from earlier Git history.

## Verification

- Profile construction uses the exact adapter root, never `.git-encrypted` or the process working directory.
- Existing local repositories are reused, remotes with history are cloned, and empty remotes are initialized.
- `configDir`, `.trash`, and `temp.*` are absent from staged trees while eligible nested notes are present.
- A real local smart-HTTP push contains encrypted names, contents, and commit messages and passes `git fsck`.
- A fresh vault with the same master key restores note paths and bytes, followed by a successful second-commit pull.
- Crypto failures produce visible errors and never execute plain Git pull, push, or commit.
- Mobile and SSH produce explicit unsupported errors.
