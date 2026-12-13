/**
 * Weekly story synthesis (OFFLINE deterministic version).
 * Builds the II. WEEKLY SUMMARY AND REFLECTION fields, the one-page digest,
 * and the Accomplishment Report draft from APPROVED daily records only.
 * It synthesizes (beginning → development → challenge → learning → next) and
 * never concatenates daily paragraphs verbatim.
 */
import { formatLong, formatRange, weekdayName, type ISODate } from '@/services/time/dates';
import { formatHours } from '@/services/time/hours';
import { SOFT_SKILL_RE, properNounSet, toolCategory } from './lexicon';
import { capitalize, decapitalize, ensurePeriod, joinList, stripTrailingPeriod, toFirstPersonClause, uniqueCaseInsensitive, wordCount } from './text';

export interface WeekActivity {
  id: string;
  title: string;
  description: string;
  tools: string;
  output: string;
  problem: string;
  solution: string;
  learning: string;
  supervisor_feedback: string;
  status: string;
  no_problem_confirmed: boolean;
}

export interface WeekDay {
  sessions?: import('@/services/time/hours').WorkSession[];
  date: ISODate;
  dayNumber: number | null;
  statusKey: string;
  statusLabel: string;
  isWork: boolean;
  hours: number;
  timeIn: string | null;
  timeOut: string | null;
  breakMinutes: number;
  confirmed: boolean;
  logId: string | null;
  attendanceId: string | null;
  narrative: string;
  reflection: string;
  activities: WeekActivity[];
  nonWorkingReason: string;
}

export interface WeekData {
  week: number;
  start: ISODate;
  end: ISODate;
  days: WeekDay[];
  totalHours: number;
  cumulativeHours: number;
  requiredHours: number;
}

export interface JournalReflection {
  summaryOfActivities: string;
  technicalCompetencies: string;
  professionalDevelopment: string;
  challenges: string;
  plans: string[];
  summary: string;
}

export interface SynthesisResult {
  reflection: JournalReflection;
  flags: string[];
  wordCount: number;
}

const pn = () => properNounSet();
const clause = (s: string) => decapitalize(stripTrailingPeriod(s.trim()), pn());

function titleClause(t: string): string {
  return clause(t.replace(/^(work on|working on)\s+/i, ''));
}

export function weekTools(data: WeekData): string[] {
  return uniqueCaseInsensitive(data.days.flatMap((d) => d.activities.flatMap((a) => a.tools.split(/,|;/))));
}

export function weekLearnings(data: WeekData): string[] {
  return uniqueCaseInsensitive(data.days.flatMap((d) => d.activities.map((a) => a.learning)).filter(Boolean));
}

function workDays(data: WeekData): WeekDay[] {
  return data.days.filter((d) => d.isWork && d.confirmed);
}

export function synthesizeWeek(data: WeekData): SynthesisResult {
  const flags: string[] = [];
  const wd = workDays(data);
  const nonWork = data.days.filter((d) => !d.isWork && d.statusLabel);
  const range = formatRange(data.start, data.end);

  // --- Summary of Activities: how the week began, developed, and ended.
  const sents: string[] = [];
  if (wd.length === 0) {
    sents.push(`No confirmed training days were recorded for Week ${data.week} (${range}).`);
  } else {
    const firstTitles = wd[0].activities.map((a) => titleClause(a.title)).filter(Boolean);
    sents.push(`Week ${data.week} of my training covered ${range}, with ${wd.length} confirmed training day${wd.length > 1 ? 's' : ''} and ${formatHours(data.totalHours)} hours rendered.`);
    if (firstTitles.length) sents.push(`The week began on ${weekdayName(wd[0].date)} with work on ${joinList(firstTitles)}.`);
    const middle = wd.slice(1, -1);
    const prevTitles = new Set(firstTitles.map((t) => t.toLowerCase()));
    for (const d of middle) {
      const ts = d.activities.map((a) => titleClause(a.title)).filter(Boolean);
      if (!ts.length) continue;
      const continued = ts.every((t) => prevTitles.has(t.toLowerCase()));
      sents.push(continued ? `On ${weekdayName(d.date)}, I continued with ${joinList(ts)}.` : `On ${weekdayName(d.date)}, my work moved to ${joinList(ts)}.`);
      ts.forEach((t) => prevTitles.add(t.toLowerCase()));
    }
    if (wd.length > 1) {
      const last = wd[wd.length - 1];
      const ts = last.activities.map((a) => titleClause(a.title)).filter(Boolean);
      if (ts.length) sents.push(`By ${weekdayName(last.date)}, the focus was on ${joinList(ts)}.`);
    }
    for (const d of nonWork) sents.push(`${weekdayName(d.date)}, ${formatLong(d.date)}, was recorded as ${d.statusLabel.toLowerCase()}${d.nonWorkingReason ? ` (${d.nonWorkingReason})` : ''}, so no training activities were logged for that date.`);
  }
  const summaryOfActivities = sents.join(' ');

  // --- Technical competencies: tools + learnings actually recorded.
  const tools = weekTools(data);
  const learnings = weekLearnings(data);
  const techParts: string[] = [];
  if (tools.length) techParts.push(`During the week, I worked with ${joinList(tools)}.`);
  const techLearn = learnings.filter((l) => !SOFT_SKILL_RE.test(l));
  if (techLearn.length) {
    techParts.push(`My confirmed entries record practice in ${joinList(techLearn.map(clause))}.`);
  }
  if (!techParts.length) flags.push('Technical Competencies Developed: no tools or learnings were recorded this week. Add them if applicable.');
  const technicalCompetencies = techParts.join(' ');

  // --- Professional development: only soft-skill learnings or recorded supervisor feedback.
  const soft = learnings.filter((l) => SOFT_SKILL_RE.test(l));
  const feedback = uniqueCaseInsensitive(wd.flatMap((d) => d.activities.map((a) => a.supervisor_feedback)).filter(Boolean));
  const profParts: string[] = [];
  if (soft.length) profParts.push(soft.map((s) => ensurePeriod(capitalize(toFirstPersonClause(s, pn())))).join(' '));
  if (feedback.length) profParts.push(`Feedback recorded during the week included the following: ${feedback.map(clause).join('; ')}.`);
  if (!profParts.length) flags.push('Professional Development: nothing was recorded about communication, work habits, or teamwork. Write this in your own words; it will not be invented.');
  const professionalDevelopment = profParts.join(' ');

  // --- Challenges and areas for improvement
  const challengeParts: string[] = [];
  for (const d of wd) {
    for (const a of d.activities) {
      if (!a.problem) continue;
      const sol = a.solution ? toFirstPersonClause(stripTrailingPeriod(a.solution), pn()) : '';
      challengeParts.push(
        `On ${weekdayName(d.date)}, ${clause(a.problem)}.${sol ? ` ${/^I\b/.test(sol) ? `To address this, ${sol}` : `This was addressed as follows: ${clause(sol)}`}.` : ' This issue remained open at the end of the day.'}`,
      );
    }
  }
  if (!challengeParts.length) challengeParts.push('No significant problems were recorded for this week.');
  flags.push('Areas for Improvement: add any personal areas for improvement in your own words if your school requires them.');
  const challenges = challengeParts.join(' ');

  // --- Plans: suggestions from ongoing/pending work (student must approve)
  const plans = uniqueCaseInsensitive(
    wd.flatMap((d) => d.activities.filter((a) => ['ongoing', 'pending', 'for_revision', 'planned'].includes(a.status)).map((a) => {
      const verb = a.status === 'for_revision' ? 'Revise' : a.status === 'planned' ? 'Begin' : 'Continue';
      return `${verb} ${titleClause(a.title)}.`;
    })),
  );
  if (!plans.length) flags.push('Plans and Objectives: no ongoing tasks were found. Enter next week\'s objectives yourself (they are commitments only you can make).');

  // --- SUMMARY (closing paragraph)
  const sum: string[] = [];
  if (wd.length) {
    const allTitles = uniqueCaseInsensitive(wd.flatMap((d) => d.activities.map((a) => titleClause(a.title))));
    sum.push(`Overall, Week ${data.week} consisted of ${wd.length} training day${wd.length > 1 ? 's' : ''} totaling ${formatHours(data.totalHours)} hours, bringing my cumulative total to ${formatHours(data.cumulativeHours)} of ${formatHours(data.requiredHours)} required hours.`);
    if (allTitles.length) sum.push(`The main work of the week centered on ${joinList(allTitles.slice(0, 4))}.`);
    const reflections = wd.map((d) => d.reflection).filter((r) => r && wordCount(r) > 3);
    if (reflections.length) sum.push(ensurePeriod(reflections[reflections.length - 1].split(/(?<=[.!?])\s/)[0]));
  }
  const summary = sum.join(' ');

  const reflection: JournalReflection = { summaryOfActivities, technicalCompetencies, professionalDevelopment, challenges, plans, summary };
  const wc = [summaryOfActivities, technicalCompetencies, professionalDevelopment, challenges, plans.join(' '), summary].map(wordCount).reduce((a, b) => a + b, 0);
  if (wc > 450) flags.push(`The weekly reflection is ${wc} words (target about 300–450 for roughly one page). Consider tightening it.`);
  return { reflection, flags, wordCount: wc };
}

// ---------------------------------------------------------------------------

export interface DigestContent {
  narrative: string;
  accomplishments: string[];
  tools: string[];
  competencies: string[];
  challenge: string;
  learning: string;
  nextFocus: string[];
}

export function buildDigest(data: WeekData, reflection: JournalReflection): DigestContent {
  const wd = workDays(data);
  const titles = uniqueCaseInsensitive(wd.flatMap((d) => d.activities.map((a) => titleClause(a.title))));
  const n: string[] = [];
  if (wd.length) {
    n.push(`During Week ${data.week} (${formatRange(data.start, data.end)}), I completed ${wd.length} training day${wd.length > 1 ? 's' : ''} and rendered ${formatHours(data.totalHours)} hours.`);
    if (titles.length) n.push(`The week began with ${titles[0]}${titles.length > 1 ? ` and progressed to ${joinList(titles.slice(1, 4))}` : ''}.`);
    const ch = wd.flatMap((d) => d.activities).find((a) => a.problem);
    if (ch) n.push(`One notable challenge was that ${clause(ch.problem)}${ch.solution ? `; ${clause(toFirstPersonClause(stripTrailingPeriod(ch.solution), pn())).replace(/^i\b/, 'I')}` : ''}.`);
    const learn = weekLearnings(data)[0];
    if (learn) n.push(`The work gave me practice in ${clause(learn)}.`);
  } else n.push(`No confirmed training days were recorded for Week ${data.week}.`);
  let narrative = n.join(' ');
  // keep the digest narrative near 120–180 words without inventing content
  const words = narrative.split(/\s+/);
  if (words.length > 180) narrative = words.slice(0, 175).join(' ').replace(/[,;:]?$/, '…');

  const accomplishments = uniqueCaseInsensitive(
    wd.flatMap((d) => d.activities.filter((a) => a.output).map((a) => ensurePeriod(capitalize(stripTrailingPeriod(a.output))))),
  ).slice(0, 5);
  const firstChallenge = wd.flatMap((d) => d.activities).find((a) => a.problem);
  return {
    narrative,
    accomplishments,
    tools: weekTools(data),
    competencies: weekLearnings(data).map((l) => capitalize(stripTrailingPeriod(l))).slice(0, 5),
    challenge: firstChallenge ? `${ensurePeriod(capitalize(stripTrailingPeriod(firstChallenge.problem)))}${firstChallenge.solution ? ` Response: ${ensurePeriod(capitalize(stripTrailingPeriod(firstChallenge.solution)))}` : ''}` : 'No significant challenge was recorded this week.',
    learning: wd.map((d) => d.reflection).filter(Boolean).slice(-1)[0] ?? '',
    nextFocus: reflection.plans.slice(0, 4),
  };
}

// ---------------------------------------------------------------------------

export interface AccomplishmentRow {
  date: ISODate;
  task: string;
  description: string;
  output: string;
  /** daily hours appear once per day; extra rows for the same day show null */
  hours: number | null;
  sourceActivityId: string;
}

export interface AccomplishmentContent {
  objectives: string[];
  rows: AccomplishmentRow[];
  major: string[];
  skills: string[];
  problems: Array<{ problem: string; solution: string }>;
  deliverables: string[];
  remarks: 'Completed' | 'Ongoing' | 'For Revision' | 'Pending';
  remarksNote: string;
}

function firstSentence(text: string, maxWords = 30): string {
  const s = text.replace(/\n+/g, ' ').split(/(?<=[.!?])\s/)[0] ?? '';
  const w = s.split(/\s+/);
  return w.length > maxWords ? `${w.slice(0, maxWords).join(' ')}…` : s;
}

export function buildAccomplishmentDraft(data: WeekData, objectives: string[] = []): AccomplishmentContent {
  const wd = workDays(data);
  const rows: AccomplishmentRow[] = [];
  for (const d of wd) {
    d.activities.forEach((a, i) => {
      rows.push({
        date: d.date,
        task: capitalize(stripTrailingPeriod(a.title)),
        description: ensurePeriod(stripTrailingPeriod(firstSentence(a.description || d.narrative))),
        output: a.output ? ensurePeriod(capitalize(stripTrailingPeriod(a.output))) : '—',
        hours: i === 0 ? d.hours : null,
        sourceActivityId: a.id,
      });
    });
  }
  const statuses = wd.flatMap((d) => d.activities.map((a) => a.status));
  const remarks: AccomplishmentContent['remarks'] = statuses.includes('for_revision')
    ? 'For Revision'
    : statuses.includes('ongoing') ? 'Ongoing' : statuses.includes('pending') || statuses.includes('planned') ? 'Pending' : statuses.length ? 'Completed' : 'Pending';
  const tools = weekTools(data);
  const skills = uniqueCaseInsensitive([
    ...tools.map((t) => `${t}${toolCategory(t) ? ` (${toolCategory(t).toLowerCase()})` : ''}`),
    ...weekLearnings(data).map((l) => capitalize(stripTrailingPeriod(l))),
  ]);
  return {
    objectives,
    rows,
    major: uniqueCaseInsensitive(wd.flatMap((d) => d.activities.filter((a) => a.output && a.status === 'completed').map((a) => ensurePeriod(capitalize(stripTrailingPeriod(a.output)))))).slice(0, 5),
    skills,
    problems: wd.flatMap((d) => d.activities.filter((a) => a.problem).map((a) => ({ problem: ensurePeriod(capitalize(stripTrailingPeriod(a.problem))), solution: a.solution ? ensurePeriod(capitalize(stripTrailingPeriod(a.solution))) : 'Not yet resolved.' }))),
    deliverables: uniqueCaseInsensitive(wd.flatMap((d) => d.activities.filter((a) => a.output).map((a) => capitalize(stripTrailingPeriod(a.output))))),
    remarks,
    remarksNote: '',
  };
}
