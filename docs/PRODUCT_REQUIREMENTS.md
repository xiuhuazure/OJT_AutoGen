# Product Requirements

Source: *OJT AutoGen Master Prompt V4 (Calendar, Checklist, Reminders)*, the authoritative
specification. *HTML Mockup V3* is the visual and interaction reference.

## Goal

Make the daily OJT documentation routine take minutes, and turn it automatically into complete,
consistently formatted, honest academic records stored in a local folder the student controls.

## Users

A single student intern on a personal Windows, macOS, or Linux computer. Supervisors and
advisers receive printed or exported documents and are not app users.

## Requirement status

| # | Requirement | Status | Where |
|---|---|---|---|
| R1 | Local-first desktop app (Tauri 2, React, TS, SQLite) | Done | `src-tauri`, `src` |
| R2 | Workspace folders 00–12, 99; versioned `_vNNN` files that are never overwritten; manifest; reconcile | Done | `services/filesystem` |
| R3 | Profile, placement, versioned schedules, Asia/Manila timezone | Done | onboarding, Settings |
| R4 | Part A gate: real documents only, Uploaded ≠ Verified, N/A with reason + confirmation, override with reason | Done | Part A page |
| R5 | Narrative-first daily logger (note → facts → narrative → confirm → snapshot; reopen with reason; history) | Done | Daily Journal |
| R6 | Deterministic hours; DTR with exact columns and certification; weekly, monthly, and complete-period; XLSX | Done | Reports → DTR |
| R7 | Weekly Training Journal, one-page summary, accomplishment report; drafts kept separate from edits; stale detection; one-action closing; sign-off tracking | Done | Journal & Reports |
| R8 | Task evidence + Workplace Evidence Report on a cadence; photos are never a report on their own | Done | Evidence |
| R9 | Calendar month/week/agenda; blocks never create hours; conflict checks; events | Done | OJT Calendar |
| R10 | Derived daily/weekly checklists with school-specific overrides (core items cannot be overridden) | Done | Today, Reports, Settings |
| R11 | Reminders: in-app, desktop, optional SMTP (keychain); dedup, snooze, quiet hours, catch-up without a flood; blocked days suppressed | Done | Settings → Reminders/Email |
| R12 | Final Narrative Report (Ch 1–8, appendices A–I, TOC), portfolio with privacy review, company evaluation and certificate uploads, defense PPTX, final audit, ZIP package | Done | Final Compilation, Defense |
| R13 | Academic format: A4, 1", TNR 12, justified, 1.5; PHINMA palette; no fabricated branding | Done | document renderers |
| R14 | Optional AI with consent; drafts only; offline fallback | Done | Settings → AI |
| R15 | DEMO DATA mode, separate and labelled; Week 1 = 40.0/500, 460 remaining, 8% | Done | onboarding, banner |
| R16 | Backup/restore with verification and preview | Done | Files & Backups |
| R17 | Reminders while the app is fully quit | Not possible by design — tray + autostart instead; stated honestly in the UI | Settings → Reminders |

## Non-goals

* Generating or simulating signatures, attendance, feedback, company facts, or reflections.
* Multi-user or cloud sync.
* Supervisor-side approval inside the app.
