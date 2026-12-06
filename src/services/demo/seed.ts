/**
 * DEMO DATA fixture (Week 1 acceptance scenario, December 14–18, 2026).
 * Only ever loaded into the separate DEMO database and DEMO workspace; it is
 * never mixed with the student's real records.
 */
import type { AppServices } from '@/services/app/services';
import type { WeekdayPattern } from '@/types/domain';
import { composeDailyNarrative } from '@/services/narrative/compose';

/** Initial editable profile values supplied in the specification (stored as configuration). */
export const INITIAL_PROFILE = {
  full_name: 'Mikael Vladimir M. Neri',
  degree_program: 'Bachelor of Science in Computer Science',
  institution: 'PHINMA University of Pangasinan',
  department: '',
  year_section: '',
  student_email: '',
};

export const INITIAL_PLACEMENT = {
  company_name: 'Lean Tech Labs Software Development Services',
  company_address: '',
  assigned_department: '',
  position_title: 'OJT Trainee',
  supervisor_name: 'David Jericho Tabios Perez',
  supervisor_designation: 'Training Supervisor',
  required_hours: 500,
  start_date: '2026-12-14',
  expected_end_date: null as string | null,
};

export function weekdayPattern(timeIn = '08:00', timeOut = '17:00', breakMinutes = 60, days = [1, 2, 3, 4, 5]): WeekdayPattern {
  const p: WeekdayPattern = {};
  for (const d of days) p[String(d)] = { timeIn, timeOut, breakMinutes, breaks: [{ start: '12:00', end: '13:00' }].filter(() => breakMinutes === 60) };
  return p;
}

/** Week 1 test notes: detailed technical day, routine day, difficult day, multiple tasks, no reported challenge. */
export const DEMO_NOTES: Array<{ date: string; note: string; learning?: string; noProblem?: boolean; status?: 'ongoing' | 'completed' }> = [
  {
    date: '2026-12-14',
    note: 'Attended the onboarding orientation with the development team. Set up my development environment with Visual Studio Code, Node.js, and Git. Cloned the company website repository and read the project README.',
    learning: 'The team branching workflow in Git and how the website project is organized.',
    noProblem: true,
  },
  {
    date: '2026-12-15',
    note: "Today, I worked on the company's website. I fixed the responsive layout, updated the navigation bar, and corrected some CSS issues. I used React, Tailwind CSS, and VS Code. I encountered a problem with the mobile navigation but resolved it after reviewing the component structure.",
    learning: 'Responsive web design, component organization, and CSS debugging.',
  },
  {
    date: '2026-12-16',
    note: 'Worked on the contact form of the website using React. The form did not submit because the API endpoint returned an error. I checked the browser console and asked my supervisor, who explained that the endpoint URL had changed. I updated the URL and tested the form again. Still need to add input validation tomorrow.',
    learning: 'How to read API errors in the browser console and why I should confirm endpoint changes with the team.',
    status: 'ongoing',
  },
  {
    date: '2026-12-17',
    note: '- Added input validation to the contact form using React.\n- Reviewed pull requests with the team in GitHub.\n- Updated the project documentation for the form component.',
    learning: 'Form validation patterns and how code review comments are written in GitHub.',
    noProblem: true,
  },
  {
    date: '2026-12-18',
    note: 'Prepared a short demo of the contact form for my supervisor. Fixed two spacing issues he pointed out in the form layout using Tailwind CSS. Wrote the weekly notes for the team.',
    learning: 'Presenting my work clearly and applying feedback quickly.',
    noProblem: true,
  },
];

export async function seedDemo(s: AppServices, opts: { notesOnly?: boolean } = {}): Promise<void> {
  const { repo, daily } = s;
  if (!opts.notesOnly) {
    repo.saveProfile(INITIAL_PROFILE);
    repo.savePlacement(INITIAL_PLACEMENT);
    repo.addScheduleVersion({ effective_from: '2026-12-14', timezone: 'Asia/Manila', week_starts_on: 1, allow_overnight: false, pattern: weekdayPattern(), note: 'DEMO DATA schedule' });
    repo.insertException({
      exception_type: 'public_holiday', title: 'Christmas Day', start_date: '2026-12-25', end_date: '2026-12-25', reason: 'Regular holiday',
      approval_status: 'confirmed', source_type: 'student', recurrence: 'none', linked_file_id: null, affects_expected_workday: true,
    });
    repo.insertException({
      exception_type: 'company_closure', title: 'Year-end company closure', start_date: '2026-12-31', end_date: '2027-01-01', reason: 'Company announcement',
      approval_status: 'confirmed', source_type: 'company', recurrence: 'none', linked_file_id: null, affects_expected_workday: true,
    });
    repo.setSetting('clock_override', '2026-12-18T10:30:00.000Z'); // 18:30 Asia/Manila on Friday of Week 1
  }
  for (const d of DEMO_NOTES) {
    const att = daily.saveAttendance(d.date, { ...daily.defaultAttendance(d.date) });
    if (!att.ok) throw new Error(`Demo attendance failed for ${d.date}`);
    daily.autosaveNote(d.date, d.note);
    const r = await daily.process(d.date, { useAI: false });
    const acts = r.activities.map((a, i) => ({
      ...a,
      learning: i === 0 && d.learning ? d.learning : a.learning,
      no_problem_confirmed: !!d.noProblem && !a.problem,
      status: d.status && i === r.activities.length - 1 ? d.status : a.status,
    }));
    daily.saveActivities(d.date, acts);
    // the reflection only restates the learning the student supplied
    const log = repo.dailyLog(d.date)!;
    const c = composeDailyNarrative({ note: d.note, facts: acts, detail: 'standard' });
    daily.editNarrative(d.date, log.narrative_draft, c.reflection);
    const res = await daily.confirm(d.date);
    if (!res.ok) throw new Error(`Demo confirm failed for ${d.date}: ${res.issues.map((i) => i.message).join(', ')}`);
  }
}
