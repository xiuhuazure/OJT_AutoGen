/**
 * Weekly document builders. Field names, headings and order follow the V4
 * specification exactly (Weekly Training Journal, One-Page Digest, Weekly DTR,
 * Weekly Accomplishment Report). Signature lines are always blank.
 */
import { formatLong, formatRange, formatShort, WEEKDAY_NAMES, weekday, type ISODate } from '@/services/time/dates';
import { formatHours, formatTime12 } from '@/services/time/hours';
import type { AccomplishmentContent, DigestContent, JournalReflection, WeekData, WeekDay } from '@/services/narrative/weekly';
import { splitParagraphs } from '@/services/narrative/text';
import { infoTable, type AcademicDocument, type Block } from '../model';
import type { DocumentFormatSettings, Placement, Schedule, StudentProfile } from '@/types/domain';

export const DTR_CERTIFICATION = 'I hereby certify that the above entries are true and correct records of the hours rendered during the period stated above.';
export const TEMPLATE_VERSION = 'phinma-academic-v1';

export interface DocContext {
  profile: StudentProfile;
  placement: Placement;
  schedule: Schedule | null;
  format: DocumentFormatSettings;
  logo?: { bytes: Uint8Array; mime: string } | null;
}

export interface JournalFigure {
  date: ISODate;
  bytes: Uint8Array;
  mime: string;
  caption: string;
  narration: string;
  evidenceId: string;
}

export function headerLines(c: DocContext): string[] {
  const lines = c.format.institutionHeader.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.length ? lines : [c.profile.institution];
}

function scheduleText(s: Schedule | null): string {
  if (!s) return '—';
  const entries = Object.entries(s.pattern).filter(([, v]) => v);
  if (!entries.length) return '—';
  const first = entries[0][1]!;
  const same = entries.every(([, v]) => v!.timeIn === first.timeIn && v!.timeOut === first.timeOut && v!.breakMinutes === first.breakMinutes);
  const days = entries.map(([k]) => WEEKDAY_NAMES[+k].slice(0, 3));
  const dayText = days.length === 5 && days.join() === 'Mon,Tue,Wed,Thu,Fri' ? 'Monday to Friday' : days.join(', ');
  if (!same) return `${dayText} (varies by day)`;
  return `${dayText}, ${formatTime12(first.timeIn)} – ${formatTime12(first.timeOut)} (${first.breakMinutes / 60 === 1 ? '1-hour' : `${first.breakMinutes}-minute`} break)`;
}

function dayHeading(d: WeekDay): string {
  const label = d.dayNumber ? `DAY ${d.dayNumber}` : WEEKDAY_NAMES[weekday(d.date)].toUpperCase();
  return `${label} – ${formatLong(d.date)}`;
}

export function supervisorRole(p: Placement): string {
  return p.supervisor_designation || 'Training Supervisor';
}

function sign(c: DocContext): Block {
  return {
    t: 'signatures',
    blocks: [
      { heading: 'Prepared by:', name: c.profile.full_name, role: 'Student Trainee' },
      { heading: 'Reviewed by:', name: c.placement.supervisor_name || '______________________', role: supervisorRole(c.placement), extra: [c.placement.company_name] },
    ],
  };
}

const joinNonEmpty = (xs: string[], sep = '; ') => xs.map((x) => x.trim()).filter(Boolean).join(sep);

/** Six-field daily section for a working day. */
function dailyFields(d: WeekDay): Block[] {
  const acts = d.activities;
  const problems = acts
    .filter((a) => a.problem)
    .map((a) => `${a.problem.trim().replace(/\.?$/, '.')}${a.solution ? ` ${a.solution.trim().replace(/\.?$/, '.')}` : ''}`);
  const noProblem = acts.length > 0 && acts.every((a) => !a.problem && a.no_problem_confirmed);
  return [
    { t: 'field', label: '1. Assigned Task / Activity', paragraphs: [joinNonEmpty(acts.map((a) => a.title))], emptyText: '—' },
    { t: 'field', label: '2. Description of Activities Performed', paragraphs: splitParagraphs(d.narrative), emptyText: '—' },
    { t: 'field', label: '3. Tools, Technologies, and Resources Used', paragraphs: [joinNonEmpty([...new Set(acts.flatMap((a) => a.tools.split(',').map((t) => t.trim())))], ', ')], emptyText: '—' },
    { t: 'field', label: '4. Output / Accomplishment', paragraphs: [joinNonEmpty(acts.map((a) => a.output).filter(Boolean), ' ')], emptyText: '—' },
    { t: 'field', label: '5. Problems Encountered and Actions Taken', paragraphs: problems.length ? problems : [], emptyText: noProblem ? 'N/A' : '—' },
    { t: 'field', label: '6. Knowledge and Skills Acquired', paragraphs: d.reflection ? splitParagraphs(d.reflection) : [joinNonEmpty(acts.map((a) => a.learning), ' ')], emptyText: '—' },
  ];
}

export function buildWeeklyJournal(c: DocContext, data: WeekData, reflection: JournalReflection, figures: JournalFigure[] = []): AcademicDocument {
  const blocks: Block[] = [
    { t: 'title', text: 'WEEKLY TRAINING JOURNAL', subtitle: 'ON-THE-JOB TRAINING/PRACTICUM' },
    { t: 'heading', level: 2, text: 'Student Information' },
    infoTable([
      ['Name of Student', c.profile.full_name],
      ['Degree Program', c.profile.degree_program],
      ['Educational Institution', c.profile.institution],
      ...(c.profile.department ? [['Department', c.profile.department] as [string, string]] : []),
      ...(c.profile.year_section ? [['Year / Section', c.profile.year_section] as [string, string]] : []),
      ['Host Training Establishment', c.placement.company_name],
      ['Training Supervisor', c.placement.supervisor_name],
      ['Training Week', `Week ${data.week}`],
      ['Inclusive Dates', formatRange(data.start, data.end)],
      ['Schedule', scheduleText(c.schedule)],
      ['Total Working Hours', `${formatHours(data.totalHours)} hours`],
    ]),
  ];

  if (c.format.journalVariant === 'compact') {
    blocks.push({ t: 'heading', level: 1, text: 'WEEKLY ACCOMPLISHMENTS' });
    blocks.push({ t: 'heading', level: 2, text: formatRange(data.start, data.end) });
    for (const d of data.days) {
      if (d.isWork && d.confirmed) splitParagraphs(d.narrative).forEach((p) => blocks.push({ t: 'para', content: p, indent: true }));
      else if (d.statusLabel) blocks.push({ t: 'para', content: `${formatLong(d.date)}: ${d.statusLabel}${d.nonWorkingReason ? ` (${d.nonWorkingReason})` : ''}.`, italic: true });
    }
    let fig = 0;
    for (const f of figures) blocks.push({ t: 'figure', number: ++fig, bytes: f.bytes, mime: f.mime, widthIn: 4.5, caption: f.caption, narration: f.narration });
  } else {
    blocks.push({ t: 'heading', level: 1, text: 'I. DAILY TRAINING RECORD' });
    let fig = 0;
    for (const d of data.days) {
      blocks.push({ t: 'heading', level: 2, text: dayHeading(d) });
      if (d.isWork && d.confirmed) {
        blocks.push(...dailyFields(d));
        for (const f of figures.filter((x) => x.date === d.date)) {
          fig++;
          blocks.push({ t: 'figure', number: fig, bytes: f.bytes, mime: f.mime, widthIn: 4.5, caption: f.caption, narration: f.narration });
        }
      } else if (d.isWork) {
        blocks.push({ t: 'para', content: 'This training day has not been confirmed yet. Confirm the daily record before exporting the final journal.', italic: true });
      } else {
        blocks.push({ t: 'para', content: `${d.statusLabel || 'No training'}${d.nonWorkingReason ? ` — ${d.nonWorkingReason}` : ''}. No training activities were performed on this date.`, italic: true });
      }
    }
  }

  blocks.push({ t: 'heading', level: 1, text: 'II. WEEKLY SUMMARY AND REFLECTION' });
  const sec = (label: string, text: string) => blocks.push({ t: 'field', label, paragraphs: splitParagraphs(text), emptyText: '—' });
  sec('Summary of Activities', reflection.summaryOfActivities);
  sec('Technical Competencies Developed', reflection.technicalCompetencies);
  sec('Professional Development', reflection.professionalDevelopment);
  sec('Challenges and Areas for Improvement', reflection.challenges);
  blocks.push({ t: 'para', content: [{ text: 'Plans and Objectives for the Following Week', bold: true }], spaceAfter: 2, align: 'left' });
  if (reflection.plans.length) blocks.push({ t: 'list', ordered: true, items: reflection.plans });
  else blocks.push({ t: 'para', content: '—' });
  blocks.push({ t: 'field', label: 'SUMMARY', paragraphs: splitParagraphs(reflection.summary), emptyText: '—' });
  blocks.push(sign(c));

  return {
    footerTitle: `Weekly Training Journal – Week ${data.week}`,
    headerLines: headerLines(c),
    logo: c.logo,
    format: c.format,
    blocks,
    meta: { title: `Weekly Training Journal – Week ${data.week}`, author: c.profile.full_name, subject: formatRange(data.start, data.end) },
  };
}

export function buildDigest(c: DocContext, data: WeekData, digest: DigestContent, figure?: JournalFigure | null): AcademicDocument {
  const blocks: Block[] = [
    { t: 'title', text: 'ONE-PAGE WEEKLY JOURNAL SUMMARY', subtitle: `Week ${data.week} · ${formatRange(data.start, data.end)}` },
    {
      t: 'table',
      header: false,
      size: Math.max(9, c.format.bodySize - 2),
      columns: [
        { header: '', width: 20 },
        { header: '', width: 30 },
        { header: '', width: 20 },
        { header: '', width: 30 },
      ],
      rows: [
        [{ content: 'Student', bold: true }, c.profile.full_name, { content: 'Company', bold: true }, c.placement.company_name],
        [{ content: 'Week', bold: true }, `Week ${data.week}`, { content: 'Total Hours', bold: true }, `${formatHours(data.totalHours)} hours`],
      ],
    },
    { t: 'heading', level: 2, text: 'Week in Review' },
    { t: 'para', content: digest.narrative },
    { t: 'heading', level: 3, text: 'Key Accomplishments' },
    digest.accomplishments.length ? { t: 'list', ordered: false, items: digest.accomplishments } : { t: 'para', content: '—' },
    { t: 'heading', level: 3, text: 'Tools, Technologies, and Competencies' },
    { t: 'para', content: [digest.tools.join(', '), digest.competencies.join('; ')].filter(Boolean).join('. ') || '—' },
    { t: 'heading', level: 3, text: 'Significant Challenge and Response' },
    { t: 'para', content: digest.challenge },
    ...(digest.learning ? [{ t: 'heading', level: 3, text: 'Key Learning' } as Block, { t: 'para', content: digest.learning } as Block] : []),
    { t: 'heading', level: 3, text: 'Next-Week Focus' },
    digest.nextFocus.length ? { t: 'list', ordered: true, items: digest.nextFocus } : { t: 'para', content: 'To be confirmed with the training supervisor.' },
  ];
  if (figure) blocks.push({ t: 'figure', number: 1, bytes: figure.bytes, mime: figure.mime, widthIn: 3, caption: figure.caption });
  return {
    footerTitle: `Weekly Summary – Week ${data.week}`,
    headerLines: headerLines(c),
    logo: c.logo,
    format: { ...c.format, lineSpacing: 1.15 },
    blocks,
    meta: { title: `One-Page Weekly Summary – Week ${data.week}`, author: c.profile.full_name },
  };
}

export interface DtrRow {
  date: ISODate;
  day: string;
  timeIn: string;
  timeOut: string;
  breakText: string;
  hours: number;
  tasks: string;
  initials: string;
  provisional: boolean;
}

export function dtrRows(data: WeekData): DtrRow[] {
  return data.days.map((d) => ({
    date: d.date,
    day: WEEKDAY_NAMES[weekday(d.date)],
    timeIn: d.isWork && d.sessions?.length ? d.sessions.map((s) => formatTime12(s.time_in)).join('\n') : d.isWork && d.timeIn ? formatTime12(d.timeIn) : '—',
    timeOut: d.isWork && d.sessions?.length ? d.sessions.map((s) => formatTime12(s.time_out)).join('\n') : d.isWork && d.timeOut ? formatTime12(d.timeOut) : '—',
    breakText: d.isWork ? (d.breakMinutes ? (d.breakMinutes % 60 === 0 ? `${d.breakMinutes / 60} hr` : `${d.breakMinutes} min`) : 'None') : '—',
    hours: d.hours,
    tasks: d.isWork ? d.activities.map((a) => a.title).filter(Boolean).join('; ') || '—' : `${d.statusLabel || 'No record'}${d.nonWorkingReason ? ` – ${d.nonWorkingReason}` : ''}`,
    initials: '',
    provisional: d.isWork && !d.confirmed,
  }));
}

export interface DtrPeriod {
  label: string;
  /** e.g. "Week 1" or "December 2026" */
  periodTitle: string;
  start: ISODate;
  end: ISODate;
  rows: DtrRow[];
  totalHours: number;
  cumulativeHours: number;
  requiredHours: number;
}

export function buildDtr(c: DocContext, p: DtrPeriod): AcademicDocument {
  const provisional = p.rows.some((r) => r.provisional);
  const blocks: Block[] = [
    { t: 'title', text: 'DAILY TIME RECORD', subtitle: `ON-THE-JOB TRAINING/PRACTICUM · ${p.periodTitle.toUpperCase()}` },
    {
      t: 'table',
      header: false,
      size: Math.max(9, c.format.bodySize - 2),
      columns: [
        { header: '', width: 22 },
        { header: '', width: 30 },
        { header: '', width: 20 },
        { header: '', width: 28 },
      ],
      rows: [
        [{ content: 'Student Name', bold: true }, c.profile.full_name, { content: 'Week / Period', bold: true }, p.label],
        [{ content: 'Course and School', bold: true }, `${c.profile.degree_program}, ${c.profile.institution}`, { content: 'Inclusive Dates', bold: true }, formatRange(p.start, p.end)],
        [{ content: 'Host Training Establishment', bold: true }, c.placement.company_name, { content: 'Required Total Hours', bold: true }, `${formatHours(p.requiredHours)} hours`],
      ],
    },
    {
      t: 'table',
      header: true,
      size: Math.max(8, c.format.bodySize - 3),
      columns: [
        { header: 'Date', width: 12 },
        { header: 'Day', width: 10 },
        { header: 'Time In', width: 9, align: 'center' },
        { header: 'Time Out', width: 9, align: 'center' },
        { header: 'Break', width: 7, align: 'center' },
        { header: 'Hours Rendered', width: 9, align: 'right' },
        { header: 'Tasks / Key Activities', width: 32 },
        { header: 'Supervisor Initials', width: 12, align: 'center' },
      ],
      rows: [
        ...p.rows.map((r) => [formatShort(r.date), r.day, r.timeIn, r.timeOut, r.breakText, `${formatHours(r.hours)}${r.provisional ? '*' : ''}`, r.tasks, r.initials]),
        [{ content: 'Weekly Total Hours', bold: true, colSpan: 5, align: 'right' as const, shade: true }, { content: formatHours(p.totalHours), bold: true, align: 'right' as const, shade: true }, { content: '', colSpan: 2, shade: true }],
        [{ content: 'Cumulative Hours', bold: true, colSpan: 5, align: 'right' as const, shade: true }, { content: `${formatHours(p.cumulativeHours)} / ${formatHours(p.requiredHours)}`, bold: true, align: 'right' as const, shade: true }, { content: '', colSpan: 2, shade: true }],
      ],
    },
  ];
  if (provisional) blocks.push({ t: 'para', content: '* Provisional: not yet confirmed. Provisional hours are excluded from the totals.', size: 9, italic: true });
  blocks.push({ t: 'para', content: DTR_CERTIFICATION, italic: false, spaceAfter: 4 });
  blocks.push({
    t: 'signatures',
    blocks: [
      { heading: 'Student:', name: c.profile.full_name, role: 'Student Trainee' },
      { heading: 'Supervisor:', name: c.placement.supervisor_name || '______________________', role: supervisorRole(c.placement), extra: [c.placement.company_name] },
    ],
  });
  return {
    footerTitle: `Daily Time Record – ${p.label}`,
    headerLines: headerLines(c),
    logo: c.logo,
    format: { ...c.format, lineSpacing: 1.15, journalLineSpacing: 1.15 },
    landscape: true,
    blocks,
    meta: { title: `Daily Time Record – ${p.label}`, author: c.profile.full_name },
  };
}

export function buildAccomplishmentReport(c: DocContext, data: WeekData, a: AccomplishmentContent): AcademicDocument {
  const blocks: Block[] = [
    { t: 'title', text: 'WEEKLY ACCOMPLISHMENT REPORT', subtitle: 'OJT / PRACTICUM' },
    { t: 'heading', level: 2, text: 'Student and Training Information' },
    infoTable(
      [
        ['Student Name', c.profile.full_name],
        ['Course', c.profile.degree_program],
        ['School', c.profile.institution],
        ['Host Training Establishment', c.placement.company_name],
        ['OJT Supervisor', c.placement.supervisor_name],
        ['Week No.', String(data.week)],
        ['Inclusive Dates', formatRange(data.start, data.end)],
        ['Total Hours Rendered', `${formatHours(data.totalHours)} hours`],
      ],
      ['Particular', 'Details'],
    ),
    { t: 'heading', level: 1, text: 'OBJECTIVES FOR THE WEEK' },
    a.objectives.length ? { t: 'list', ordered: true, items: a.objectives } : { t: 'para', content: 'No objectives were entered for this week.', italic: true },
    { t: 'heading', level: 1, text: 'ACCOMPLISHMENTS' },
    {
      t: 'table',
      header: true,
      columns: [
        { header: 'Date', width: 13 },
        { header: 'Task / Activity', width: 22 },
        { header: 'Description of Work', width: 35 },
        { header: 'Output / Result', width: 22 },
        { header: 'Hours', width: 8, align: 'right' },
      ],
      rows: a.rows.length
        ? a.rows.map((r) => [formatShort(r.date), r.task, r.description, r.output, r.hours == null ? '' : formatHours(r.hours)])
        : [[{ content: 'No confirmed activities for this week.', colSpan: 5 }]],
    },
    { t: 'heading', level: 1, text: 'MAJOR ACCOMPLISHMENTS' },
    a.major.length ? { t: 'list', ordered: false, items: a.major } : { t: 'para', content: '—' },
    { t: 'heading', level: 1, text: 'TECHNICAL SKILLS / KNOWLEDGE APPLIED' },
    a.skills.length ? { t: 'list', ordered: false, items: a.skills } : { t: 'para', content: '—' },
    { t: 'heading', level: 1, text: 'PROBLEMS ENCOUNTERED AND SOLUTIONS' },
    a.problems.length
      ? {
          t: 'table',
          header: true,
          columns: [
            { header: 'Problem', width: 50 },
            { header: 'Solution', width: 50 },
          ],
          rows: a.problems.map((p) => [p.problem, p.solution]),
        }
      : { t: 'para', content: 'No problems were recorded this week.' },
    { t: 'heading', level: 1, text: 'WEEKLY OUTPUT / DELIVERABLES' },
    a.deliverables.length ? { t: 'list', ordered: false, items: a.deliverables } : { t: 'para', content: '—' },
    { t: 'heading', level: 1, text: 'REMARKS' },
    { t: 'para', content: [{ text: 'Overall status: ', bold: true }, { text: a.remarks }] },
    ...(a.remarksNote ? [{ t: 'para', content: a.remarksNote } as Block] : []),
    {
      t: 'signatures',
      blocks: [
        { heading: 'Submitted by:', name: c.profile.full_name, role: 'Student Trainee' },
        { heading: 'Verified by:', name: c.placement.supervisor_name || '______________________', role: `${supervisorRole(c.placement)} (Supervisor Signature)`, extra: [c.placement.company_name] },
      ],
    },
  ];
  return {
    footerTitle: `Weekly Accomplishment Report – Week ${data.week}`,
    headerLines: headerLines(c),
    logo: c.logo,
    format: { ...c.format, lineSpacing: Math.min(c.format.lineSpacing, 1.15) },
    blocks,
    meta: { title: `Weekly Accomplishment Report – Week ${data.week}`, author: c.profile.full_name },
  };
}
