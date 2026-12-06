# Security and Privacy

## Data stays local

Records live in SQLite in the OS app-data folder. Files live in the student's workspace. There is
no server, account, telemetry, or analytics.

Data leaves the machine only when the student turns on one of these:

| Feature | What is sent | Where | Controls |
|---|---|---|---|
| AI drafting (off by default) | the day's note and extracted facts, or the relevant record text for a final section | the provider the student configures (Anthropic, or an HTTPS OpenAI-compatible endpoint) | explicit consent checkbox; disable at any time; offline drafting is always available |
| Email reminders (off by default) | a generic one-line reminder ("Your OJT daily record for December 15 is not yet complete.") | the student's own SMTP server, to the student's own address | explicit consent; no journal text, company data, or attachments; body length capped in Rust |

## Secrets

* The AI API key and SMTP password are stored **only in the OS credential store** (macOS
  Keychain, Windows Credential Manager, Linux Secret Service) under the `ojt-autogen` service,
  through the Rust `keyring` crate.
* SQLite, workspace files, manifests, backups, and logs hold only the *name* of the keychain
  entry.
* The **SMTP password never crosses IPC**: `email_send` reads it inside Rust, and `secret_get`
  returns only a "saved" marker for SMTP keys.
* Only keys in the `ojt-autogen/` namespace are accepted.

## Filesystem boundary

* The webview has no Tauri filesystem, dialog, or opener permissions
  (`src-tauri/capabilities/default.json`).
* All file I/O goes through Rust commands that:
  1. accept only roots the student approved in a native folder dialog or confirmed in a native
     prompt (stored in `approved_roots.json`, which the webview cannot write);
  2. reject absolute paths, `..`, reserved device names, control and illegal characters;
  3. canonicalize the deepest existing ancestor and refuse anything outside the root, including
     symlink escapes;
  4. never follow symlinks when listing.
* Opening or revealing files is limited to approved roots. Reading a file outside the workspace
  (for a restore) is allowed only for a file picked in the native dialog during the same session.
* The CSP allows scripts from the app bundle only, with `wasm-unsafe-eval` for SQLite.

## Integrity and honesty

* Hours come only from the deterministic calculator. Unconfirmed days count zero.
* Signatures, attendance, supervisor feedback, company facts, and reflections are never
  generated. Part A *Uploaded* is never treated as *Verified*.
* *Not Applicable* and overrides need a written reason and are written to `audit_logs`.
* DEMO DATA uses a separate database and workspace, is labelled on every screen, and is marked in
  exported package manifests.

## Privacy review before sharing

The portfolio export is blocked until the student reviews the selection. Confidential items cannot
be selected, and images that show people need a recorded permission state. Every upload screen
shows a redaction reminder.
