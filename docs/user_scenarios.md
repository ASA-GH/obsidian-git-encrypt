# User scenarios

## Scenario: Master-key initialization

Before synchronization, generate or import a 64-character hexadecimal master key and save a secure backup. The same key is required on every device that reads encrypted notes.

The key is separate from the HTTPS token. Repository access without the master key yields only ciphertext; the master key without repository access cannot retrieve the repository.

## Scenario: First synchronization with an empty remote

1. Create an empty GitHub/GitLab repository and configure its HTTPS URL, credentials, branch, and author.
2. Load the master key.
3. The service sees that the vault has no `.git` and the remote has no heads, so it initializes and configures a plaintext repository.
4. Add or edit notes and choose **Stage & commit**.
5. Choose **Push (encrypt)**.

Eligible Markdown files are staged, committed locally, transformed into an encrypted graph, and pushed. The remote contains encrypted names, contents, and commit messages; the local vault remains plaintext.

## Scenario: Connect to a remote with history

If the vault has no `.git` but the remote contains heads, the plugin clones and decrypts the history before subsequent operations.

Expected results:

- original nested note paths are restored;
- note bytes and commit messages match the source;
- the local plaintext root OID matches the plaintext root in the source repository.

## Scenario: Second commit and pull

1. The first client edits a note, commits, and pushes.
2. A second client with the same key calls **Pull (decrypt)**.
3. The updated encrypted branch is fetched into shadow and decrypted into the second vault.
4. The second branch fast-forwards when possible and refreshes the vault view.

If a real merge is required, author/committer identity comes from the current local commit. Conflicts are reported instead of hidden.

## Scenario: Excluded files

The following files are not staged:

- the actual `app.vault.configDir`;
- `.trash` directories;
- `temp.*` files;
- paths matching custom exclusion globs.

Exclusions do not delete those files from the vault or from earlier Git history. Nested eligible Markdown notes are still committed and restored.

## Scenario: Wrong master key

A client with a different master key receives an authenticated-decryption error. The operation fails visibly instead of displaying ciphertext as plaintext or reporting a successful clone.

## Scenario: Missing repository settings

An empty repository URL, missing master key, or incomplete HTTPS username/token pair prevents profile creation. The operation reports the configuration error and performs no network write.

## Scenario: SSH selected

SSH is not part of the verified workflow. Selecting it produces an explicit unsupported error. The plugin does not switch to HTTPS or plain Git as a fallback.

## Scenario: Mobile selected

Crypto operations on mobile return an explicit unsupported error. They do not report a successful no-op and do not run shell commands as a fallback.

## Scenario: Legacy `localPath`

A non-empty legacy `localPath` produces a migration warning but cannot redirect Git operations. The actual vault root is always used. New profiles default this deprecated field to empty.

## Scenario: Repeated ribbon clicks

Only one ribbon operation runs at a time. A second invocation receives an in-progress Notice instead of starting a competing operation. Failed operations never trigger plaintext fallback; a null result is not displayed as a successful operation.

## Scenario: Key loss

Losing the master key makes encrypted documents permanently unrecoverable. Restore access by obtaining the original key from a secure backup. There is no key-recovery or rotation mechanism in this release.
