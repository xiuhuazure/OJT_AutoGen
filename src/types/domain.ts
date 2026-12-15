import type { ISODate } from '@/services/time/dates';
import type { BreakSegment } from '@/services/time/hours';

export interface StudentProfile {
  id: string;
  full_name: string;
  degree_program: string;
  institution: string;
  department: string;
  year_section: string;
  student_email: string;
}

export interface Placement {
  id: string;
  company_name: string;
  company_address: string;
  assigned_department: string;
  position_title: string;
  supervisor_name: string;
  supervisor_designation: string;
  required_hours: number;
  start_date: ISODate | null;
  expected_end_date: ISODate | null;
}

export interface DayShift {
  timeIn: string;
  timeOut: string;
  breakMinutes: number;
  breaks?: BreakSegment[];
}

/** keyed by weekday "0".."6" (0 = Sunday); missing key = not a workday */
export type WeekdayPattern = Partial<Record<string, DayShift>>;

export interface Schedule {
  id: string;
  version: number;
  effective_from: ISODate;
  effective_to: ISODate | null;
  timezone: string;
  week_starts_on: number;
  allow_overnight: boolean;
  pattern: WeekdayPattern;
  note: string;
}

export type ExceptionType =
  | 'public_holiday'
  | 'company_closure'
  | 'approved_leave'
  | 'planned_leave'
  | 'rest_day'
  | 'suspension'
  | 'school_activity'
  | 'other';

export type ApprovalStatus = 'planned' | 'requested' | 'approved' | 'rejected' | 'confirmed';

export interface ScheduleException {
  id: string;
  exception_type: ExceptionType;
  title: string;
  start_date: ISODate;
  end_date: ISODate;
  reason: string;
  approval_status: ApprovalStatus;
  source_type: 'student' | 'imported' | 'school' | 'company';
  recurrence: 'none' | 'weekly' | 'annual';
  linked_file_id: string | null;
  affects_expected_workday: boolean;
  created_at: string;
  updated_at: string;
}

export type CalendarEventType = 'training_seminar' | 'workplace_visit' | 'deadline' | 'supervisor_signoff' | 'custom';

export interface CalendarEvent {
  id: string;
  title: string;
  event_type: CalendarEventType;
  start_date: ISODate;
  end_date: ISODate;
  start_time: string | null;
  end_time: string | null;
  all_day: boolean;
  description: string;
  source_type: string;
  source_record_id: string | null;
  status: string;
}

export interface AttendanceStatusDef {
  key: string;
  label: string;
  countsHours: boolean;
  requiresTimes: boolean;
  requiresJournal: boolean;
  /** non-working statuses render as zero-hour DTR rows */
  nonWorking: boolean;
}

export interface AttendanceRecord {
  sessions?: import('@/services/time/hours').WorkSession[];
  id: string;
  date: ISODate;
  status: string;
  time_in: string | null;
  time_out: string | null;
  break_minutes: number | null;
  breaks: BreakSegment[];
  work_arrangement: string;
  overtime_approved: boolean;
  remarks: string;
  rendered_minutes: number;
  record_state: 'draft' | 'confirmed' | 'rejected';
  blocked_override_reason: string;
  supervisor_initials: string;
  confirmed_at: string | null;
  revision: number;
  updated_at: string;
}

export type DailyLogState = 'draft' | 'ai_draft' | 'student_review' | 'confirmed' | 'included' | 'approved';

export interface DailyLog {
  id: string;
  date: ISODate;
  original_note: string;
  input_mode: string;
  state: DailyLogState;
  narrative_draft: string;
  reflection_draft: string;
  edited_narrative: string;
  approved_narrative: string;
  approved_reflection: string;
  draft_source: string;
  ai_provider: string;
  ai_model: string;
  generated_at: string | null;
  review_flags: string[];
  follow_up_questions: string[];
  last_autosave_at: string | null;
  confirmed_at: string | null;
  revision: number;
  updated_at: string;
}

export type ActivityStatus = 'planned' | 'ongoing' | 'completed' | 'for_revision' | 'pending';

export interface DailyActivity {
  id: string;
  daily_log_id: string;
  sort: number;
  title: string;
  description: string;
  tools: string;
  output: string;
  problem: string;
  solution: string;
  learning: string;
  supervisor_feedback: string;
  status: ActivityStatus;
  category: string;
  continued_from_id: string | null;
  no_problem_confirmed: boolean;
}

export interface StoredFile {
  id: string;
  rel_path: string;
  original_name: string;
  size: number;
  mime: string;
  sha256: string;
  origin: 'original' | 'generated' | 'backup' | 'snapshot';
  status: string;
  created_at: string;
  archived_at: string | null;
}

export interface EvidenceItem {
  id: string;
  file_id: string;
  scope: 'task' | 'workplace' | 'certificate' | 'part_a' | 'other';
  title: string;
  caption: string;
  narration: string;
  narration_confirmed: boolean;
  captured_date: ISODate | null;
  related_date: ISODate | null;
  week_number: number | null;
  category: string;
  confidentiality: 'public' | 'internal' | 'confidential';
  people_permission: 'none_shown' | 'permission_granted' | 'not_confirmed';
  portfolio_approved: boolean;
  include_in_journal: boolean;
  figure_order: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  // joined
  rel_path?: string;
  original_name?: string;
  mime?: string;
  size?: number;
  sha256?: string;
}

export interface WorkplaceEvent {
  id: string;
  title: string;
  event_date: ISODate;
  end_date: ISODate | null;
  cadence: 'weekly' | 'monthly' | 'custom';
  category: string;
  department: string;
  context: string;
  narrative: string;
  student_role: 'participated' | 'assisted' | 'observed' | 'attended' | 'other';
  observations: string;
  outcome: string;
  people_note: string;
  related_dates: string;
  confidentiality: 'public' | 'internal' | 'confidential';
  portfolio_include: boolean;
  review_status: 'draft' | 'confirmed';
  created_at: string;
  updated_at: string;
}

export interface WorkplaceImage {
  id: string;
  event_id: string;
  evidence_id: string;
  caption: string;
  image_note: string;
  figure_order: number;
  include_in_report: boolean;
}

export interface WeeklyPeriod {
  id: string;
  week_number: number;
  start_date: ISODate;
  end_date: ISODate;
  workflow_status: string;
  student_reviewed_at: string | null;
  student_signed_at: string | null;
  submitted_at: string | null;
  supervisor_reviewed_at: string | null;
  supervisor_signed_at: string | null;
  signed_file_id: string | null;
  notes: string;
}

export interface DocumentVersion {
  id: string;
  doc_type: string;
  scope_key: string;
  version: number;
  format: string;
  file_id: string;
  template_version: string;
  source_ids: Record<string, string[]>;
  source_fingerprint: string;
  status: string;
  generated_at: string;
  rel_path?: string;
  size?: number;
  sha256?: string;
}

export type PartAStatus = 'not_uploaded' | 'uploaded' | 'submitted' | 'verified' | 'needs_revision' | 'not_applicable';

export interface PartARequirement {
  id: string;
  req_key: string;
  name: string;
  folder: string;
  sort: number;
  status: PartAStatus;
  notes: string;
  reviewer: string;
  verification_date: string | null;
  na_reason: string;
  updated_at: string;
}

export interface WritingPreferences {
  detail_level: 'concise' | 'standard' | 'detailed';
  tone: string;
  formality: string;
  point_of_view: string;
  tense: string;
}

export interface WorkspaceSettings {
  root: string;
  name: string;
  createdAt: string;
}

export interface DocumentFormatSettings {
  paper: 'A4' | 'LETTER' | 'LEGAL';
  marginInches: number;
  bodyFont: 'Times New Roman' | 'Arial' | 'Calibri' | 'Tahoma';
  headerLogoIds?: Partial<Record<'upang' | 'phinma' | 'cite', string>>;
  tahomaFontIds?: Partial<Record<'normal' | 'bold' | 'italics' | 'bolditalics', string>>;
  bodySize: number;
  lineSpacing: number; // 1, 1.15, 1.5, 2
  journalLineSpacing: number;
  firstLineIndent: boolean;
  justify: boolean;
  institutionHeader: string; // text-only header line(s); never a fabricated logo
  logoFileId: string | null; // only when the student supplies an authorized asset
  accent: string; // hex
  journalVariant: 'detailed' | 'compact';
}

export interface AISettings {
  enabled: boolean;
  provider: 'none' | 'anthropic' | 'openai_compatible' | 'hosted';
  model: string;
  baseUrl: string;
  consentAt: string | null;
  secretRef: string;
}

export interface EvidenceCadenceSettings {
  cadence: 'weekly' | 'monthly' | 'custom';
  customEveryDays: number;
  dailyEvidenceRequired: boolean;
}

export interface QuietHours {
  enabled: boolean;
  start: string;
  end: string;
}
