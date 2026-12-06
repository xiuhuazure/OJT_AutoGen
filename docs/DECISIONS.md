# Decisions

| # | Decision | Why | Consequence |
|---|---|---|---|
| D1 | **sql.js (WASM SQLite) in the webview**, persisted as one file written atomically, instead of a Rust SQLite plugin | One codebase for the desktop app, browser dev mode, and Node tests; whole-DB backups are exact copies | Whole database in memory (fine at OJT scale); writes are debounced |
| D2 | **Platform port** with three adapters (Tauri, dev bridge, Node) | Services stay OS-agnostic; integration and E2E tests write real files | Rust commands must mirror `devbridge/nodeFs.ts` (kept in sync by matching tests) |
| D3 | **Folder approvals enforced in Rust** (native dialog or native confirmation) | Webview compromise cannot read or write arbitrary folders | Typing a path by hand triggers a native *Allow?* prompt |
| D4 | **SMTP password never crosses IPC**; the AI key does | Email is sent from Rust; AI requests go through the SDK in the webview using the Tauri HTTP plugin | AI key exposure is limited to the webview process of a local app |
| D5 | **One `AcademicDocument` model → DOCX and PDF** | Identical content in both formats; one place for formatting rules | Renderer features are added in pairs (e.g. TOC) |
| D6 | **Offline extraction/composition is the default**; AI is optional | Works without internet or an account; deterministic tests | Offline wording is plainer; AI adds polish only with consent |
| D7 | **Drafts stored separately from student edits** with source fingerprints | Regeneration never destroys the student's writing; outdated exports are visible | More states to show in the UI (*Generated*, *Your edits*, *Records changed*) |
| D8 | **Hash router** with routes that match reminder targets | Reminders and checklist items deep-link into the exact screen | No server routing needed |
| D9 | **Separate DEMO database and workspace** | Sample data can never mix with real records | Switching modes reloads services |
| D10 | **Close-to-tray + autostart** instead of an OS scheduler | Reliable across platforms with no privileged installers | No reminders while the app is fully quit; catch-up on next start |
| D11 | **Unconfirmed days count zero hours** | Documents and totals reflect only what the student confirmed | The DTR shows unconfirmed rows explicitly |
