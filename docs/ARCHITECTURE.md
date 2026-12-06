# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Webview["Webview (React + TypeScript)"]
    UI[Pages & components] --> Store[zustand store / act()]
    Store --> Services
    subgraph Services["Domain services (pure TS)"]
      Daily[DailyService] --- Weekly[WeeklyService]
      Sched[Schedule engine] --- Rem[ReminderScheduler]
      Evid[EvidenceService] --- Final[FinalAuditService]
      Docs[AcademicDocument → DOCX/PDF/XLSX/PPTX]
    end
    Services --> Repo[Repo: SQL over sql.js]
    Services --> Port[Platform port]
  end
  Port -->|invoke| Rust["Tauri commands (Rust)"]
  Port -->|HTTP /__bridge| Bridge["Dev bridge (Vite, Node fs)"]
  Port --> NodeP["Node platform (tests)"]
  Rust --> FS[(Workspace folder)]
  Rust --> KC[(OS keychain)]
  Rust --> SMTP[[SMTP server]]
  Repo -->|atomic file| AppData[(app-data/ojt_autogen.sqlite)]
```

**Principles**

* **Local-first.** The database file lives in the OS app-data folder. Every generated or
  uploaded file lives in the student's workspace folder. Nothing leaves the machine unless the
  student enables AI drafting or email reminders.
* **One platform port** (`src/platform/types.ts`). Services never import Tauri, Node, or browser
  APIs, so the same code runs in the desktop app, in a browser through the dev bridge, and in
  Node integration tests that write real files.
* **Deterministic core.** Hours, dates, week numbers, due states, and checklists come from pure
  functions (`time/hours.ts`, `schedule/engine.ts`, `checklist/checklist.ts`,
  `reminders/engine.ts`). AI never produces them.
* **One document model, several renderers.** Builders produce an `AcademicDocument` (blocks:
  headings, paragraphs, tables, figures, signature blocks, TOC). `render/docx.ts` and
  `render/pdf.ts` render the same model, so DOCX and PDF match.

## Modules

| Path | Responsibility |
|---|---|
| `services/db` | migrations, `Repo` (typed queries, audit log), sql.js persistence with debounced atomic saves |
| `services/time`, `services/schedule` | dates in Asia/Manila (configurable), hour calculation, schedule versions, exceptions, `dayInfo` |
| `services/daily` | attendance → note → extraction → narrative → confirm → snapshot |
| `services/narrative` | offline extraction/composition, rewrite helpers, quality checks, weekly synthesis |
| `services/weekly` | weekly drafts (generated vs edited, staleness), versioned exports, DTR (weekly/monthly/complete), sign-off |
| `services/evidence` | task evidence, workplace events + photos, periodic workplace report, evidence index |
| `services/parta` | Part A clearance gate (manual verification, N/A with reason, override) |
| `services/checklist` | daily/weekly checklists derived from records; school-specific overrides |
| `services/reminders` | due-reminder engine (dedup, snooze, quiet hours, catch-up) + scheduler (in-app, desktop, email queue) |
| `services/final` | Narrative Report, portfolio + privacy review, completion documents, defense deck, final audit + package |
| `services/backup` | verified DB backups, workspace ZIP, previewed restore |
| `services/filesystem` | workspace structure, versioned names, manifest, reconciliation |
| `services/ai` | optional provider abstraction (Anthropic / OpenAI-compatible) with JSON-schema outputs |
| `src-tauri` | Rust commands: workspace I/O, approvals, dialogs, opener, keychain, SMTP, tray |

## Data flow for one day

```mermaid
sequenceDiagram
  participant S as Student
  participant UI as Daily Journal
  participant D as DailyService
  participant DB as SQLite
  participant W as Workspace
  S->>UI: confirm times (prefilled from schedule)
  UI->>D: saveAttendance → calculateRenderedHours
  D->>DB: attendance_records (draft)
  S->>UI: informal note (autosaved)
  UI->>D: process() → extract facts → compose narrative
  D->>DB: daily_logs + daily_activities + narrative version
  S->>UI: edit, then Confirm day
  UI->>D: confirm() (validates)
  D->>DB: approved narrative, state=confirmed
  D->>W: 02_Daily_Records/YYYY/Week_NN/date/Daily_Record_vNNN.json
```

## Background work

`state/store.ts` starts a 60-second loop that runs `ReminderScheduler.tick()`, the automatic 24-hour
backup, and a manifest refresh. In the desktop app, closing the window hides it to the tray, so
reminders keep firing. When the app is fully quit, nothing fires. On the next start, reminders are
reconciled once into a single catch-up summary.

## Security boundaries

See [SECURITY_AND_PRIVACY.md](SECURITY_AND_PRIVACY.md). In short:

* The webview has no general filesystem permission. Rust re-validates every path against roots the
  student approved in a native dialog.
* Secrets live only in the OS keychain.
* The SMTP password never crosses IPC.
