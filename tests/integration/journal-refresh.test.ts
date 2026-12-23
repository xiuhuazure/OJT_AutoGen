import { expect, it } from 'vitest';
import { openDatabase } from '@/services/db/sqlite';
import { Repo } from '@/services/db/repo';
import { DailyService } from '@/services/daily/daily';
import type { WorkspaceService } from '@/services/filesystem/workspace';

it('refreshes untouched generated drafts and preserves edited reflections, confirmed days and their activities', async () => {
  const db = await openDatabase({ bytes: null, persist: null });
  try {
    const repo = new Repo(db);
    repo.ensureReferenceData();
    const daily = new DailyService(repo, {} as WorkspaceService, null);
    const note = 'Reconciling the receipts. I matched each receipt to the register printout. I marked the duplicate for review.';
    const dates = ['2026-12-14', '2026-12-15', '2026-12-16'] as const;
    for (const date of dates) {
      daily.autosaveNote(date, note);
      const { log } = await daily.process(date);
      db.run('UPDATE daily_logs SET narrative_draft=? WHERE id=?', ['Old generated version.', log.id]);
      db.run("UPDATE daily_narrative_versions SET narrative=? WHERE daily_log_id=? AND kind='generated'", ['Old generated version.', log.id]);
    }
    daily.editNarrative(dates[1], '', 'I wrote this reflection myself.');
    db.run("UPDATE daily_logs SET state='confirmed' WHERE date=?", [dates[2]]);
    const log = repo.dailyLog(dates[0])!;
    const activityIds = repo.activities(log.id).map((activity) => activity.id);
    expect(daily.refreshJournalDrafts()).toEqual({ updated: 1, protected: 2 });
    expect(repo.dailyLog(dates[0])?.narrative_draft).toContain('I worked on reconciling');
    expect(repo.narrativeVersions(log.id).some((version) => version.narrative === 'Old generated version.')).toBe(true);
    expect(repo.activities(log.id).map((activity) => activity.id)).toEqual(activityIds);
    expect(repo.dailyLog(dates[1])?.reflection_draft).toBe('I wrote this reflection myself.');
    expect(repo.dailyLog(dates[2])?.narrative_draft).toBe('Old generated version.');
    expect(daily.refreshJournalDrafts().updated).toBe(0);
  } finally {
    db.close();
  }
});
