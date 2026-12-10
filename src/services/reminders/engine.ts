/**
 * Reminder decision engine (pure). Consults the calendar and the derived
 * checklists before proposing any reminder, following the V4 decision order:
 * enabled → relevant date → blocked → complete → due → quiet hours → dedup/snooze → channel.
 */
import { addDays, formatWithWeekday, type ISODate, type ZonedNow } from '@/services/time/dates';
import { parseTime } from '@/services/time/hours';
import { dayInfo, type ScheduleContext } from '@/services/schedule/engine';
import type { QuietHours } from '@/types/domain';

export type ReminderCategory =
  | 'daily_log' | 'daily_followup' | 'weekly_closing' | 'workplace_evidence'
  | 'supervisor_followup' | 'final_compilation' | 'pending_leave' | 'catch_up';

export interface ReminderSetting {
  category: string;
  enabled: boolean;
  desktop: boolean;
  email: boolean;
  local_time: string | null;
  offset_minutes: number;
  interval_days: number;
}

export interface HistoryEntry {
  dedup_key: string;
  channel: string;
  state: string;
  snooze_until: string | null;
  created_at: string;
}

export interface ReminderCandidate {
  dedupKey: string;
  category: ReminderCategory;
  title: string;
  /** generic, privacy-safe body; never contains activity details */
  body: string;
  route: string;
  relatedDate: ISODate;
  priority: 'normal' | 'low';
  /** local date on which the reminder stops being useful */
  expiresOn: ISODate;
}

export interface ReminderDecision {
  candidate: ReminderCandidate;
  action: 'deliver' | 'skip';
  reason: string;
  channels: Array<'in_app' | 'desktop' | 'email'>;
}

export interface ReminderInput {
  ctx: ScheduleContext;
  now: ZonedNow;
  settings: ReminderSetting[];
  quiet: QuietHours;
  history: HistoryEntry[];
  dailyComplete: (date: ISODate) => boolean;
  weeks: Array<{ week: number; lastWorkday: ISODate; complete: boolean; submittedAt: string | null; supervisorSignedAt: string | null }>;
  workplace: { due: boolean; periodKey: string; dueDate: ISODate | null; label: string };
  final: { approaching: boolean; missingCount: number };
  desktopAvailable: boolean;
  emailConfigured: boolean;
}

export function inQuietHours(q: QuietHours, minutes: number): boolean {
  if (!q.enabled) return false;
  const s = parseTime(q.start);
  const e = parseTime(q.end);
  if (s == null || e == null || Number.isNaN(s) || Number.isNaN(e) || s === e) return false;
  return s < e ? minutes >= s && minutes < e : minutes >= s || minutes < e;
}

const DELIVERED = new Set(['shown', 'sent', 'queued', 'dismissed']);

export function alreadyDelivered(history: HistoryEntry[], key: string): boolean {
  return history.some((h) => h.dedup_key === key && DELIVERED.has(h.state) && h.channel !== 'email');
}

export function activeSnooze(history: HistoryEntry[], key: string, nowIso: string): string | null {
  const latest = history
    .filter((h) => h.dedup_key === key && (h.state === 'snoozed' || DELIVERED.has(h.state)))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
  if (latest?.state === 'snoozed' && latest.snooze_until && latest.snooze_until > nowIso) return latest.snooze_until;
  return null;
}

/** The latest event for this reminder is a snooze that has now ended: show it once more. */
export function snoozeEnded(history: HistoryEntry[], key: string, nowIso: string): boolean {
  const latest = history
    .filter((h) => h.dedup_key === key && h.channel !== 'email' && (h.state === 'snoozed' || DELIVERED.has(h.state)))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
  return latest?.state === 'snoozed' && !!latest.snooze_until && latest.snooze_until <= nowIso;
}

function minutesOf(t: string | null | undefined, fallback: number): number {
  const m = parseTime(t ?? '');
  return m == null || Number.isNaN(m) ? fallback : m;
}

export function buildCandidates(input: ReminderInput): Array<{ c: ReminderCandidate; dueMinutes: number; preReason?: string; requires?: string }> {
  const { ctx, now, settings } = input;
  const s = (k: string) => settings.find((x) => x.category === k);
  const out: Array<{ c: ReminderCandidate; dueMinutes: number; preReason?: string; requires?: string }> = [];
  const today = now.date;
  const info = dayInfo(ctx, today);
  const longDate = formatWithWeekday(today);

  // Daily log + follow-up (only for expected workdays, or days where work was actually recorded)
  const workedToday = !!info.attendance && !!ctx.statusDefs.find((d) => d.key === info.attendance!.status)?.countsHours;
  const relevantToday = info.expectedWorkday || workedToday;
  const blockedToday = !!info.blocking && !workedToday;
  const shiftEnd = info.shift ? minutesOf(info.shift.timeOut, 17 * 60) : 17 * 60;
  const dl = s('daily_log');
  const dailyDue = dl?.local_time ? minutesOf(dl.local_time, shiftEnd + 30) : shiftEnd + (dl?.offset_minutes ?? 30);
  const base = {
    relatedDate: today, route: `/journal/daily?date=${today}`, expiresOn: addDays(today, 1), priority: 'normal' as const,
  };
  const dailyPre = blockedToday ? 'blocked_non_working_day' : !relevantToday ? 'not_a_scheduled_workday' : input.dailyComplete(today) ? 'already_complete' : undefined;
  out.push({
    c: { ...base, dedupKey: `daily_log:${today}`, category: 'daily_log', title: 'Complete today\'s OJT log', body: `Your OJT daily record for ${longDate} is not yet complete. Open OJT AutoGen to finish it.` },
    dueMinutes: dailyDue, preReason: dailyPre,
  });
  const fu = s('daily_followup');
  const fuDue = fu?.local_time ? minutesOf(fu.local_time, dailyDue + 60) : dailyDue + (fu?.offset_minutes ?? 60);
  out.push({
    c: { ...base, dedupKey: `daily_followup:${today}`, category: 'daily_followup', title: 'Reminder: daily OJT log still open', body: `Your OJT daily record for ${longDate} is still incomplete.` },
    dueMinutes: fuDue, preReason: dailyPre, requires: `daily_log:${today}`,
  });

  // One catch-up notification for past overdue workdays (never a flood of stale reminders)
  const overdue: ISODate[] = [];
  for (let i = 1; i <= 21; i++) {
    const d = addDays(today, -i);
    const di = dayInfo(ctx, d);
    if (di.overdue) overdue.push(d);
  }
  out.push({
    c: { dedupKey: `catch_up:${today}`, category: 'catch_up', title: 'Past OJT records need attention', body: `${overdue.length} past workday(s) are missing attendance or a confirmed journal entry.`, route: overdue.length ? `/journal/daily?date=${overdue[overdue.length - 1]}` : '/today', relatedDate: today, priority: 'low', expiresOn: addDays(today, 1) },
    dueMinutes: 9 * 60, preReason: overdue.length === 0 ? 'nothing_overdue' : undefined,
  });

  // Weekly closing
  const wk = s('weekly_closing');
  for (const w of input.weeks) {
    if (w.lastWorkday > today) continue;
    const due = w.lastWorkday === today ? (wk?.local_time ? minutesOf(wk.local_time, shiftEnd + 45) : shiftEnd + 45) : 0;
    out.push({
      c: { dedupKey: `weekly_closing:${w.week}`, category: 'weekly_closing', title: `Prepare Week ${w.week} photo journal`, body: `Week ${w.week} has ended. Confirm daily records, add captioned photos, and export the Weekly Training Journal for your OJT adviser.`, route: `/reports?week=${w.week}`, relatedDate: w.lastWorkday, priority: 'normal', expiresOn: addDays(w.lastWorkday, 14) },
      dueMinutes: due, preReason: w.complete ? 'already_complete' : undefined,
    });
    // Supervisor follow-up (only when a submission was actually recorded)
    const sf = s('supervisor_followup');
    if (w.submittedAt && !w.supervisorSignedAt) {
      const days = Math.floor((Date.parse(now.iso) - Date.parse(w.submittedAt)) / 86400000);
      const interval = Math.max(1, sf?.interval_days ?? 3);
      const cycle = Math.floor(days / interval);
      if (cycle >= 1) {
        out.push({
          c: { dedupKey: `supervisor_followup:${w.week}:${cycle}`, category: 'supervisor_followup', title: `Week ${w.week}: supervisor sign-off pending`, body: `You recorded submitting Week ${w.week} to your supervisor ${days} day(s) ago. Sign-off has not been recorded yet.`, route: `/reports?week=${w.week}&tab=review`, relatedDate: today, priority: 'low', expiresOn: addDays(today, interval) },
          dueMinutes: minutesOf(sf?.local_time, 9 * 60),
        });
      }
    }
  }

  // Workplace evidence cadence
  const wp = s('workplace_evidence');
  if (input.workplace.dueDate) {
    out.push({
      c: { dedupKey: `workplace_evidence:${input.workplace.periodKey}`, category: 'workplace_evidence', title: 'Workplace evidence due', body: `Your ${input.workplace.label} workplace/office evidence entry is due. Add a narrated event record when you have one.`, route: '/evidence?tab=workplace', relatedDate: input.workplace.dueDate, priority: 'low', expiresOn: addDays(input.workplace.dueDate, 14) },
      dueMinutes: input.workplace.dueDate === today ? minutesOf(wp?.local_time, 9 * 60) : 0,
      preReason: !input.workplace.due ? 'already_complete' : input.workplace.dueDate > today ? 'not_yet_due' : blockedToday ? 'blocked_non_working_day' : undefined,
    });
  }

  // Pending leave (gentle; never a missing-log alert)
  for (const e of ctx.exceptions) {
    if (e.exception_type !== 'planned_leave' && e.approval_status !== 'planned' && e.approval_status !== 'requested') continue;
    if (e.approval_status === 'rejected') continue;
    if (e.end_date < today || e.start_date > addDays(today, 7)) continue;
    out.push({
      c: { dedupKey: `pending_leave:${e.id}:${today}`, category: 'pending_leave', title: 'Leave approval still pending', body: `"${e.title}" is still marked as ${e.approval_status}. Update it once it is approved or rejected.`, route: `/calendar?date=${e.start_date}`, relatedDate: today, priority: 'low', expiresOn: addDays(today, 1) },
      dueMinutes: minutesOf(s('pending_leave')?.local_time, 9 * 60),
    });
  }

  // Final compilation
  if (input.final.approaching) {
    const isoWeek = today.slice(0, 8) + String(Math.floor((parseInt(today.slice(8), 10) - 1) / 7));
    out.push({
      c: { dedupKey: `final_compilation:${isoWeek}`, category: 'final_compilation', title: 'Final requirements check', body: `${input.final.missingCount} final requirement(s) still need attention. Open Final Compilation to review them.`, route: '/final', relatedDate: today, priority: 'low', expiresOn: addDays(today, 7) },
      dueMinutes: minutesOf(s('final_compilation')?.local_time, 9 * 60),
      preReason: input.final.missingCount === 0 ? 'already_complete' : undefined,
    });
  }
  return out;
}

export function evaluateReminders(input: ReminderInput): ReminderDecision[] {
  const { now, settings, quiet, history } = input;
  const decisions: ReminderDecision[] = [];
  for (const { c, dueMinutes, preReason, requires } of buildCandidates(input)) {
    const setting = settings.find((x) => x.category === (c.category === 'catch_up' ? 'daily_log' : c.category));
    const skip = (reason: string) => decisions.push({ candidate: c, action: 'skip', reason, channels: [] });
    if (!setting || !setting.enabled) { skip('disabled'); continue; }
    if (preReason) { skip(preReason); continue; }
    if (c.expiresOn <= now.date) { skip('expired'); continue; }
    if (c.relatedDate === now.date && now.minutes < dueMinutes) { skip('not_yet_due'); continue; }
    if (c.relatedDate > now.date) { skip('not_yet_due'); continue; }
    if (inQuietHours(quiet, now.minutes)) { skip('quiet_hours'); continue; }
    const snoozed = activeSnooze(history, c.dedupKey, now.iso);
    if (snoozed) { skip(`snoozed_until:${snoozed}`); continue; }
    if (alreadyDelivered(history, c.dedupKey) && !snoozeEnded(history, c.dedupKey, now.iso)) { skip('duplicate'); continue; }
    if (requires && !alreadyDelivered(history, requires)) { skip('initial_not_sent'); continue; }
    const channels: ReminderDecision['channels'] = ['in_app'];
    if (setting.desktop && input.desktopAvailable) channels.push('desktop');
    if (setting.email && input.emailConfigured) channels.push('email');
    decisions.push({ candidate: c, action: 'deliver', reason: 'due', channels });
  }
  return decisions;
}

/** Snooze presets: returns ISO timestamp */
export function snoozeUntil(option: '30m' | '1h' | 'tomorrow' | 'next_workday', now: Date, nextWorkday: ISODate | null, timezoneOffsetIso?: string): string {
  if (option === '30m') return new Date(now.getTime() + 30 * 60000).toISOString();
  if (option === '1h') return new Date(now.getTime() + 60 * 60000).toISOString();
  if (option === 'tomorrow') return new Date(now.getTime() + 24 * 60 * 60000).toISOString();
  const target = nextWorkday ? Date.parse(`${nextWorkday}T08:00:00${timezoneOffsetIso ?? '+08:00'}`) : now.getTime() + 24 * 3600000;
  return new Date(target).toISOString();
}
