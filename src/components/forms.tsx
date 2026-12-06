import { useState } from 'react';
import type { Repo } from '@/services/db/repo';
import type { Placement, StudentProfile, WeekdayPattern } from '@/types/domain';
import { INITIAL_PLACEMENT, INITIAL_PROFILE, weekdayPattern } from '@/services/demo/seed';
import { isValidTimezone } from '@/services/time/dates';
import { Field } from './ui';

export type ProfileDraft = Omit<StudentProfile, 'id' | 'created_at' | 'updated_at'>;
export type PlacementDraft = Omit<Placement, 'id' | 'created_at' | 'updated_at'>;

export interface ScheduleDraft {
  effective_from: string;
  timezone: string;
  timeIn: string;
  timeOut: string;
  breakMinutes: number;
  days: number[];
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function profileDraft(repo: Repo): ProfileDraft {
  const p = repo.profile();
  return p ? { full_name: p.full_name, degree_program: p.degree_program, institution: p.institution, department: p.department, year_section: p.year_section, student_email: p.student_email } : { ...INITIAL_PROFILE };
}

export function placementDraft(repo: Repo): PlacementDraft {
  const p = repo.placement();
  return p
    ? { company_name: p.company_name, company_address: p.company_address, assigned_department: p.assigned_department, position_title: p.position_title, supervisor_name: p.supervisor_name, supervisor_designation: p.supervisor_designation, required_hours: p.required_hours, start_date: p.start_date, expected_end_date: p.expected_end_date }
    : { ...INITIAL_PLACEMENT };
}

export function scheduleDraft(repo: Repo): ScheduleDraft {
  const sched = repo.schedules();
  const cur = sched[sched.length - 1];
  const entries = cur ? Object.entries(cur.pattern).filter(([, v]) => v) : [];
  const first = entries[0]?.[1];
  return {
    effective_from: cur?.effective_from ?? repo.placement()?.start_date ?? INITIAL_PLACEMENT.start_date,
    timezone: cur?.timezone ?? 'Asia/Manila',
    timeIn: first?.timeIn ?? '08:00',
    timeOut: first?.timeOut ?? '17:00',
    breakMinutes: first?.breakMinutes ?? 60,
    days: entries.length ? entries.map(([k]) => +k) : [1, 2, 3, 4, 5],
  };
}

export function patternFrom(d: ScheduleDraft): WeekdayPattern {
  return weekdayPattern(d.timeIn, d.timeOut, d.breakMinutes, d.days);
}

/** Saves a new schedule version only when it actually changed (history is never rewritten). */
export function saveSchedule(repo: Repo, d: ScheduleDraft): boolean {
  if (!isValidTimezone(d.timezone)) throw new Error('Enter a valid IANA timezone, e.g. Asia/Manila.');
  if (!d.days.length) throw new Error('Select at least one workday.');
  if (d.timeOut <= d.timeIn) throw new Error('Time out must be after time in.');
  const cur = scheduleDraft(repo);
  const same = repo.schedules().length > 0 && JSON.stringify({ ...cur }) === JSON.stringify({ ...d, days: [...d.days].sort() });
  if (same) return false;
  repo.addScheduleVersion({ effective_from: d.effective_from, timezone: d.timezone, week_starts_on: 1, allow_overnight: false, pattern: patternFrom(d), note: 'Saved from settings' });
  return true;
}

export function ProfileFields({ value, onChange }: { value: ProfileDraft; onChange: (v: ProfileDraft) => void }) {
  const f = (k: keyof ProfileDraft) => ({ value: value[k] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: e.target.value }) });
  return (
    <div className="formgrid">
      <Field label="Full name (as it appears on school records)"><input {...f('full_name')} /></Field>
      <Field label="Degree program"><input {...f('degree_program')} /></Field>
      <Field label="Institution"><input {...f('institution')} /></Field>
      <Field label="College / department"><input {...f('department')} /></Field>
      <Field label="Year and section"><input {...f('year_section')} /></Field>
      <Field label="Student email (optional)"><input type="email" {...f('student_email')} /></Field>
    </div>
  );
}

export function PlacementFields({ value, onChange }: { value: PlacementDraft; onChange: (v: PlacementDraft) => void }) {
  const f = (k: keyof PlacementDraft) => ({ value: (value[k] ?? '') as string, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: e.target.value || (k === 'expected_end_date' ? null : '') }) });
  return (
    <div className="formgrid">
      <Field label="Host company" className="full"><input {...f('company_name')} /></Field>
      <Field label="Company address" className="full"><input {...f('company_address')} /></Field>
      <Field label="Assigned department"><input {...f('assigned_department')} /></Field>
      <Field label="Position / designation"><input {...f('position_title')} /></Field>
      <Field label="Training supervisor"><input {...f('supervisor_name')} /></Field>
      <Field label="Supervisor designation"><input {...f('supervisor_designation')} /></Field>
      <Field label="Required OJT hours"><input type="number" min={1} value={value.required_hours} onChange={(e) => onChange({ ...value, required_hours: +e.target.value })} /></Field>
      <Field label="OJT start date"><input type="date" {...f('start_date')} /></Field>
      <Field label="Expected end date (optional)" hint="Leave empty to project it from your schedule and remaining hours."><input type="date" {...f('expected_end_date')} /></Field>
    </div>
  );
}

export function ScheduleFields({ value, onChange }: { value: ScheduleDraft; onChange: (v: ScheduleDraft) => void }) {
  const [tz, setTz] = useState(value.timezone);
  return (
    <div>
      <div className="formgrid3">
        <Field label="Default time in"><input type="time" value={value.timeIn} onChange={(e) => onChange({ ...value, timeIn: e.target.value })} /></Field>
        <Field label="Default time out"><input type="time" value={value.timeOut} onChange={(e) => onChange({ ...value, timeOut: e.target.value })} /></Field>
        <Field label="Unpaid break (minutes)"><input type="number" min={0} max={240} value={value.breakMinutes} onChange={(e) => onChange({ ...value, breakMinutes: +e.target.value })} /></Field>
      </div>
      <Field label="Workdays">
        <div className="row">
          {DAY_NAMES.map((n, i) => (
            <label key={n} className={`btn small ${value.days.includes(i) ? 'soft' : ''}`} style={{ cursor: 'pointer' }}>
              <input type="checkbox" hidden checked={value.days.includes(i)} onChange={(e) => onChange({ ...value, days: e.target.checked ? [...value.days, i].sort() : value.days.filter((d) => d !== i) })} />
              {n}
            </label>
          ))}
        </div>
      </Field>
      <div className="formgrid">
        <Field label="Schedule takes effect on" hint="A changed schedule applies from this date; earlier confirmed days keep their schedule."><input type="date" value={value.effective_from} onChange={(e) => onChange({ ...value, effective_from: e.target.value })} /></Field>
        <Field label="Timezone" hint={isValidTimezone(tz) ? 'Reminders and “today” follow this timezone.' : 'Not a valid timezone.'}>
          <input value={tz} onChange={(e) => { setTz(e.target.value); onChange({ ...value, timezone: e.target.value }); }} />
        </Field>
      </div>
    </div>
  );
}
