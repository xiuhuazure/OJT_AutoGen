# Document Templates

Every document is built as an `AcademicDocument` (`src/services/documents/model.ts`) by a
builder, then rendered to DOCX and PDF from the same model. Template version:
`phinma-academic-v1`. All output is A4 with 1-inch margins, Times New Roman 12, justified, and
1.5 line spacing (configurable in Settings → Documents). There is no institutional logo unless
the student supplies an authorized one.

| Document | Builder | Folder | Formats | Source data |
|---|---|---|---|---|
| Daily record snapshot | `DailyService.writeSnapshot` | `02_Daily_Records/YYYY/Week_NN/<date>/` | JSON + original notes TXT | one confirmed day |
| Weekly Training Journal | `buildWeeklyJournal` | `04_Weekly_Training_Journals/Week_NN/` | DOCX, PDF | confirmed days + weekly reflection + captioned figures |
| One-Page Weekly Summary | `buildDigest` | `04_Weekly_Training_Journals/Week_NN/` | DOCX, PDF | digest draft + 1 figure |
| Daily Time Record (weekly / monthly / complete) | `buildDtr` + `dtrXlsx` | `03_DTR/Weekly`, `/Monthly`, `/Complete_Period` | DOCX, PDF, XLSX | `attendance_records` only |
| Weekly Accomplishment Report | `buildAccomplishmentReport` | `05_Weekly_Accomplishment_Reports/Week_NN/` | DOCX, PDF | confirmed activities |
| Workplace Participation and Evidence Report | `EvidenceService.exportWorkplaceReport` | `07_Workplace_Evidence/YYYY-MM/` | DOCX, PDF + JSON | confirmed workplace events + photos |
| Evidence Index | `exportEvidenceIndex` | `06_Task_Evidence/` | DOCX, PDF | task evidence |
| Narrative Report | `NarrativeReportService.build` | `08_Narrative_Report/Exports/` | DOCX, PDF (+ JSON snapshot in Drafts) | sections + records |
| Practicum Portfolio | `PortfolioService.build` | `09_Practicum_Portfolio/Portfolio_Exports/` | DOCX, PDF + folder copy | privacy-reviewed selection |
| Defense presentation | `DefenseService.pptx` / `handout` | `11_Final_Defense/Slides` | PPTX, PDF handout, notes TXT | slide outline |
| Submission package | `FinalAuditService.buildPackage` | `12_Final_Submission_Packages/Drafts` or `/Final` | ZIP + `Export_Manifest.json` + `Final_Audit.json` | latest versions |

## Weekly Training Journal

1. Title, **Student Information** table (name, program, institution, company, department, supervisor, week, inclusive dates, hours this week / cumulative / required).
2. **Weekly Accomplishments** summary.
3. **I. Daily Training Record**: for each day, the date and day number, hours, the approved first-person narrative, an optional reflection, and figures (*Figure N. caption*). Non-working days appear with their reason and 0 hours.
4. **II. Weekly Summary and Reflection**: summary of activities, technical competencies, professional development, challenges, and plans for next week.
5. Signature blocks for the student and supervisor (blank lines; never filled in by the app).

## Daily Time Record

Columns are exactly: **Date | Day | Time In | Time Out | Break | Hours Rendered | Tasks / Key Activities | Supervisor Initials**, followed by Weekly Total Hours and Cumulative Hours. The certification reads:

> I hereby certify that the above entries are true and correct records of the hours rendered during the period stated above.

Blocked or non-working days are zero-hour rows. Unconfirmed days count 0 hours and are marked.
Supervisor initials are handwritten on the printed copy.

## Weekly Accomplishment Report

Student and Training Information, Objectives for the Week (only if set), Accomplishments table
(Date, Task, Description, Output, Hours, with hours shown once per day), Major Accomplishments,
Technical Skills / Knowledge Applied, Problems Encountered and Solutions, Weekly Output /
Deliverables, and Remarks (Completed / Ongoing / For Revision / Pending).

## Narrative Report

Title page, approval sheet (blank signature placeholders), acknowledgement, table of contents
(a DOCX field that updates on open; PDF page numbers), training summary, Chapters 1–8 (with
timeline and tools tables computed from records), and Appendices A–I with an index. Sections are
classified as *generated* (drafted from records), *student* (the student's own writing, with
guided questions), *company* (official sources only), or *computed*.

## Versioning

File names follow `<Stem>_vNNN.<ext>`. Each export creates the next version. An export whose
source fingerprint no longer matches the records is flagged *outdated*.
