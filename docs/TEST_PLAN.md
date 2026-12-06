# Test Plan

## Commands

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run test:e2e
```

```bash
cd src-tauri && cargo test
```

## Automated coverage

| Suite | File(s) | What it proves |
|---|---|---|
| Hours | `tests/unit/hours.test.ts` | rendered hours (breaks, overnight, invalid times, rounding), totals from minutes |
| Narrative | `tests/unit/narrative.test.ts` | offline extraction, first-person prose, no invented content, quality flags, rewrite helpers |
| Paths | `tests/unit/paths.test.ts` | sanitizing, traversal rejection, versioned names |
| Week 1 acceptance | `tests/integration/week1.test.ts` | DEMO Week 1: 40.0/500 h, 460 remaining, 8%; snapshots; DTR columns and certification; DOCX/PDF/XLSX exports; versioning; stale detection; reconcile; one-action weekly closing and sign-off states; preview writes nothing |
| Services | `tests/integration/services.test.ts` | Part A (revisions, N/A needs a reason, override); evidence (folders, duplicates, narration check); workplace events; verified backup and ZIP restore into a new folder; reminders (dedup, snooze/re-show, dismiss, quiet hours, holiday suppression, email needs consent) |
| Final | `tests/integration/final.test.ts` | Narrative Report sections, kept edits, DOCX headings/TOC field, portfolio privacy gate, 15-slide defense deck, audit, N/A, draft package |
| E2E – demo | `tests/e2e/demo.spec.ts` | DEMO onboarding, banner, Week 1 totals, *Close week & export* writes the expected files, re-export adds v002 and keeps v001, demo files stay in the `_DEMO` workspace, leaving demo |
| E2E – real day | `tests/e2e/daily.spec.ts` | real onboarding, attendance (8.0 h), note → narrative, confirm → snapshot on disk, calendar block shows as a holiday and adds no hours |
| Rust | `src-tauri/src/*.rs` tests | traversal, absolute and reserved paths, symlink escape, atomic no-overwrite writes, keychain key namespace |

Integration and E2E tests write **real files** to temporary folders (Node platform / dev bridge)
and assert on the actual DOCX, PDF, and XLSX output.

## Manual checks (desktop build)

These need an OS session and cannot run in CI containers:

1. A native folder picker approves the workspace. Typing a different path triggers a native
   *Allow?* prompt.
2. Keychain: save, replace, and remove the AI key and SMTP password; confirm nothing appears in
   the DB file (`strings ojt_autogen.sqlite | grep -i <secret>` returns nothing).
3. SMTP test email with Gmail/Outlook app passwords (STARTTLS 587, TLS 465).
4. Desktop notification permission, tray *Open* / *Quit*, close-to-tray, start-at-login
   (`--minimized`).
5. Open and reveal from Files, and DOCX opening in Word / LibreOffice (the TOC updates on open).
6. Restore a database backup → the app reopens with the restored data.

## Visual QA

`npm run qa:documents` keeps the generated Week 1 workspace (`QA_DIR=…`) for visual inspection
of the PDF and DOCX files (render the DOCX with LibreOffice for comparison).
