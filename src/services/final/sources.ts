/**
 * Practicum sources: everything the final compilation draws on, read only
 * from CONFIRMED records (approved daily narratives, confirmed activities,
 * approved hours, student-selected evidence). Nothing here is invented.
 */
import type { Repo } from '@/services/db/repo';
import { buildContext } from '@/services/app/context';
import { hoursSummary } from '@/services/schedule/engine';
import { loadWeek, weekCount } from '@/services/weekly/weekData';
import type { WeekData, WeekActivity } from '@/services/narrative/weekly';
import { detectTools, toolCategory, SOFT_SKILL_RE } from '@/services/narrative/lexicon';
import { uniqueCaseInsensitive } from '@/services/narrative/text';
import type { ISODate } from '@/services/time/dates';

export interface SourceActivity extends WeekActivity {
  date: ISODate;
  week: number;
  category: string;
}

export interface ToolUsage {
  name: string;
  category: string;
  purpose: string;
  proficiencyBefore: string;
  proficiencyAfter: string;
  days: number;
  firstUsed: ISODate;
  lastUsed: ISODate;
  /** sample activity titles where it was used */
  usedIn: string[];
}

export interface PracticumSources {
  weeks: WeekData[];
  activities: SourceActivity[];
  confirmedDays: number;
  approvedHours: number;
  requiredHours: number;
  firstDay: ISODate | null;
  lastDay: ISODate | null;
  tools: ToolUsage[];
  challenges: SourceActivity[];
  learnings: Array<{ text: string; date: ISODate; activity: string }>;
  softSkillExamples: Array<{ text: string; date: ISODate; activity: string }>;
  categories: Array<{ category: string; titles: string[]; days: number; first: ISODate; last: ISODate }>;
}

export function categoryLabel(c: string): string {
  const k = (c || '').trim();
  if (!k || k === 'general') return 'General Assigned Tasks';
  return k.replace(/[_-]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

export function loadSources(repo: Repo): PracticumSources {
  const ctx = buildContext(repo);
  const weeks: WeekData[] = [];
  const n = ctx.placement?.start_date ? weekCount(ctx) : 0;
  for (let w = 1; w <= n; w++) {
    const d = loadWeek(repo, w, ctx);
    if (d && d.days.some((x) => x.confirmed && x.isWork)) weeks.push(d);
  }
  const categoryById = new Map<string, string>(repo.db.all<{ id: string; category: string }>('SELECT id, category FROM daily_activities').map((r) => [r.id, r.category]));
  const activities: SourceActivity[] = [];
  for (const w of weeks)
    for (const d of w.days)
      if (d.confirmed && d.isWork) for (const a of d.activities) activities.push({ ...a, date: d.date, week: w.week, category: categoryById.get(a.id) ?? '' });

  const confirmedDays = weeks.flatMap((w) => w.days).filter((d) => d.confirmed && d.isWork);
  const h = hoursSummary(ctx);

  // tools: confirmed activity tools (plus explicit mentions), joined with the student's manual tool profile
  const profiles = new Map(repo.db.all<{ name: string; category: string; purpose: string; proficiency_before: string; proficiency_after: string }>('SELECT * FROM tool_profiles').map((p) => [p.name.toLowerCase(), p]));
  const toolMap = new Map<string, ToolUsage>();
  for (const a of activities) {
    const names = uniqueCaseInsensitive([...a.tools.split(/[,;]/).map((t) => t.trim()).filter(Boolean), ...detectTools(`${a.title} ${a.description}`)]);
    for (const name of names) {
      const key = name.toLowerCase();
      let t = toolMap.get(key);
      if (!t) {
        const p = profiles.get(key);
        t = { name, category: p?.category || toolCategory(name) || 'Other', purpose: p?.purpose ?? '', proficiencyBefore: p?.proficiency_before ?? '', proficiencyAfter: p?.proficiency_after ?? '', days: 0, firstUsed: a.date, lastUsed: a.date, usedIn: [] };
        toolMap.set(key, t);
      }
      if (t.lastUsed !== a.date || t.days === 0) t.days++;
      t.lastUsed = a.date;
      if (t.usedIn.length < 4 && !t.usedIn.includes(a.title)) t.usedIn.push(a.title);
    }
  }
  const tools = [...toolMap.values()].sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));

  const catMap = new Map<string, { category: string; titles: string[]; dates: Set<string>; first: ISODate; last: ISODate }>();
  for (const a of activities) {
    const c = categoryLabel(a.category);
    const e = catMap.get(c) ?? { category: c, titles: [], dates: new Set<string>(), first: a.date, last: a.date };
    if (!e.titles.some((t) => t.toLowerCase() === a.title.toLowerCase())) e.titles.push(a.title);
    e.dates.add(a.date);
    e.last = a.date;
    catMap.set(c, e);
  }

  return {
    weeks,
    activities,
    confirmedDays: confirmedDays.length,
    approvedHours: h.approvedHours,
    requiredHours: h.requiredHours,
    firstDay: confirmedDays[0]?.date ?? null,
    lastDay: confirmedDays[confirmedDays.length - 1]?.date ?? null,
    tools,
    challenges: activities.filter((a) => a.problem.trim()),
    learnings: activities.filter((a) => a.learning.trim()).map((a) => ({ text: a.learning.trim(), date: a.date, activity: a.title })),
    softSkillExamples: activities
      .filter((a) => SOFT_SKILL_RE.test(`${a.title} ${a.description} ${a.learning} ${a.supervisor_feedback}`))
      .map((a) => ({ text: a.learning || a.description || a.title, date: a.date, activity: a.title })),
    categories: [...catMap.values()].map((c) => ({ category: c.category, titles: c.titles, days: c.dates.size, first: c.first, last: c.last })).sort((a, b) => b.days - a.days),
  };
}

/** Compact plain-text digest of the confirmed records (used as AI source text and for coverage checks). */
export function sourcesText(s: PracticumSources, repo: Repo): string {
  const lines: string[] = [];
  for (const w of s.weeks)
    for (const d of w.days) {
      if (!d.confirmed || !d.isWork) continue;
      lines.push(`${d.date}: ${d.narrative}`);
      if (d.reflection) lines.push(`  Learning: ${d.reflection}`);
    }
  const pl = repo.placement();
  return [`Company: ${pl?.company_name ?? ''}; Position: ${pl?.position_title ?? ''}; Department: ${pl?.assigned_department ?? ''}`, ...lines].join('\n');
}
