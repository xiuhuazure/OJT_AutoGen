/**
 * Week 1 acceptance scenario (V4 §10.2) against REAL files on disk:
 * workspace creation, daily confirmation snapshots, DTR totals, journal/digest/
 * accomplishment/DTR exports in the right folders, impact detection, restart.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { createNodePlatform } from '../../devbridge/nodePlatform';
import { openServices, type AppServices } from '@/services/app/services';
import { seedDemo } from '@/services/demo/seed';
import { WeeklyService } from '@/services/weekly/weekly';
import { buildContext } from '@/services/app/context';
import { hoursSummary } from '@/services/schedule/engine';
import { setPdfEngine } from '@/services/documents/render/pdf';
import { nodePdfEngine } from '../helpers/pdfNode';
import { checkNarrative, isLabelStyle } from '@/services/narrative/quality';
import { DTR_CERTIFICATION } from '@/services/documents/builders/weekly';

let dir: string;
let s: AppServices;
let weekly: WeeklyService;

beforeAll(async () => {
  setPdfEngine(await nodePdfEngine());
  dir = mkdtempSync(path.join(tmpdir(), 'ojt-week1-'));
  const platform = createNodePlatform(path.join(dir, 'appdata'));
  s = await openServices(platform, 'demo', { debounceMs: 0 });
  await s.ws.create(dir, 'OJT_AutoGen_Lean_Tech_Labs_2026_DEMO');
  await seedDemo(s);
  weekly = new WeeklyService(s.repo, s.ws);
});

afterAll(() => {
  if (process.env.KEEP_QA === '1') console.log('QA_DIR=' + dir);
  else rmSync(dir, { recursive: true, force: true });
});

const root = () => s.ws.root()!;

describe('Week 1 acceptance', () => {
  it('computes 40.0 of 500 hours, 460.0 remaining, 8%', () => {
    const h = hoursSummary(buildContext(s.repo));
    expect(h.approvedHours).toBe(40);
    expect(h.remainingHours).toBe(460);
    expect(h.percent).toBe(8);
    const data = weekly.data(1);
    expect(data.start).toBe('2026-12-14');
    expect(data.end).toBe('2026-12-18');
    expect(data.days).toHaveLength(5);
    expect(data.days.every((d) => d.hours === 8 && d.confirmed)).toBe(true);
    expect(data.totalHours).toBe(40);
  });

  it('writes a confirmed snapshot for every day', () => {
    for (const d of ['2026-12-14', '2026-12-18']) {
      expect(existsSync(path.join(root(), '02_Daily_Records/2026/Week_01', d, 'Daily_Record_v001.json'))).toBe(true);
      expect(existsSync(path.join(root(), '02_Daily_Records/2026/Week_01', d, 'Original_Notes_v001.txt'))).toBe(true);
    }
  });

  it('daily narratives are first-person prose, not label lists', () => {
    for (const l of s.repo.dailyLogsRange('2026-12-14', '2026-12-18')) {
      expect(l.approved_narrative).toMatch(/\bI\b/);
      expect(isLabelStyle(l.approved_narrative)).toBe(false);
      expect(checkNarrative(l.approved_narrative).some((f) => f.code === 'bullets')).toBe(false);
    }
  });

  it('exports all Week 1 documents into the correct folders', async () => {
    const res = await weekly.exportWeek(1);
    const rel = (k: keyof typeof res) => res[k]!.files.map((f) => f.relPath);
    expect(rel('journal')).toEqual([
      '04_Weekly_Training_Journals/Week_01/Week_01_Weekly_Training_Journal_2026-12-14_to_2026-12-18_v001.docx',
      '04_Weekly_Training_Journals/Week_01/Week_01_Weekly_Training_Journal_2026-12-14_to_2026-12-18_v001.pdf',
    ]);
    expect(rel('dtr')).toContain('03_DTR/Weekly/Week_01_DTR_2026-12-14_to_2026-12-18_v001.xlsx');
    expect(rel('accomplishment')[0]).toMatch(/^05_Weekly_Accomplishment_Reports\/Week_01\//);
    for (const k of ['journal', 'digest', 'dtr', 'accomplishment'] as const) for (const f of res[k]!.files) expect(existsSync(path.join(root(), f.relPath))).toBe(true);
  });

  it('journal DOCX contains the template structure', async () => {
    const docx = readFileSync(path.join(root(), '04_Weekly_Training_Journals/Week_01/Week_01_Weekly_Training_Journal_2026-12-14_to_2026-12-18_v001.docx'));
    const xml = await (await JSZip.loadAsync(docx)).file('word/document.xml')!.async('string');
    const text = xml.replace(/<[^>]+>/g, '');
    for (const h of ['WEEKLY TRAINING JOURNAL', 'ON-THE-JOB TRAINING/PRACTICUM', 'Name of Student', 'Mikael Vladimir M. Neri', 'I. DAILY TRAINING RECORD', 'DAY 1 – December 14, 2026', 'DAY 5 – December 18, 2026',
      'II. WEEKLY SUMMARY AND REFLECTION', 'Summary of Activities', 'Technical Competencies Developed', 'Professional Development', 'Challenges and Areas for Improvement', 'Plans and Objectives for the Following Week', 'SUMMARY', 'Prepared by:', 'Reviewed by:']) {
      expect(text).toContain(h);
    }
    for (const f of ['Assigned Task / Activity', 'Description of Activities Performed', 'Tools, Technologies, and Resources Used', 'Output / Accomplishment', 'Problems Encountered and Actions Taken', 'Knowledge and Skills Acquired']) {
      expect(text.split(f).length - 1).toBe(5);
    }
    expect(text).not.toMatch(/Task:|Tools:/);
  });

  it('DTR has the exact columns, totals and certification', async () => {
    const docx = readFileSync(path.join(root(), '03_DTR/Weekly/Week_01_DTR_2026-12-14_to_2026-12-18_v001.docx'));
    const text = (await (await JSZip.loadAsync(docx)).file('word/document.xml')!.async('string')).replace(/<[^>]+>/g, '|');
    const cols = ['Date', 'Day', 'Time In', 'Time Out', 'Break', 'Hours Rendered', 'Tasks / Key Activities', 'Supervisor Initials'];
    let last = -1;
    for (const c of cols) {
      const i = text.indexOf(`|${c}|`, last + 1);
      expect(i).toBeGreaterThan(last);
      last = i;
    }
    expect(text).toContain('40.0 / 500.0');
    expect(text).toContain(DTR_CERTIFICATION);
  });

  it('detects impacted documents after a confirmed day is edited', async () => {
    expect(weekly.impactedWeeks()).toEqual([]);
    s.daily.editNarrative('2026-12-16', `${s.repo.dailyLog('2026-12-16')!.approved_narrative} I also checked the form on a phone.`, s.repo.dailyLog('2026-12-16')!.approved_reflection);
    await s.daily.confirm('2026-12-16');
    expect(weekly.impactedWeeks()).toEqual([1]);
    const res = await weekly.exportWeek(1, ['journal']);
    expect(res.journal!.version).toBe(2); // never overwrites v001
    expect(existsSync(path.join(root(), '04_Weekly_Training_Journals/Week_01/Week_01_Weekly_Training_Journal_2026-12-14_to_2026-12-18_v001.pdf'))).toBe(true);
  });

  it('survives a restart: data and files remain', async () => {
    await s.db.flush();
    const again = await openServices(createNodePlatform(path.join(dir, 'appdata')), 'demo', { debounceMs: 0 });
    expect(again.repo.allAttendance()).toHaveLength(5);
    expect(again.ws.root()).toBe(root());
    const rec = await again.ws.reconcile();
    expect(rec.missing).toEqual([]);
    expect(rec.changed).toEqual([]);
  });
});

describe('weekly closing and sign-off', () => {
  it('closes the week in one action and tracks sign-off states allowed by the schema', async () => {
    const r = await weekly.closeWeek(1);
    expect(r.ok).toBe(true);
    expect(s.repo.weeklyPeriod(1)!.workflow_status).toBe('student_review');
    weekly.setSignoff(1, 'submitted_at', true);
    expect(s.repo.weeklyPeriod(1)!.workflow_status).toBe('ready_for_supervisor');
    weekly.setSignoff(1, 'supervisor_signed_at', true);
    expect(s.repo.weeklyPeriod(1)!.workflow_status).toBe('signed');
    weekly.setSignoff(1, 'supervisor_signed_at', false);
    weekly.setSignoff(1, 'submitted_at', false);
    expect(s.repo.weeklyPeriod(1)!.workflow_status).toBe('student_review');
  });

  it('renders a weekly document preview without writing files', async () => {
    const before = s.repo.documentVersions().length;
    const pdf = await weekly.preview(1, 'dtr');
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
    expect(s.repo.documentVersions().length).toBe(before);
  });
});
