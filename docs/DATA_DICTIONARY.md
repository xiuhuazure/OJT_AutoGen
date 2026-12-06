# Data Dictionary

Generated from the live migration (`PRAGMA table_info`). Status values are listed in the `CHECK`
constraints in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

## Conventions

* `id` is a random UUID (TEXT). Timestamps (`*_at`) are ISO-8601 UTC instants.
* Calendar dates (`date`, `*_date`) are `YYYY-MM-DD` in the configured timezone (default
  Asia/Manila).
* Times are `HH:MM`, 24-hour.
* `rendered_minutes` is the single source of hours. Displayed hours are `minutes / 60` rounded to
  2 decimals and formatted to 1 decimal.
* Booleans are INTEGER 0/1. JSON columns (`breaks`, `pattern`, `review_flags`, `source_ids`,
  `detail`, `record_counts`, `value`) hold UTF-8 JSON text.
* `rel_path` is always workspace-relative, using forward slashes.

## Key meanings

| Table.column | Meaning |
|---|---|
| attendance_records.record_state | `draft` until the student confirms the day; only `confirmed` rows count toward approved hours |
| attendance_records.blocked_override_reason | required when work is recorded on a blocked (holiday/leave/closure) date |
| daily_logs.original_note | the student's own words, never modified by the app |
| daily_logs.narrative_draft / edited_narrative / approved_narrative | generated draft, student edit, and the confirmed text, kept separately |
| schedule_exceptions.affects_expected_workday | blocks change expected workdays; they never create hours |
| part_a_requirements.status | `uploaded` ≠ `verified`; `not_applicable` requires `na_reason` |
| weekly_reports.content_source | `generated` drafts refresh when records change; `edited` drafts are kept and marked stale |
| document_versions.source_fingerprint | hash of the source records, used to detect outdated exports |
| notification_history.dedup_key | e.g. `daily_log:2026-12-15`; prevents duplicate reminders |
| email_provider_settings.secret_ref | name of the OS keychain entry, never the password |

## Tables

### `app_settings`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| key | TEXT | yes |  | PK |
| value | TEXT | NOT NULL |  |  |
| updated_at | TEXT | NOT NULL |  |  |

### `student_profiles`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| full_name | TEXT | NOT NULL | '' |  |
| degree_program | TEXT | NOT NULL | '' |  |
| institution | TEXT | NOT NULL | '' |  |
| department | TEXT | NOT NULL | '' |  |
| year_section | TEXT | NOT NULL | '' |  |
| student_email | TEXT | NOT NULL | '' |  |
| created_at | TEXT | NOT NULL |  |  |
| updated_at | TEXT | NOT NULL |  |  |

### `ojt_placements`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| company_name | TEXT | NOT NULL | '' |  |
| company_address | TEXT | NOT NULL | '' |  |
| assigned_department | TEXT | NOT NULL | '' |  |
| position_title | TEXT | NOT NULL | '' |  |
| supervisor_name | TEXT | NOT NULL | '' |  |
| supervisor_designation | TEXT | NOT NULL | 'Training Supervisor' |  |
| required_hours | REAL | NOT NULL | 500 |  |
| start_date | TEXT | yes |  |  |
| expected_end_date | TEXT | yes |  |  |
| created_at | TEXT | NOT NULL |  |  |
| updated_at | TEXT | NOT NULL |  |  |

### `ojt_schedules`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| version | INTEGER | NOT NULL |  |  |
| effective_from | TEXT | NOT NULL |  |  |
| effective_to | TEXT | yes |  |  |
| timezone | TEXT | NOT NULL | 'Asia/Manila' |  |
| week_starts_on | INTEGER | NOT NULL | 1 |  |
| allow_overnight | INTEGER | NOT NULL | 0 |  |
| weekday_pattern | TEXT | NOT NULL |  |  |
| note | TEXT | NOT NULL | '' |  |
| created_at | TEXT | NOT NULL |  |  |

### `stored_files`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| rel_path | TEXT | NOT NULL |  |  |
| original_name | TEXT | NOT NULL | '' |  |
| size | INTEGER | NOT NULL |  |  |
| mime | TEXT | NOT NULL | 'application/octet-stream' |  |
| sha256 | TEXT | NOT NULL |  |  |
| origin | TEXT | NOT NULL |  |  |
| status | TEXT | NOT NULL | 'active' |  |
| created_at | TEXT | NOT NULL |  |  |
| archived_at | TEXT | yes |  |  |

### `schedule_exceptions`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| exception_type | TEXT | NOT NULL |  |  |
| title | TEXT | NOT NULL |  |  |
| start_date | TEXT | NOT NULL |  |  |
| end_date | TEXT | NOT NULL |  |  |
| reason | TEXT | NOT NULL | '' |  |
| approval_status | TEXT | NOT NULL | 'confirmed' |  |
| source_type | TEXT | NOT NULL | 'student' |  |
| recurrence | TEXT | NOT NULL | 'none' |  |
| linked_file_id | TEXT | yes |  |  → stored_files.id |
| affects_expected_workday | INTEGER | NOT NULL | 1 |  |
| created_by | TEXT | NOT NULL | 'student' |  |
| created_at | TEXT | NOT NULL |  |  |
| updated_at | TEXT | NOT NULL |  |  |
| archived_at | TEXT | yes |  |  |

### `calendar_events`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| title | TEXT | NOT NULL |  |  |
| event_type | TEXT | NOT NULL |  |  |
| start_date | TEXT | NOT NULL |  |  |
| end_date | TEXT | NOT NULL |  |  |
| start_time | TEXT | yes |  |  |
| end_time | TEXT | yes |  |  |
| all_day | INTEGER | NOT NULL | 1 |  |
| timezone | TEXT | NOT NULL | 'Asia/Manila' |  |
| description | TEXT | NOT NULL | '' |  |
| source_type | TEXT | NOT NULL | 'manual' |  |
| source_record_id | TEXT | yes |  |  |
| status | TEXT | NOT NULL | 'scheduled' |  |
| created_at | TEXT | NOT NULL |  |  |
| updated_at | TEXT | NOT NULL |  |  |
| archived_at | TEXT | yes |  |  |

### `part_a_requirements`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| req_key | TEXT | NOT NULL |  |  |
| name | TEXT | NOT NULL |  |  |
| folder | TEXT | NOT NULL |  |  |
| sort | INTEGER | NOT NULL |  |  |
| status | TEXT | NOT NULL | 'not_uploaded' |  |
| notes | TEXT | NOT NULL | '' |  |
| reviewer | TEXT | NOT NULL | '' |  |
| verification_date | TEXT | yes |  |  |
| na_reason | TEXT | NOT NULL | '' |  |
| updated_at | TEXT | NOT NULL |  |  |

### `part_a_documents`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| requirement_id | TEXT | NOT NULL |  |  → part_a_requirements.id |
| file_id | TEXT | NOT NULL |  |  → stored_files.id |
| revision | INTEGER | NOT NULL |  |  |
| is_current | INTEGER | NOT NULL | 1 |  |
| uploaded_at | TEXT | NOT NULL |  |  |

### `weekly_periods`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| week_number | INTEGER | NOT NULL |  |  |
| start_date | TEXT | NOT NULL |  |  |
| end_date | TEXT | NOT NULL |  |  |
| workflow_status | TEXT | NOT NULL | 'open' |  |
| student_reviewed_at | TEXT | yes |  |  |
| student_signed_at | TEXT | yes |  |  |
| submitted_at | TEXT | yes |  |  |
| supervisor_reviewed_at | TEXT | yes |  |  |
| supervisor_signed_at | TEXT | yes |  |  |
| signed_file_id | TEXT | yes |  |  → stored_files.id |
| notes | TEXT | NOT NULL | '' |  |
| created_at | TEXT | NOT NULL |  |  |
| updated_at | TEXT | NOT NULL |  |  |

### `attendance_records`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| date | TEXT | NOT NULL |  |  |
| status | TEXT | NOT NULL |  |  |
| time_in | TEXT | yes |  |  |
| time_out | TEXT | yes |  |  |
| break_minutes | INTEGER | yes |  |  |
| breaks | TEXT | NOT NULL | '[]' |  |
| work_arrangement | TEXT | NOT NULL | 'office' |  |
| overtime_approved | INTEGER | NOT NULL | 0 |  |
| remarks | TEXT | NOT NULL | '' |  |
| rendered_minutes | INTEGER | NOT NULL | 0 |  |
| record_state | TEXT | NOT NULL | 'draft' |  |
| blocked_override_reason | TEXT | NOT NULL | '' |  |
| supervisor_initials | TEXT | NOT NULL | '' |  |
| confirmed_at | TEXT | yes |  |  |
| revision | INTEGER | NOT NULL | 1 |  |
| created_at | TEXT | NOT NULL |  |  |
| updated_at | TEXT | NOT NULL |  |  |

### `daily_logs`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| date | TEXT | NOT NULL |  |  |
| original_note | TEXT | NOT NULL | '' |  |
| input_mode | TEXT | NOT NULL | 'quick_text' |  |
| state | TEXT | NOT NULL | 'draft' |  |
| narrative_draft | TEXT | NOT NULL | '' |  |
| reflection_draft | TEXT | NOT NULL | '' |  |
| edited_narrative | TEXT | NOT NULL | '' |  |
| approved_narrative | TEXT | NOT NULL | '' |  |
| approved_reflection | TEXT | NOT NULL | '' |  |
| draft_source | TEXT | NOT NULL | '' |  |
| ai_provider | TEXT | NOT NULL | '' |  |
| ai_model | TEXT | NOT NULL | '' |  |
| generated_at | TEXT | yes |  |  |
| review_flags | TEXT | NOT NULL | '[]' |  |
| follow_up_questions | TEXT | NOT NULL | '[]' |  |
| last_autosave_at | TEXT | yes |  |  |
| confirmed_at | TEXT | yes |  |  |
| revision | INTEGER | NOT NULL | 1 |  |
| created_at | TEXT | NOT NULL |  |  |
| updated_at | TEXT | NOT NULL |  |  |

### `daily_narrative_versions`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| daily_log_id | TEXT | NOT NULL |  |  → daily_logs.id |
| kind | TEXT | NOT NULL |  |  |
| narrative | TEXT | NOT NULL | '' |  |
| reflection | TEXT | NOT NULL | '' |  |
| source | TEXT | NOT NULL | '' |  |
| provider | TEXT | NOT NULL | '' |  |
| model | TEXT | NOT NULL | '' |  |
| created_at | TEXT | NOT NULL |  |  |

### `writing_preferences`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | INTEGER | yes |  | PK |
| detail_level | TEXT | NOT NULL | 'standard' |  |
| tone | TEXT | NOT NULL | 'professional, sincere, and reflective' |  |
| formality | TEXT | NOT NULL | 'moderately formal' |  |
| point_of_view | TEXT | NOT NULL | 'first person' |  |
| tense | TEXT | NOT NULL | 'past' |  |
| updated_at | TEXT | NOT NULL |  |  |

### `daily_activities`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| daily_log_id | TEXT | NOT NULL |  |  → daily_logs.id |
| sort | INTEGER | NOT NULL | 0 |  |
| title | TEXT | NOT NULL | '' |  |
| description | TEXT | NOT NULL | '' |  |
| tools | TEXT | NOT NULL | '' |  |
| output | TEXT | NOT NULL | '' |  |
| problem | TEXT | NOT NULL | '' |  |
| solution | TEXT | NOT NULL | '' |  |
| learning | TEXT | NOT NULL | '' |  |
| supervisor_feedback | TEXT | NOT NULL | '' |  |
| status | TEXT | NOT NULL | 'completed' |  |
| category | TEXT | NOT NULL | '' |  |
| continued_from_id | TEXT | yes |  |  → daily_activities.id |
| no_problem_confirmed | INTEGER | NOT NULL | 0 |  |
| created_at | TEXT | NOT NULL |  |  |
| updated_at | TEXT | NOT NULL |  |  |

### `activity_technologies`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| activity_id | TEXT | NOT NULL |  | PK → daily_activities.id |
| name | TEXT | NOT NULL |  | PK |

### `tool_profiles`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| name | TEXT | yes |  | PK |
| category | TEXT | NOT NULL | '' |  |
| purpose | TEXT | NOT NULL | '' |  |
| proficiency_before | TEXT | NOT NULL | '' |  |
| proficiency_after | TEXT | NOT NULL | '' |  |
| updated_at | TEXT | NOT NULL |  |  |

### `evidence_files`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| file_id | TEXT | NOT NULL |  |  → stored_files.id |
| scope | TEXT | NOT NULL | 'task' |  |
| title | TEXT | NOT NULL |  |  |
| caption | TEXT | NOT NULL | '' |  |
| narration | TEXT | NOT NULL | '' |  |
| narration_confirmed | INTEGER | NOT NULL | 0 |  |
| captured_date | TEXT | yes |  |  |
| related_date | TEXT | yes |  |  |
| week_number | INTEGER | yes |  |  |
| category | TEXT | NOT NULL | 'screenshot' |  |
| confidentiality | TEXT | NOT NULL | 'internal' |  |
| people_permission | TEXT | NOT NULL | 'none_shown' |  |
| portfolio_approved | INTEGER | NOT NULL | 0 |  |
| include_in_journal | INTEGER | NOT NULL | 0 |  |
| figure_order | INTEGER | NOT NULL | 0 |  |
| created_at | TEXT | NOT NULL |  |  |
| updated_at | TEXT | NOT NULL |  |  |
| archived_at | TEXT | yes |  |  |

### `activity_evidence_links`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| activity_id | TEXT | NOT NULL |  | PK → daily_activities.id |
| evidence_id | TEXT | NOT NULL |  | PK → evidence_files.id |

### `workplace_events`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| title | TEXT | NOT NULL |  |  |
| event_date | TEXT | NOT NULL |  |  |
| end_date | TEXT | yes |  |  |
| cadence | TEXT | NOT NULL | 'monthly' |  |
| category | TEXT | NOT NULL |  |  |
| department | TEXT | NOT NULL | '' |  |
| context | TEXT | NOT NULL | '' |  |
| narrative | TEXT | NOT NULL | '' |  |
| student_role | TEXT | NOT NULL | 'participated' |  |
| observations | TEXT | NOT NULL | '' |  |
| outcome | TEXT | NOT NULL | '' |  |
| people_note | TEXT | NOT NULL | '' |  |
| related_dates | TEXT | NOT NULL | '' |  |
| confidentiality | TEXT | NOT NULL | 'internal' |  |
| portfolio_include | INTEGER | NOT NULL | 0 |  |
| review_status | TEXT | NOT NULL | 'draft' |  |
| created_at | TEXT | NOT NULL |  |  |
| updated_at | TEXT | NOT NULL |  |  |
| archived_at | TEXT | yes |  |  |

### `workplace_event_images`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| event_id | TEXT | NOT NULL |  |  → workplace_events.id |
| evidence_id | TEXT | NOT NULL |  |  → evidence_files.id |
| caption | TEXT | NOT NULL | '' |  |
| image_note | TEXT | NOT NULL | '' |  |
| figure_order | INTEGER | NOT NULL | 0 |  |
| include_in_report | INTEGER | NOT NULL | 1 |  |

### `weekly_reports`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| week_number | INTEGER | NOT NULL |  |  |
| doc_type | TEXT | NOT NULL |  |  |
| content | TEXT | NOT NULL | '{}' |  |
| content_source | TEXT | NOT NULL | 'generated' |  |
| review_state | TEXT | NOT NULL | 'draft' |  |
| source_fingerprint | TEXT | NOT NULL | '' |  |
| updated_at | TEXT | NOT NULL |  |  |

### `document_versions`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| doc_type | TEXT | NOT NULL |  |  |
| scope_key | TEXT | NOT NULL |  |  |
| version | INTEGER | NOT NULL |  |  |
| format | TEXT | NOT NULL |  |  |
| file_id | TEXT | NOT NULL |  |  → stored_files.id |
| template_version | TEXT | NOT NULL |  |  |
| source_ids | TEXT | NOT NULL | '{}' |  |
| source_fingerprint | TEXT | NOT NULL | '' |  |
| status | TEXT | NOT NULL | 'draft' |  |
| generated_at | TEXT | NOT NULL |  |  |

### `document_approvals`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| scope_key | TEXT | NOT NULL |  |  |
| doc_type | TEXT | NOT NULL |  |  |
| action | TEXT | NOT NULL |  |  |
| actor | TEXT | NOT NULL |  |  |
| note | TEXT | NOT NULL | '' |  |
| at | TEXT | NOT NULL |  |  |

### `narrative_sections`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| section_key | TEXT | yes |  | PK |
| title | TEXT | NOT NULL |  |  |
| content | TEXT | NOT NULL | '' |  |
| content_source | TEXT | NOT NULL | 'empty' |  |
| requires_student_input | INTEGER | NOT NULL | 0 |  |
| status | TEXT | NOT NULL | 'draft' |  |
| updated_at | TEXT | NOT NULL |  |  |

### `company_evaluations`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| doc_kind | TEXT | NOT NULL |  |  |
| status | TEXT | NOT NULL | 'not_requested' |  |
| requested_at | TEXT | yes |  |  |
| received_date | TEXT | yes |  |  |
| supervisor_name | TEXT | NOT NULL | '' |  |
| company_name | TEXT | NOT NULL | '' |  |
| is_signed | INTEGER | NOT NULL | 0 |  |
| file_id | TEXT | yes |  |  → stored_files.id |
| notes | TEXT | NOT NULL | '' |  |
| updated_at | TEXT | NOT NULL |  |  |

### `final_packages`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| version | INTEGER | NOT NULL |  |  |
| kind | TEXT | NOT NULL |  |  |
| file_id | TEXT | yes |  |  → stored_files.id |
| manifest | TEXT | NOT NULL |  |  |
| audit_snapshot | TEXT | NOT NULL |  |  |
| created_at | TEXT | NOT NULL |  |  |

### `defense_slides`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| sort | INTEGER | NOT NULL |  |  |
| title | TEXT | NOT NULL |  |  |
| bullets | TEXT | NOT NULL | '[]' |  |
| notes | TEXT | NOT NULL | '' |  |
| evidence_ids | TEXT | NOT NULL | '[]' |  |
| include | INTEGER | NOT NULL | 1 |  |
| reviewed | INTEGER | NOT NULL | 0 |  |
| updated_at | TEXT | NOT NULL |  |  |

### `checklist_templates`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| scope | TEXT | NOT NULL |  |  |
| item_key | TEXT | NOT NULL |  |  |
| label | TEXT | NOT NULL |  |  |
| required | INTEGER | NOT NULL | 1 |  |
| enabled | INTEGER | NOT NULL | 1 |  |
| school_required | INTEGER | NOT NULL | 0 |  |
| sort | INTEGER | NOT NULL |  |  |

### `checklist_instances`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| scope | TEXT | NOT NULL |  |  |
| period_key | TEXT | NOT NULL |  |  |
| item_key | TEXT | NOT NULL |  |  |
| override_state | TEXT | NOT NULL |  |  |
| reason | TEXT | NOT NULL |  |  |
| actor | TEXT | NOT NULL | 'student' |  |
| created_at | TEXT | NOT NULL |  |  |

### `reminder_settings`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| category | TEXT | yes |  | PK |
| enabled | INTEGER | NOT NULL | 1 |  |
| desktop | INTEGER | NOT NULL | 1 |  |
| email | INTEGER | NOT NULL | 0 |  |
| local_time | TEXT | yes |  |  |
| offset_minutes | INTEGER | NOT NULL | 30 |  |
| interval_days | INTEGER | NOT NULL | 3 |  |
| updated_at | TEXT | NOT NULL |  |  |

### `notification_queue`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| dedup_key | TEXT | NOT NULL |  |  |
| channel | TEXT | NOT NULL |  |  |
| category | TEXT | NOT NULL |  |  |
| subject | TEXT | NOT NULL |  |  |
| body | TEXT | NOT NULL |  |  |
| due_at | TEXT | NOT NULL |  |  |
| expires_at | TEXT | yes |  |  |
| state | TEXT | NOT NULL | 'queued' |  |
| attempts | INTEGER | NOT NULL | 0 |  |
| next_retry_at | TEXT | yes |  |  |
| last_error_code | TEXT | NOT NULL | '' |  |
| created_at | TEXT | NOT NULL |  |  |

### `notification_history`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| dedup_key | TEXT | NOT NULL |  |  |
| category | TEXT | NOT NULL |  |  |
| channel | TEXT | NOT NULL |  |  |
| state | TEXT | NOT NULL |  |  |
| reason | TEXT | NOT NULL | '' |  |
| title | TEXT | NOT NULL | '' |  |
| body | TEXT | NOT NULL | '' |  |
| target_route | TEXT | NOT NULL | '' |  |
| snooze_until | TEXT | yes |  |  |
| created_at | TEXT | NOT NULL |  |  |

### `email_provider_settings`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | INTEGER | yes |  | PK |
| enabled | INTEGER | NOT NULL | 0 |  |
| consent_at | TEXT | yes |  |  |
| recipient | TEXT | NOT NULL | '' |  |
| provider | TEXT | NOT NULL | 'smtp' |  |
| host | TEXT | NOT NULL | '' |  |
| port | INTEGER | NOT NULL | 587 |  |
| security | TEXT | NOT NULL | 'starttls' |  |
| username | TEXT | NOT NULL | '' |  |
| from_address | TEXT | NOT NULL | '' |  |
| secret_ref | TEXT | NOT NULL | 'ojt-autogen/smtp-password' |  |
| verified_at | TEXT | yes |  |  |
| last_success_at | TEXT | yes |  |  |
| last_error_code | TEXT | NOT NULL | '' |  |
| updated_at | TEXT | NOT NULL |  |  |

### `audit_logs`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| at | TEXT | NOT NULL |  |  |
| actor | TEXT | NOT NULL | 'student' |  |
| action | TEXT | NOT NULL |  |  |
| entity | TEXT | NOT NULL |  |  |
| entity_id | TEXT | NOT NULL | '' |  |
| detail | TEXT | NOT NULL | '{}' |  |

### `backup_history`

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | TEXT | yes |  | PK |
| at | TEXT | NOT NULL |  |  |
| kind | TEXT | NOT NULL |  |  |
| trigger | TEXT | NOT NULL | 'manual' |  |
| rel_path | TEXT | NOT NULL |  |  |
| size | INTEGER | NOT NULL |  |  |
| sha256 | TEXT | NOT NULL |  |  |
| verified | INTEGER | NOT NULL | 0 |  |
| schema_version | INTEGER | NOT NULL |  |  |
| record_counts | TEXT | NOT NULL | '{}' |  |
