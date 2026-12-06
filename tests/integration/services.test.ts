/**
 * Part A gate, evidence, workplace report, backup/restore and the reminder
 * scheduler against real files on disk (seeded DEMO DATA, Week 1).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createNodePlatform } from '../../devbridge/nodePlatform';
import { openServices, type AppServices } from '@/services/app/services';
import { seedDemo } from '@/services/demo/seed';
import { setPdfEngine } from '@/services/documents/render/pdf';
import { nodePdfEngine } from '../helpers/pdfNode';
import { PartAService } from '@/services/parta/parta';
import { EvidenceService } from '@/services/evidence/evidence';
import { BackupService } from '@/services/backup/backup';
import { WeeklyService } from '@/services/weekly/weekly';
import { ReminderScheduler } from '@/services/reminders/scheduler';

const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
const PDF = new TextEncoder().encode('%PDF-1.4\n% test document\n');

let dir: string;
let s: AppServices;
let platform: ReturnType<typeof createNodePlatform> & { sentNotifications: Array<{ title: string; body: string }> };

beforeAll(async () => {
  setPdfEngine(await nodePdfEngine());
  dir = mkdtempSync(path.join(tmpdir(), 'ojt-services-'));
  platform = createNodePlatform(path.join(dir, 'appdata')) as typeof platform;
  s = await openServices(platform, 'demo', { debounceMs: 0 });
  await s.ws.create(dir, 'Workspace_DEMO');
  await seedDemo(s);
});

afterAll(() => {
  s.db.close();
  rmSync(dir, { recursive: true, force: true });
});

const abs = (rel: string) => path.join(s.ws.root()!, ...rel.split('/'));
const setClock = (iso: string) => s.repo.setSetting('clock_override', iso);

describe('Part A clearance gate', () => {
  it('never treats Uploaded as Verified and keeps revisions', async () => {
    const pa = new PartAService(s.repo, s.ws);
    const first = pa.list()[0];
    expect(() => pa.setStatus(first.id, 'verified')).toThrow(/Upload/);
    await pa.upload(first.id, 'medical.pdf', PDF);
    expect(pa.list()[0].status).toBe('uploaded');
    expect(pa.status().cleared).toBe(false);
    pa.setStatus(first.id, 'verified', { reviewer: 'OJT Coordinator' });
    expect(pa.list()[0].status).toBe('verified');
    // replacing the document keeps the old revision and resets verification
    await pa.upload(first.id, 'medical_corrected.pdf', new TextEncoder().encode('%PDF-1.4\n% corrected\n'));
    const req = pa.list()[0];
    expect(req.status).toBe('uploaded');
    expect(req.documents).toHaveLength(2);
    expect(req.documents.every((d) => existsSync(abs(d.rel_path)))).toBe(true);
  });

  it('requires a reason and confirmation for Not Applicable and for overrides', () => {
    const pa = new PartAService(s.repo, s.ws);
    const r = pa.list()[1];
    expect(() => pa.setStatus(r.id, 'not_applicable', { naReason: 'Not required by my program' })).toThrow();
    pa.setStatus(r.id, 'not_applicable', { naReason: 'Not required by my program', naConfirmed: true });
    expect(() => pa.setOverride(true, '  ')).toThrow();
    pa.setOverride(true, 'Coordinator allowed deployment pending insurance');
    const st = pa.status();
    expect(st.cleared).toBe(true);
    expect(st.viaOverride).toBe(true);
    pa.setOverride(false, '');
    expect(pa.status().cleared).toBe(false);
  });
});

describe('Evidence and workplace report', () => {
  it('stores task evidence in its week/date folder and flags missing narration', async () => {
    const ev = new EvidenceService(s.repo, s.ws);
    const { item } = await ev.add('navbar.png', PNG, { title: 'Responsive navigation bar', related_date: '2026-12-15', scope: 'task' });
    expect(item.week_number).toBe(1);
    const rel = s.repo.db.scalar<string>('SELECT rel_path FROM stored_files WHERE id = ?', [item.file_id])!;
    expect(rel.startsWith('06_Task_Evidence/Week_01/2026-12-15/')).toBe(true);
    expect(existsSync(abs(rel))).toBe(true);
    expect(ev.narrationCheck(item.id)).toEqual([]);
    // a narration naming a tool never mentioned in that day's records is flagged for review
    ev.update(item.id, { narration: 'This screenshot shows the navigation bar I deployed with Kubernetes.' });
    expect(ev.narrationCheck(item.id).join(' ')).toMatch(/Kubernetes/);
    // the same bytes again are detected as a duplicate, never silently overwritten
    const again = await ev.add('navbar_copy.png', PNG, { related_date: '2026-12-15' });
    expect(again.duplicateOf).not.toBeNull();
  });

  it('requires a narrative before a workplace event is confirmed and exports a formal report', async () => {
    const ev = new EvidenceService(s.repo, s.ws);
    const e = ev.saveEvent({ title: 'Development team orientation', event_date: '2026-12-14', category: 'Meeting/Orientation' });
    expect(() => ev.confirmEvent(e.id)).toThrow(/narrative/);
    ev.saveEvent({ ...e, narrative: 'I attended the orientation of the development team, where the team lead explained the branching workflow and our coding standards.' });
    ev.confirmEvent(e.id);
    await ev.addEventImage(e.id, 'orientation.png', PNG, 'Orientation session with the development team');
    const res = await ev.exportWorkplaceReport('2026-12-01', '2026-12-31', 'December 2026');
    expect(res.files.length).toBeGreaterThan(0);
    for (const f of res.files) {
      expect(f.relPath.startsWith('07_Workplace_Evidence/')).toBe(true);
      expect(existsSync(abs(f.relPath))).toBe(true);
    }
  });
});

describe('Backup and restore', () => {
  it('writes a verified database backup and previews it without changing anything', async () => {
    const b = new BackupService(s.repo, s.ws, platform, 'ojt_autogen_DEMO.sqlite');
    const { relPath, verified } = await b.backupDatabase('manual');
    expect(verified).toBe(true);
    expect(existsSync(abs(relPath))).toBe(true);
    const bytes = await platform.ws.read(s.ws.root()!, relPath);
    const p = await b.preview(bytes);
    expect(p.ok).toBe(true);
    expect(p.kind).toBe('database');
    expect(p.counts.attendance_records).toBe(5);
    expect(p.demo).toBe(true);
    expect(b.history()[0].verified).toBe(1);
  });

  it('workspace ZIP restore never overwrites existing files', async () => {
    const b = new BackupService(s.repo, s.ws, platform, 'ojt_autogen_DEMO.sqlite');
    const { relPath, files } = await b.backupWorkspaceZip();
    expect(files).toBeGreaterThan(10);
    const zip = await platform.ws.read(s.ws.root()!, relPath);
    expect((await b.preview(zip)).kind).toBe('workspace_zip');
    // into the existing workspace: everything is a conflict, nothing written
    const dry = await b.restoreWorkspaceFiles(zip, dir, 'Workspace_DEMO', { dryRun: true });
    expect(dry.conflicts.length).toBe(files);
    // into a new folder: everything restored
    const fresh = await b.restoreWorkspaceFiles(zip, dir, 'Restored');
    expect(fresh.restored).toBe(files);
    expect(fresh.conflicts).toHaveLength(0);
  });

  it('refuses an unreadable backup', async () => {
    const b = new BackupService(s.repo, s.ws, platform, 'ojt_autogen_DEMO.sqlite');
    await expect(b.restoreDatabase(new TextEncoder().encode('not a database'), true)).rejects.toThrow();
    await expect(b.restoreDatabase(new Uint8Array(), false)).rejects.toThrow(/confirmation/);
  });
});

describe('Reminder scheduler', () => {
  const make = () => {
    const weekly = new WeeklyService(s.repo, s.ws);
    return new ReminderScheduler(s.repo, platform, weekly, new EvidenceService(s.repo, s.ws));
  };
  const delivered = (d: Awaited<ReturnType<ReminderScheduler['tick']>>) => d.filter((x) => x.action === 'deliver').map((x) => x.candidate.dedupKey);
  const reasonFor = (d: Awaited<ReturnType<ReminderScheduler['tick']>>, key: string) => d.find((x) => x.candidate.dedupKey === key)?.reason;

  it('delivers the weekly closing reminder once (in-app + desktop) and deduplicates', async () => {
    setClock('2026-12-18T10:30:00.000Z'); // Fri 18:30 Manila
    const r = make();
    const before = platform.sentNotifications.length;
    const d1 = await r.tick();
    expect(delivered(d1)).toContain('weekly_closing:1');
    expect(reasonFor(d1, 'daily_log:2026-12-18')).toBe('already_complete');
    expect(platform.sentNotifications.length).toBeGreaterThan(before);
    expect(platform.sentNotifications.at(-1)!.body).not.toMatch(/contact form|React/); // generic, no activity details
    expect(r.inbox().map((n) => n.dedup_key)).toContain('weekly_closing:1');
    const d2 = await r.tick();
    expect(delivered(d2)).not.toContain('weekly_closing:1');
    expect(reasonFor(d2, 'weekly_closing:1')).toBe('duplicate');
  });

  it('snooze hides a reminder and shows it once more after the snooze ends; dismiss removes it', async () => {
    const r = make();
    const n = r.inbox().find((x) => x.dedup_key === 'weekly_closing:1')!;
    r.snooze(n, '30m');
    expect(r.inbox().some((x) => x.dedup_key === 'weekly_closing:1')).toBe(false);
    expect(reasonFor(await r.tick(), 'weekly_closing:1')).toMatch(/^snoozed_until/);
    setClock('2026-12-18T11:05:00.000Z');
    expect(delivered(await r.tick())).toContain('weekly_closing:1');
    expect(reasonFor(await r.tick(), 'weekly_closing:1')).toBe('duplicate');
    r.dismiss(r.inbox().find((x) => x.dedup_key === 'weekly_closing:1')!);
    expect(r.inbox().some((x) => x.dedup_key === 'weekly_closing:1')).toBe(false);
  });

  it('respects quiet hours and never nags on holidays', async () => {
    const r = make();
    setClock('2026-12-21T14:00:00.000Z'); // Mon 22:00 Manila, log not done
    expect(reasonFor(await r.tick(), 'daily_log:2026-12-21')).toBe('quiet_hours');
    setClock('2026-12-21T10:00:00.000Z'); // Mon 18:00 Manila
    expect(delivered(await r.tick())).toContain('daily_log:2026-12-21');
    setClock('2026-12-25T10:00:00.000Z'); // Christmas Day
    expect(reasonFor(await r.tick(), 'daily_log:2026-12-25')).toBe('blocked_non_working_day');
  });

  it('queues no email unless consented and configured', async () => {
    const r = make();
    expect(() => r.saveEmail({ enabled: true, recipient: 'me@example.com' })).toThrow(/consent/);
    expect(r.emailConfigured()).toBe(false);
    expect(s.repo.db.scalar<number>('SELECT COUNT(*) FROM notification_queue')).toBe(0);
  });
});
