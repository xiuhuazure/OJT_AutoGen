# Local File System

## Two locations

| Location | Contents |
|---|---|
| **App-data folder** (OS default, e.g. `%APPDATA%/ph.edu.ojtautogen.app`, `~/Library/Application Support/ph.edu.ojtautogen.app`, `~/.local/share/ph.edu.ojtautogen.app`) | `ojt_autogen.sqlite`, `ojt_autogen_DEMO.sqlite`, `ui_state.json` (last mode), `approved_roots.json` (folders you allowed) |
| **Workspace folder** (chosen by you) | all documents, uploads, snapshots, backups, and the manifest |

## Workspace structure

```
OJT_AutoGen_<Company>_<Year>/
├── 00_Profile_and_Settings/            Workspace_Manifest.json
├── 01_Pre_Deployment_Documents/        Part A originals (every revision kept)
├── 02_Daily_Records/YYYY/Week_NN/<date>/  Daily_Record_vNNN.json, Original_Notes_vNNN.txt
├── 03_DTR/{Weekly,Monthly,Complete_Period}/
├── 04_Weekly_Training_Journals/Week_NN/   journal + one-page summary, signed scans
├── 05_Weekly_Accomplishment_Reports/Week_NN/
├── 06_Task_Evidence/Week_NN/<date>/       evidence originals, Evidence_Index_vNNN
├── 07_Workplace_Evidence/YYYY-MM/         photos, periodic reports
├── 08_Narrative_Report/{Drafts,Approved,Exports}/
├── 09_Practicum_Portfolio/{Technical_Evidence,Workplace_Evidence,Certificates,Project_Outputs,Portfolio_Exports}/
├── 10_Company_Evaluation_and_Completion/{Company_Evaluation,Certificate_of_Completion}/
├── 11_Final_Defense/{Slides,Speaker_Notes,Supporting_Visuals}/
├── 12_Final_Submission_Packages/{Drafts,Final}/
└── 99_Backups_and_Manifests/{Database_Backups,Workspace_Manifests,Recovery_Reports,Archived}/
```

## Rules

* **Versioned, never overwritten.** Generated files are named `<Stem>_vNNN.<ext>`. The next export
  writes `vNNN+1`, and earlier versions stay. Writes refuse to overwrite unless a caller asks
  explicitly; only the manifest and app-data files do.
* **Atomic writes.** Each write goes to a hidden temp file in the same folder, the size is
  verified, then the file is renamed into place. Leftover `.…tmp` files are cleaned during
  reconciliation.
* **Originals are stored once.** Uploads are checksummed (SHA-256). Uploading an identical file
  again links the existing copy. Display titles never rename files.
* **Sanitized names.** Segments are cleaned of reserved names (`CON`, `NUL`…), illegal characters,
  and traversal.
* **Restricted access.** In the desktop app, Rust re-validates every path inside a folder you
  approved in a native dialog (or confirmed in a native prompt). Symlink escapes are refused.
* **Manifest.** `00_Profile_and_Settings/Workspace_Manifest.json` lists every registered file
  with its size, hash, origin, and document version, and is refreshed in the background.
* **Reconciliation** (Files → *Check files*) reports missing files, files changed outside the
  app, and unrecognised files.

## Backups and restore

* A verified database backup (reopened, `PRAGMA integrity_check`) is taken automatically every
  24 hours, before every restore, and on demand, in `99_Backups_and_Manifests/Database_Backups`.
* *Full workspace ZIP* bundles every file plus the database.
* A restore always shows a preview first (student, company, record counts, integrity, schema
  version) and requires typing `RESTORE`. Workspace files restore only into a new folder.
  Existing files are reported as conflicts and are never overwritten.
