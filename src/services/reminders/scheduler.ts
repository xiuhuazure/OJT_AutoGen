/**
 * Reminder scheduler: runs the pure decision engine on a timer while the app is
 * open (or minimized to the tray) and performs the side effects: in-app
 * history, desktop notifications, and a queued email channel with retries,
 * expiry and one consolidated digest. Email bodies are generic and never
 * include activity details or attachments.
 */
import type { Repo } from '@/services/db/repo';
import { nowIso, uuid } from '@/services/db/sqlite';
import type { Platform, SmtpConfig } from '@/platform/types';
import { appNow, buildContext } from '@/services/app/context';
import { dayInfo, nextScheduledWorkday, reportingDays } from '@/services/schedule/engine';
import { evaluateReminders, snoozeUntil, type HistoryEntry, type ReminderDecision, type ReminderSetting } from './engine';
import { weekCount } from '@/services/weekly/weekData';
import type { EvidenceService } from '@/services/evidence/evidence';
import type { WeeklyService } from '@/services/weekly/weekly';

export interface EmailSettings {
  enabled: boolean;
  consent_at: string | null;
  recipient: string;
  host: string;
  port: number;
  security: SmtpConfig['security'];
  username: string;
  from_address: string;
  secret_ref: string;
  verified_at: string | null;
  last_success_at: string | null;
  last_error_code: string;
}

export interface NotificationEntry {
  id: string;
  dedup_key: string;
  category: string;
  channel: string;
  state: string;
  reason: string;
  title: string;
  body: string;
  target_route: string;
  snooze_until: string | null;
  created_at: string;
}

const RETRY_MINUTES = [5, 15, 60, 240];

export class ReminderScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  onChange: (() => void) | null = null;

  constructor(private repo: Repo, private platform: Platform, private weekly: WeeklyService, private evidence: EvidenceService) {}

  settings(): ReminderSetting[] {
    return this.repo.db.all<any>('SELECT * FROM reminder_settings').map((r) => ({ ...r, enabled: !!r.enabled, desktop: !!r.desktop, email: !!r.email }));
  }

  saveSetting(s: ReminderSetting): void {
    this.repo.db.run(`UPDATE reminder_settings SET enabled=?, desktop=?, email=?, local_time=?, offset_minutes=?, interval_days=?, updated_at=? WHERE category=?`, [
      s.enabled ? 1 : 0, s.desktop ? 1 : 0, s.email ? 1 : 0, s.local_time, s.offset_minutes, s.interval_days, nowIso(), s.category,
    ]);
  }

  email(): EmailSettings {
    const r = this.repo.db.get<any>('SELECT * FROM email_provider_settings WHERE id = 1')!;
    return { ...r, enabled: !!r.enabled };
  }

  saveEmail(e: Partial<EmailSettings>): void {
    const cur = this.email();
    const n = { ...cur, ...e };
    if (n.enabled && !n.consent_at) throw new Error('Email reminders need your explicit consent first.');
    if (n.enabled && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(n.recipient)) throw new Error('Enter a valid recipient email address.');
    this.repo.db.run(
      `UPDATE email_provider_settings SET enabled=?, consent_at=?, recipient=?, host=?, port=?, security=?, username=?, from_address=?, updated_at=? WHERE id=1`,
      [n.enabled ? 1 : 0, n.consent_at, n.recipient.trim(), n.host.trim(), n.port, n.security, n.username.trim(), n.from_address.trim(), nowIso()],
    );
    this.repo.audit('email_settings_saved', 'email_provider_settings', '1', { enabled: n.enabled });
  }

  emailConfigured(): boolean {
    const e = this.email();
    return e.enabled && !!e.consent_at && !!e.host && !!e.recipient && this.platform.email.available();
  }

  history(limit = 200): NotificationEntry[] {
    return this.repo.db.all<NotificationEntry>('SELECT * FROM notification_history ORDER BY created_at DESC LIMIT ?', [limit]);
  }

  /** Unread in-app notifications (shown, not dismissed/snoozed later). */
  inbox(): NotificationEntry[] {
    const rows = this.repo.db.all<NotificationEntry>(`SELECT * FROM notification_history WHERE channel = 'in_app' ORDER BY created_at DESC LIMIT 300`);
    const latest = new Map<string, NotificationEntry>();
    for (const r of rows) if (!latest.has(r.dedup_key)) latest.set(r.dedup_key, r);
    return [...latest.values()].filter((r) => r.state === 'shown');
  }

  private record(dedup: string, category: string, channel: string, state: string, reason: string, title = '', body = '', route = '', snooze: string | null = null) {
    this.repo.db.run(
      `INSERT INTO notification_history (id, dedup_key, category, channel, state, reason, title, body, target_route, snooze_until, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [uuid(), dedup, category, channel, state, reason, title, body, route, snooze, nowIso()],
    );
  }

  private historyEntries(): HistoryEntry[] {
    return this.repo.db.all<HistoryEntry>(`SELECT dedup_key, channel, state, snooze_until, created_at FROM notification_history WHERE created_at >= ?`, [new Date(Date.now() - 60 * 86400000).toISOString()]);
  }

  /** Evaluate reminders now and deliver due ones. Returns the decisions (for the history/debug view). */
  async tick(): Promise<ReminderDecision[]> {
    const now = appNow(this.repo);
    const ctx = buildContext(this.repo, now);
    if (!ctx.placement?.start_date) return [];
    const weeks: Array<{ week: number; lastWorkday: string; complete: boolean; submittedAt: string | null; supervisorSignedAt: string | null }> = [];
    for (let w = 1, n = weekCount(ctx); w <= n; w++) {
      const days = reportingDays(ctx, w).filter((d) => d.scheduledByPattern || d.attendance);
      if (!days.length || days[0].date > now.date) continue;
      const p = this.repo.weeklyPeriod(w);
      const st = days[days.length - 1].date <= now.date ? this.safeDocStatus(w) : null;
      weeks.push({
        week: w,
        lastWorkday: days.filter((d) => d.expectedWorkday || d.attendance).pop()?.date ?? days[days.length - 1].date,
        complete: !!st && Object.values(st).every((s) => s.exported && !s.stale) && !!p?.student_reviewed_at,
        submittedAt: p?.submitted_at ?? null,
        supervisorSignedAt: p?.supervisor_signed_at ?? null,
      });
    }
    const wp = this.evidence.workplaceDue(now.date);
    const end = ctx.placement.expected_end_date;
    const decisions = evaluateReminders({
      ctx,
      now,
      settings: this.settings(),
      quiet: this.repo.quietHours(),
      history: this.historyEntries(),
      dailyComplete: (date) => {
        const i = dayInfo(ctx, date);
        return i.status === 'complete' || i.status === 'non_working_recorded' || i.status === 'blocked' || i.status === 'absent';
      },
      weeks,
      workplace: { due: wp.due, periodKey: wp.periodKey, dueDate: wp.dueDate, label: wp.label },
      final: { approaching: !!end && Date.parse(end) - Date.parse(now.date) <= 14 * 86400000, missingCount: 0 },
      desktopAvailable: await this.platform.notify.available().catch(() => false),
      emailConfigured: this.emailConfigured(),
    });
    const emailBatch: ReminderDecision[] = [];
    this.repo.db.tx(() => {
      for (const d of decisions) {
        if (d.action === 'skip') continue;
        const c = d.candidate;
        this.record(c.dedupKey, c.category, 'in_app', 'shown', d.reason, c.title, c.body, c.route);
        if (d.channels.includes('email')) emailBatch.push(d);
      }
    });
    for (const d of decisions.filter((x) => x.action === 'deliver' && x.channels.includes('desktop'))) {
      const ok = await this.platform.notify.send(d.candidate.title, d.candidate.body).catch(() => false);
      this.record(d.candidate.dedupKey, d.candidate.category, 'desktop', ok ? 'shown' : 'failed', ok ? 'delivered' : 'desktop_unavailable', d.candidate.title, d.candidate.body);
    }
    if (emailBatch.length) this.queueEmail(emailBatch);
    await this.processEmailQueue();
    if (decisions.some((d) => d.action === 'deliver')) this.onChange?.();
    return decisions;
  }

  private safeDocStatus(w: number) {
    try {
      return this.weekly.documentStatus(w);
    } catch {
      return null;
    }
  }

  /** Several due reminders become ONE generic digest email. */
  private queueEmail(batch: ReminderDecision[]): void {
    const key = `email_digest:${batch.map((b) => b.candidate.dedupKey).sort().join('|')}`;
    const subject = batch.length === 1 ? `OJT AutoGen reminder: ${batch[0].candidate.title}` : `OJT AutoGen: ${batch.length} reminders`;
    const body = [
      'This is an automatic reminder from OJT AutoGen on your computer.',
      '',
      ...batch.map((b) => `- ${b.candidate.title}: ${b.candidate.body}`),
      '',
      'Open OJT AutoGen to review. This email never includes your journal, DTR, evidence, or company information.',
    ].join('\n');
    const expires = batch.map((b) => b.candidate.expiresOn).sort()[0];
    this.repo.db.run(
      `INSERT OR IGNORE INTO notification_queue (id, dedup_key, channel, category, subject, body, due_at, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [uuid(), key, 'email', batch.length === 1 ? batch[0].candidate.category : 'digest', subject, body, nowIso(), expires ? `${expires}T00:00:00+08:00` : null, nowIso()],
    );
    for (const b of batch) this.record(b.candidate.dedupKey, b.candidate.category, 'email', 'queued', 'queued');
  }

  async processEmailQueue(): Promise<void> {
    const now = nowIso();
    const queued = this.repo.db.all<any>(`SELECT * FROM notification_queue WHERE state = 'queued' AND (next_retry_at IS NULL OR next_retry_at <= ?) ORDER BY created_at`, [now]);
    for (const q of queued) {
      if (q.expires_at && Date.parse(q.expires_at) <= Date.now()) {
        this.repo.db.run(`UPDATE notification_queue SET state='expired' WHERE id=?`, [q.id]);
        this.record(q.dedup_key, q.category, 'email', 'expired', 'stale_reminder');
        continue;
      }
      if (!this.emailConfigured()) continue; // stays queued until configured and online
      const e = this.email();
      try {
        await this.platform.email.send({ host: e.host, port: e.port, security: e.security, username: e.username, fromAddress: e.from_address || e.username }, e.secret_ref, e.recipient, q.subject, q.body);
        this.repo.db.run(`UPDATE notification_queue SET state='sent', attempts=attempts+1 WHERE id=?`, [q.id]);
        this.repo.db.run(`UPDATE email_provider_settings SET last_success_at=?, last_error_code='' WHERE id=1`, [nowIso()]);
        this.record(q.dedup_key, q.category, 'email', 'sent', 'delivered');
      } catch (err) {
        const code = String((err as Error).message ?? 'send_failed').replace(/[^\w .:-]/g, '').slice(0, 80);
        const attempts = q.attempts + 1;
        const next = attempts > RETRY_MINUTES.length ? null : new Date(Date.now() + RETRY_MINUTES[attempts - 1] * 60000).toISOString();
        this.repo.db.run(`UPDATE notification_queue SET attempts=?, next_retry_at=?, last_error_code=?, state=? WHERE id=?`, [attempts, next, code, next ? 'queued' : 'failed', q.id]);
        this.repo.db.run(`UPDATE email_provider_settings SET last_error_code=? WHERE id=1`, [code]);
        this.record(q.dedup_key, q.category, 'email', 'failed', code);
      }
    }
  }

  async sendTestEmail(): Promise<void> {
    const e = this.email();
    if (!e.consent_at) throw new Error('Give consent for email reminders first.');
    if (!this.platform.email.available()) throw new Error('Email sending is available in the desktop app only.');
    await this.platform.email.send({ host: e.host, port: e.port, security: e.security, username: e.username, fromAddress: e.from_address || e.username }, e.secret_ref, e.recipient,
      'OJT AutoGen test email', 'This is a test reminder from OJT AutoGen. If you received it, email reminders are configured correctly.');
    this.repo.db.run(`UPDATE email_provider_settings SET verified_at=?, last_success_at=?, last_error_code='' WHERE id=1`, [nowIso(), nowIso()]);
  }

  snooze(n: NotificationEntry, option: '30m' | '1h' | 'tomorrow' | 'next_workday'): void {
    const now = appNow(this.repo);
    const until = snoozeUntil(option, new Date(now.iso), nextScheduledWorkday(buildContext(this.repo, now), now.date));
    this.record(n.dedup_key, n.category, 'in_app', 'snoozed', option, n.title, n.body, n.target_route, until);
    this.onChange?.();
  }

  dismiss(n: NotificationEntry): void {
    this.record(n.dedup_key, n.category, 'in_app', 'dismissed', 'student', n.title, n.body, n.target_route);
    this.onChange?.();
  }

  start(intervalMs = 60_000): void {
    this.stop();
    void this.tick().catch(() => undefined);
    this.timer = setInterval(() => void this.tick().catch(() => undefined), intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
