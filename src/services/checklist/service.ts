/**
 * Repository-backed checklists. States are DERIVED from canonical records every
 * time; the only stored state is an explicit student override (with reason),
 * which is never allowed for items that are canonical data.
 */
import type { Repo } from '@/services/db/repo';
import { nowIso, uuid } from '@/services/db/sqlite';
import { buildContext } from '@/services/app/context';
import type { ISODate } from '@/services/time/dates';
import type { WeeklyService } from '@/services/weekly/weekly';
import type { EvidenceService } from '@/services/evidence/evidence';
import {
  deriveDailyChecklist, deriveWeeklyChecklist, NON_OVERRIDABLE,
  type ChecklistOverride, type ChecklistState, type ChecklistTemplate, type DailyChecklist, type WeeklyChecklist,
} from './checklist';

export class ChecklistService {
  constructor(private repo: Repo, private weeklySvc: WeeklyService, private evidence: EvidenceService) {}

  templates(scope: 'daily' | 'weekly'): ChecklistTemplate[] {
    return this.repo.db
      .all<any>('SELECT item_key, label, required, enabled, school_required FROM checklist_templates WHERE scope = ? ORDER BY sort', [scope])
      .map((r) => ({ ...r, required: !!r.required, enabled: !!r.enabled, school_required: !!r.school_required }));
  }

  saveTemplate(scope: 'daily' | 'weekly', itemKey: string, patch: { required?: boolean; enabled?: boolean; label?: string }): void {
    if (patch.enabled === false && NON_OVERRIDABLE.has(itemKey)) throw new Error('This item is part of the core record and cannot be turned off.');
    const t = this.templates(scope).find((x) => x.item_key === itemKey);
    if (!t) throw new Error('Unknown checklist item.');
    this.repo.db.run('UPDATE checklist_templates SET required=?, enabled=?, label=? WHERE scope=? AND item_key=?', [
      (patch.required ?? t.required) ? 1 : 0, (patch.enabled ?? t.enabled) ? 1 : 0, patch.label ?? t.label, scope, itemKey,
    ]);
  }

  overrides(scope: 'daily' | 'weekly', periodKey: string): ChecklistOverride[] {
    return this.repo.db.all<ChecklistOverride>('SELECT item_key, override_state, reason, created_at FROM checklist_instances WHERE scope = ? AND period_key = ?', [scope, periodKey]);
  }

  setOverride(scope: 'daily' | 'weekly', periodKey: string, itemKey: string, state: ChecklistState, reason: string): void {
    if (NON_OVERRIDABLE.has(itemKey)) throw new Error('This item comes from your actual records and cannot be marked manually.');
    if (!reason.trim()) throw new Error('Give a reason for the manual override.');
    this.repo.db.run(
      `INSERT INTO checklist_instances (id, scope, period_key, item_key, override_state, reason, created_at) VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(scope, period_key, item_key) DO UPDATE SET override_state=excluded.override_state, reason=excluded.reason, created_at=excluded.created_at`,
      [uuid(), scope, periodKey, itemKey, state, reason.trim(), nowIso()],
    );
    this.repo.audit('checklist_override', 'checklist', `${scope}:${periodKey}:${itemKey}`, { state, reason });
  }

  clearOverride(scope: 'daily' | 'weekly', periodKey: string, itemKey: string): void {
    this.repo.db.run('DELETE FROM checklist_instances WHERE scope=? AND period_key=? AND item_key=?', [scope, periodKey, itemKey]);
  }

  daily(date: ISODate): DailyChecklist {
    const ctx = buildContext(this.repo);
    const log = this.repo.dailyLog(date);
    return deriveDailyChecklist(ctx, date, {
      templates: this.templates('daily'),
      overrides: this.overrides('daily', date),
      evidenceCount: this.repo.evidence({ start: date, end: date }).length,
      activityCount: log ? this.repo.activities(log.id).length : 0,
      evidenceRequired: this.repo.evidenceCadence().dailyEvidenceRequired,
    });
  }

  weekly(week: number): WeeklyChecklist {
    const ctx = buildContext(this.repo);
    const status = this.weeklySvc.documentStatus(week);
    const reports = Object.fromEntries(
      this.repo.db.all<{ doc_type: string; review_state: string }>('SELECT doc_type, review_state FROM weekly_reports WHERE week_number = ?', [week]).map((r) => [r.doc_type, { review_state: r.review_state }]),
    );
    const data = this.weeklySvc.data(week);
    const ev = this.repo.evidence({ start: data.start, end: data.end }).filter((e) => e.scope === 'task');
    const wp = this.evidence.workplaceDue(ctx.today);
    const p = this.repo.weeklyPeriod(week);
    return deriveWeeklyChecklist(ctx, {
      week,
      templates: this.templates('weekly'),
      overrides: this.overrides('weekly', `week:${week}`),
      dtrIssues: this.weeklySvc.issues(week).blocking,
      reports,
      exported: { journal: status.journal.exported && !status.journal.stale, digest: status.digest.exported && !status.digest.stale, accomplishment: status.accomplishment.exported && !status.accomplishment.stale, dtr: status.dtr.exported && !status.dtr.stale },
      filesVerified: Object.values(status).every((s) => s.files.every((f) => this.repo.file(this.repo.documentVersions().find((d) => d.id === f.id)?.file_id ?? '')?.status !== 'missing')),
      taskEvidenceIncomplete: ev.filter((e) => e.include_in_journal && (!e.caption.trim() || !e.narration.trim())).length,
      workplaceDue: wp.due,
      workplaceIncomplete: wp.incomplete,
      period: p ? { student_reviewed_at: p.student_reviewed_at, submitted_at: p.submitted_at, supervisor_signed_at: p.supervisor_signed_at } : null,
      evidenceRequired: this.repo.evidenceCadence().dailyEvidenceRequired,
    });
  }
}
