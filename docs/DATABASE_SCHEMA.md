# Database Schema

SQLite runs in the app through sql.js. The whole database persists atomically as one file
(`ojt_autogen.sqlite`, or `ojt_autogen_DEMO.sqlite` in demo mode) in the OS app-data folder.
Migrations live in `src/services/db/migrations.ts`, and applied versions are recorded in
`schema_migrations`. Current schema version: **1**. Column-level descriptions are in
[DATA_DICTIONARY.md](DATA_DICTIONARY.md).

**Secrets are never stored here.** `email_provider_settings.secret_ref` and the AI
`secretRef` are only names of entries in the OS credential store.

## Entity relationships (core)

```mermaid
erDiagram
  student_profiles ||--o{ ojt_placements : has
  ojt_placements ||--o{ ojt_schedules : "versioned schedule"
  ojt_schedules ||--o{ schedule_exceptions : "blocked dates"
  attendance_records ||--o| daily_logs : "same date"
  daily_logs ||--o{ daily_activities : "structured facts"
  daily_logs ||--o{ daily_narrative_versions : history
  daily_activities ||--o{ activity_technologies : tools
  daily_activities }o--o{ evidence_files : activity_evidence_links
  stored_files ||--o{ evidence_files : "original file"
  workplace_events ||--o{ workplace_event_images : photos
  workplace_event_images }o--|| evidence_files : image
  weekly_periods ||--o{ weekly_reports : "drafts per doc type"
  stored_files ||--o{ document_versions : "generated file"
  part_a_requirements ||--o{ part_a_documents : revisions
  part_a_documents }o--|| stored_files : file
  reminder_settings ||--o{ notification_history : "deliveries"
  notification_queue }o--|| email_provider_settings : "email channel"
```

## Design rules enforced by the schema

* `CHECK` constraints restrict every status column (attendance record state, daily log state,
  Part A status, weekly workflow status, reminder categories, and similar).
* `document_versions` is append-only per `(doc_type, scope_key, format)` with an increasing
  `version`. Files are never overwritten.
* `stored_files.sha256` supports duplicate detection and reconciliation.
* `audit_logs` records every significant change (attendance edits, confirmations, reopen reasons,
  overrides, N/A reasons, restores).

## Full DDL

```sql
CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE student_profiles (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL DEFAULT '',
  degree_program TEXT NOT NULL DEFAULT '',
  institution TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  year_section TEXT NOT NULL DEFAULT '',
  student_email TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE ojt_placements (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL DEFAULT '',
  company_address TEXT NOT NULL DEFAULT '',
  assigned_department TEXT NOT NULL DEFAULT '',
  position_title TEXT NOT NULL DEFAULT '',
  supervisor_name TEXT NOT NULL DEFAULT '',
  supervisor_designation TEXT NOT NULL DEFAULT 'Training Supervisor',
  required_hours REAL NOT NULL DEFAULT 500 CHECK (required_hours > 0),
  start_date TEXT,
  expected_end_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Versioned schedule rules. A new version is added for future changes so that
-- confirmed history is never silently rewritten.
CREATE TABLE ojt_schedules (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Manila',
  week_starts_on INTEGER NOT NULL DEFAULT 1,
  allow_overnight INTEGER NOT NULL DEFAULT 0,
  -- JSON: { "1": { "timeIn":"08:00","timeOut":"17:00","breakMinutes":60,"breaks":[{start,end,paid}] }, ... } keyed by weekday 0-6
  weekday_pattern TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_schedules_effective ON ojt_schedules(effective_from);

CREATE TABLE stored_files (
  id TEXT PRIMARY KEY,
  rel_path TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL,
  mime TEXT NOT NULL DEFAULT 'application/octet-stream',
  sha256 TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('original','generated','backup','snapshot')),
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE INDEX idx_files_sha ON stored_files(sha256);

CREATE TABLE schedule_exceptions (
  id TEXT PRIMARY KEY,
  exception_type TEXT NOT NULL CHECK (exception_type IN ('public_holiday','company_closure','approved_leave','planned_leave','rest_day','suspension','school_activity','other')),
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL, -- inclusive
  reason TEXT NOT NULL DEFAULT '',
  approval_status TEXT NOT NULL DEFAULT 'confirmed' CHECK (approval_status IN ('planned','requested','approved','rejected','confirmed')),
  source_type TEXT NOT NULL DEFAULT 'student' CHECK (source_type IN ('student','imported','school','company')),
  recurrence TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none','weekly','annual')),
  linked_file_id TEXT REFERENCES stored_files(id),
  affects_expected_workday INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT 'student',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT,
  CHECK (end_date >= start_date)
);
CREATE INDEX idx_exceptions_range ON schedule_exceptions(start_date, end_date);
CREATE UNIQUE INDEX uq_exceptions_same ON schedule_exceptions(exception_type, start_date, end_date, recurrence) WHERE archived_at IS NULL;

CREATE TABLE calendar_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('training_seminar','workplace_visit','deadline','supervisor_signoff','custom')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  start_time TEXT,
  end_time TEXT,
  all_day INTEGER NOT NULL DEFAULT 1,
  timezone TEXT NOT NULL DEFAULT 'Asia/Manila',
  description TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','imported','generated','linked')),
  source_record_id TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE INDEX idx_events_date ON calendar_events(start_date);

CREATE TABLE part_a_requirements (
  id TEXT PRIMARY KEY,
  req_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  folder TEXT NOT NULL,
  sort INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_uploaded' CHECK (status IN ('not_uploaded','uploaded','submitted','verified','needs_revision','not_applicable')),
  notes TEXT NOT NULL DEFAULT '',
  reviewer TEXT NOT NULL DEFAULT '',
  verification_date TEXT,
  na_reason TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE part_a_documents (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL REFERENCES part_a_requirements(id),
  file_id TEXT NOT NULL REFERENCES stored_files(id),
  revision INTEGER NOT NULL,
  is_current INTEGER NOT NULL DEFAULT 1,
  uploaded_at TEXT NOT NULL
);

CREATE TABLE weekly_periods (
  id TEXT PRIMARY KEY,
  week_number INTEGER NOT NULL UNIQUE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  workflow_status TEXT NOT NULL DEFAULT 'open' CHECK (workflow_status IN ('open','collected','validated','generated','student_review','ready_for_supervisor','signed','archived')),
  student_reviewed_at TEXT,
  student_signed_at TEXT,
  submitted_at TEXT,
  supervisor_reviewed_at TEXT,
  supervisor_signed_at TEXT,
  signed_file_id TEXT REFERENCES stored_files(id),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE attendance_records (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  time_in TEXT,
  time_out TEXT,
  break_minutes INTEGER,
  breaks TEXT NOT NULL DEFAULT '[]',
  work_arrangement TEXT NOT NULL DEFAULT 'office',
  overtime_approved INTEGER NOT NULL DEFAULT 0,
  remarks TEXT NOT NULL DEFAULT '',
  rendered_minutes INTEGER NOT NULL DEFAULT 0,
  record_state TEXT NOT NULL DEFAULT 'draft' CHECK (record_state IN ('draft','confirmed','rejected')),
  blocked_override_reason TEXT NOT NULL DEFAULT '',
  supervisor_initials TEXT NOT NULL DEFAULT '',
  confirmed_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_attendance_date ON attendance_records(date);

CREATE TABLE daily_logs (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL UNIQUE,
  original_note TEXT NOT NULL DEFAULT '',
  input_mode TEXT NOT NULL DEFAULT 'quick_text',
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','ai_draft','student_review','confirmed','included','approved')),
  narrative_draft TEXT NOT NULL DEFAULT '',
  reflection_draft TEXT NOT NULL DEFAULT '',
  edited_narrative TEXT NOT NULL DEFAULT '',
  approved_narrative TEXT NOT NULL DEFAULT '',
  approved_reflection TEXT NOT NULL DEFAULT '',
  draft_source TEXT NOT NULL DEFAULT '',
  ai_provider TEXT NOT NULL DEFAULT '',
  ai_model TEXT NOT NULL DEFAULT '',
  generated_at TEXT,
  review_flags TEXT NOT NULL DEFAULT '[]',
  follow_up_questions TEXT NOT NULL DEFAULT '[]',
  last_autosave_at TEXT,
  confirmed_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_daily_logs_date ON daily_logs(date);

CREATE TABLE daily_narrative_versions (
  id TEXT PRIMARY KEY,
  daily_log_id TEXT NOT NULL REFERENCES daily_logs(id),
  kind TEXT NOT NULL CHECK (kind IN ('original','generated','edited','approved','rewrite_preview')),
  narrative TEXT NOT NULL DEFAULT '',
  reflection TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_narrative_versions_log ON daily_narrative_versions(daily_log_id);

CREATE TABLE writing_preferences (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  detail_level TEXT NOT NULL DEFAULT 'standard' CHECK (detail_level IN ('concise','standard','detailed')),
  tone TEXT NOT NULL DEFAULT 'professional, sincere, and reflective',
  formality TEXT NOT NULL DEFAULT 'moderately formal',
  point_of_view TEXT NOT NULL DEFAULT 'first person',
  tense TEXT NOT NULL DEFAULT 'past',
  updated_at TEXT NOT NULL
);

CREATE TABLE daily_activities (
  id TEXT PRIMARY KEY,
  daily_log_id TEXT NOT NULL REFERENCES daily_logs(id),
  sort INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  tools TEXT NOT NULL DEFAULT '',
  output TEXT NOT NULL DEFAULT '',
  problem TEXT NOT NULL DEFAULT '',
  solution TEXT NOT NULL DEFAULT '',
  learning TEXT NOT NULL DEFAULT '',
  supervisor_feedback TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('planned','ongoing','completed','for_revision','pending')),
  category TEXT NOT NULL DEFAULT '',
  continued_from_id TEXT REFERENCES daily_activities(id),
  no_problem_confirmed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_activities_log ON daily_activities(daily_log_id);

CREATE TABLE activity_technologies (
  activity_id TEXT NOT NULL REFERENCES daily_activities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  PRIMARY KEY (activity_id, name)
);

CREATE TABLE tool_profiles (
  name TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT '',
  purpose TEXT NOT NULL DEFAULT '',
  proficiency_before TEXT NOT NULL DEFAULT '',
  proficiency_after TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE evidence_files (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES stored_files(id),
  scope TEXT NOT NULL DEFAULT 'task' CHECK (scope IN ('task','workplace','certificate','part_a','other')),
  title TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  narration TEXT NOT NULL DEFAULT '',
  narration_confirmed INTEGER NOT NULL DEFAULT 0,
  captured_date TEXT,
  related_date TEXT,
  week_number INTEGER,
  category TEXT NOT NULL DEFAULT 'screenshot',
  confidentiality TEXT NOT NULL DEFAULT 'internal' CHECK (confidentiality IN ('public','internal','confidential')),
  people_permission TEXT NOT NULL DEFAULT 'none_shown' CHECK (people_permission IN ('none_shown','permission_granted','not_confirmed')),
  portfolio_approved INTEGER NOT NULL DEFAULT 0,
  include_in_journal INTEGER NOT NULL DEFAULT 0,
  figure_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE INDEX idx_evidence_date ON evidence_files(related_date);

CREATE TABLE activity_evidence_links (
  activity_id TEXT NOT NULL REFERENCES daily_activities(id) ON DELETE CASCADE,
  evidence_id TEXT NOT NULL REFERENCES evidence_files(id),
  PRIMARY KEY (activity_id, evidence_id)
);

CREATE TABLE workplace_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  event_date TEXT NOT NULL,
  end_date TEXT,
  cadence TEXT NOT NULL DEFAULT 'monthly' CHECK (cadence IN ('weekly','monthly','custom')),
  category TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT '',
  context TEXT NOT NULL DEFAULT '',
  narrative TEXT NOT NULL DEFAULT '',
  student_role TEXT NOT NULL DEFAULT 'participated' CHECK (student_role IN ('participated','assisted','observed','attended','other')),
  observations TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT '',
  people_note TEXT NOT NULL DEFAULT '',
  related_dates TEXT NOT NULL DEFAULT '',
  confidentiality TEXT NOT NULL DEFAULT 'internal' CHECK (confidentiality IN ('public','internal','confidential')),
  portfolio_include INTEGER NOT NULL DEFAULT 0,
  review_status TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft','confirmed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE INDEX idx_workplace_date ON workplace_events(event_date);

CREATE TABLE workplace_event_images (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES workplace_events(id) ON DELETE CASCADE,
  evidence_id TEXT NOT NULL REFERENCES evidence_files(id),
  caption TEXT NOT NULL DEFAULT '',
  image_note TEXT NOT NULL DEFAULT '',
  figure_order INTEGER NOT NULL DEFAULT 0,
  include_in_report INTEGER NOT NULL DEFAULT 1
);

-- Editable document content per scope (e.g. week:1) and document type.
CREATE TABLE weekly_reports (
  id TEXT PRIMARY KEY,
  week_number INTEGER NOT NULL,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('journal','digest','accomplishment','dtr')),
  content TEXT NOT NULL DEFAULT '{}',
  content_source TEXT NOT NULL DEFAULT 'generated',
  review_state TEXT NOT NULL DEFAULT 'draft' CHECK (review_state IN ('draft','reviewed','approved')),
  source_fingerprint TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE (week_number, doc_type)
);

CREATE TABLE document_versions (
  id TEXT PRIMARY KEY,
  doc_type TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  format TEXT NOT NULL,
  file_id TEXT NOT NULL REFERENCES stored_files(id),
  template_version TEXT NOT NULL,
  source_ids TEXT NOT NULL DEFAULT '{}',
  source_fingerprint TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','approved','submitted','signed','final','archived')),
  generated_at TEXT NOT NULL,
  UNIQUE (doc_type, scope_key, version, format)
);
CREATE INDEX idx_docversions_scope ON document_versions(doc_type, scope_key);

CREATE TABLE document_approvals (
  id TEXT PRIMARY KEY,
  scope_key TEXT NOT NULL,
  doc_type TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);

CREATE TABLE narrative_sections (
  section_key TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  content_source TEXT NOT NULL DEFAULT 'empty' CHECK (content_source IN ('empty','generated','student','edited')),
  requires_student_input INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','approved')),
  updated_at TEXT NOT NULL
);

CREATE TABLE company_evaluations (
  id TEXT PRIMARY KEY,
  doc_kind TEXT NOT NULL UNIQUE CHECK (doc_kind IN ('company_evaluation','certificate_of_completion')),
  status TEXT NOT NULL DEFAULT 'not_requested' CHECK (status IN ('not_requested','requested','received','complete_signed')),
  requested_at TEXT,
  received_date TEXT,
  supervisor_name TEXT NOT NULL DEFAULT '',
  company_name TEXT NOT NULL DEFAULT '',
  is_signed INTEGER NOT NULL DEFAULT 0,
  file_id TEXT REFERENCES stored_files(id),
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE final_packages (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('draft','final')),
  file_id TEXT REFERENCES stored_files(id),
  manifest TEXT NOT NULL,
  audit_snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE defense_slides (
  id TEXT PRIMARY KEY,
  sort INTEGER NOT NULL,
  title TEXT NOT NULL,
  bullets TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  evidence_ids TEXT NOT NULL DEFAULT '[]',
  include INTEGER NOT NULL DEFAULT 1,
  reviewed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE checklist_templates (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('daily','weekly')),
  item_key TEXT NOT NULL,
  label TEXT NOT NULL,
  required INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  school_required INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL,
  UNIQUE (scope, item_key)
);

-- Manual overrides only; checklist state is otherwise derived from canonical records.
CREATE TABLE checklist_instances (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  period_key TEXT NOT NULL,
  item_key TEXT NOT NULL,
  override_state TEXT NOT NULL,
  reason TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'student',
  created_at TEXT NOT NULL,
  UNIQUE (scope, period_key, item_key)
);

CREATE TABLE reminder_settings (
  category TEXT PRIMARY KEY CHECK (category IN ('daily_log','daily_followup','weekly_closing','workplace_evidence','supervisor_followup','final_compilation','pending_leave')),
  enabled INTEGER NOT NULL DEFAULT 1,
  desktop INTEGER NOT NULL DEFAULT 1,
  email INTEGER NOT NULL DEFAULT 0,
  local_time TEXT,
  offset_minutes INTEGER NOT NULL DEFAULT 30,
  interval_days INTEGER NOT NULL DEFAULT 3,
  updated_at TEXT NOT NULL
);

CREATE TABLE notification_queue (
  id TEXT PRIMARY KEY,
  dedup_key TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email')),
  category TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  due_at TEXT NOT NULL,
  expires_at TEXT,
  state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sent','failed','expired','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TEXT,
  last_error_code TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (dedup_key, channel)
);

CREATE TABLE notification_history (
  id TEXT PRIMARY KEY,
  dedup_key TEXT NOT NULL,
  category TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('in_app','desktop','email')),
  state TEXT NOT NULL CHECK (state IN ('queued','sent','shown','skipped','snoozed','dismissed','failed','expired')),
  reason TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  target_route TEXT NOT NULL DEFAULT '',
  snooze_until TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_notif_history_key ON notification_history(dedup_key);
CREATE INDEX idx_notif_history_created ON notification_history(created_at);

CREATE TABLE email_provider_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0,
  consent_at TEXT,
  recipient TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT 'smtp',
  host TEXT NOT NULL DEFAULT '',
  port INTEGER NOT NULL DEFAULT 587,
  security TEXT NOT NULL DEFAULT 'starttls',
  username TEXT NOT NULL DEFAULT '',
  from_address TEXT NOT NULL DEFAULT '',
  secret_ref TEXT NOT NULL DEFAULT 'ojt-autogen/smtp-password',
  verified_at TEXT,
  last_success_at TEXT,
  last_error_code TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'student',
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_audit_entity ON audit_logs(entity, entity_id);

CREATE TABLE backup_history (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('database','workspace_zip')),
  trigger TEXT NOT NULL DEFAULT 'manual',
  rel_path TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  schema_version INTEGER NOT NULL,
  record_counts TEXT NOT NULL DEFAULT '{}'
);
```
