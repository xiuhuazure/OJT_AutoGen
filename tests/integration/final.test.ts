/**
 * Final compilation (V4 Part C) on the seeded Week 1 DEMO DATA: Narrative
 * Report, portfolio privacy gate, defense PPTX, final audit, and packages.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { createNodePlatform } from '../../devbridge/nodePlatform';
import { openServices, type AppServices } from '@/services/app/services';
import { seedDemo } from '@/services/demo/seed';
import { setPdfEngine } from '@/services/documents/render/pdf';
import { nodePdfEngine } from '../helpers/pdfNode';
import { WeeklyService } from '@/services/weekly/weekly';
import { EvidenceService } from '@/services/evidence/evidence';
import { NarrativeReportService, SECTIONS } from '@/services/final/narrative';
import { FinalAuditService } from '@/services/final/audit';
import { loadSources } from '@/services/final/sources';

const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));

let dir: string;
let s: AppServices;
let final: FinalAuditService;

beforeAll(async () => {
  setPdfEngine(await nodePdfEngine());
  dir = mkdtempSync(path.join(tmpdir(), 'ojt-final-'));
  s = await openServices(createNodePlatform(path.join(dir, 'appdata')), 'demo', { debounceMs: 0 });
  await s.ws.create(dir, 'Workspace_DEMO');
  await seedDemo(s);
  await new WeeklyService(s.repo, s.ws).exportWeek(1);
  final = new FinalAuditService(s.repo, s.ws);
});

afterAll(() => {
  if (process.env.KEEP_QA === '1') console.log('QA_DIR=' + dir);
  else rmSync(dir, { recursive: true, force: true });
});

const abs = (rel: string) => path.join(s.ws.root()!, ...rel.split('/'));
const docxText = async (rel: string) => (await (await JSZip.loadAsync(readFileSync(abs(rel)))).file('word/document.xml')!.async('string')).replace(/<[^>]+>/g, ' ');

describe('Practicum sources', () => {
  it('only uses confirmed records', () => {
    const src = loadSources(s.repo);
    expect(src.confirmedDays).toBe(5);
    expect(src.approvedHours).toBe(40);
    expect(src.tools.map((t) => t.name)).toEqual(expect.arrayContaining(['React', 'Tailwind CSS', 'Git']));
    expect(src.challenges.length).toBeGreaterThan(0);
  });
});

describe('Narrative Report', () => {
  it('drafts generated sections from records and never invents company or personal sections', async () => {
    const n = final.narrative;
    await n.generate();
    const secs = n.sections();
    for (const d of SECTIONS) {
      const sec = secs.find((x) => x.section_key === d.key)!;
      if (d.kind === 'company' || d.kind === 'student') expect(sec.content).toBe('');
    }
    expect(n.section('1.1').content).toMatch(/Lean Tech Labs/);
    expect(n.section('1.1').content).toMatch(/40\.0 approved hours/);
    expect(n.section('3.2').content.length).toBeGreaterThan(50);
    expect(n.section('6.1').content).toMatch(/Situation:/);
    expect(n.section('6.1').content).toMatch(/Action:/);
    // review flags missing student/company input
    expect(n.review().some((f) => f.key === '2.1' && /company/i.test(f.message))).toBe(true);
  });

  it('keeps student edits when regenerating', async () => {
    const n = final.narrative;
    n.save('3.1', 'I worked as an OJT Trainee on the website team, mainly on front-end tasks.');
    n.save('7.1', 'I became more patient when debugging.');
    const r = await n.generate();
    expect(r.skipped).toContain('3.1');
    expect(n.section('3.1').content).toMatch(/website team/);
    expect(n.section('7.1').content_source).toBe('student');
  });

  it('exports DOCX and PDF with title page, TOC, chapters, tools table, and appendix index', async () => {
    const res = await final.narrative.export();
    expect(res.files.map((f) => f.format).sort()).toEqual(['docx', 'pdf']);
    const docx = res.files.find((f) => f.format === 'docx')!.relPath;
    expect(docx.startsWith('08_Narrative_Report/Exports/OJT_Narrative_Report_v001')).toBe(true);
    const text = await docxText(docx);
    for (const h of ['ON-THE-JOB TRAINING NARRATIVE REPORT', 'APPROVAL SHEET', 'TABLE OF CONTENTS', 'TRAINING SUMMARY', 'CHAPTER 1: INTRODUCTION', 'CHAPTER 4: TOOLS', 'CHAPTER 8: CONCLUSION', 'APPENDICES', 'Tool/Technology'])
      expect(text).toContain(h);
    const xml = await (await JSZip.loadAsync(readFileSync(abs(docx)))).file('word/document.xml')!.async('string');
    expect(xml).toMatch(/TOC \\h \\o/); // Word TOC field
    expect(readFileSync(abs(res.files.find((f) => f.format === 'pdf')!.relPath)).subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('Portfolio', () => {
  it('requires a privacy review of the current selection and copies only approved evidence', async () => {
    const ev = new EvidenceService(s.repo, s.ws);
    const ok = (await ev.add('navbar.png', PNG, { title: 'Navigation bar', caption: 'Responsive navigation bar', narration: 'The navigation bar I fixed using React and Tailwind CSS.', related_date: '2026-12-15' })).item;
    const secret = (await ev.add('admin.png', Uint8Array.from([...PNG, 0]), { title: 'Admin panel', related_date: '2026-12-16', confidentiality: 'confidential' })).item;
    final.portfolio.select(ok.id, true);
    expect(() => final.portfolio.select(secret.id, true)).toThrow(/Confidential/);
    await expect(final.portfolio.export()).rejects.toThrow(/privacy/);
    final.portfolio.confirmPrivacyReview();
    const res = await final.portfolio.export();
    expect(res.copied).toBeGreaterThan(0);
    expect(existsSync(abs(`${res.folder}/04_Technical_Task_Evidence/Screenshots/2026-12-15_navbar.png`))).toBe(true);
    expect(existsSync(abs(`${res.folder}/03_Weekly_Training_Records`))).toBe(true);
    // changing the selection invalidates the review
    final.portfolio.select(ok.id, false);
    expect(final.portfolio.privacyReviewCurrent()).toBe(false);
    final.portfolio.select(ok.id, true);
    final.portfolio.confirmPrivacyReview();
  });
});

describe('Defense presentation', () => {
  it('builds a 15-slide outline with placeholders where records are missing, and exports PPTX + notes', async () => {
    const slides = final.defense.generate();
    expect(slides).toHaveLength(15);
    expect(slides.find((x) => x.title === 'Host Company Profile')!.bullets[0]).toMatch(/^\[Add/);
    expect(slides.find((x) => x.title === 'Tools and Technologies Used')!.bullets.join(' ')).toMatch(/React/);
    expect(final.defense.check().length).toBeGreaterThan(0);
    const q = final.defense.panelQuestions();
    expect(q.some((x) => /hardest problem/.test(x.question))).toBe(true);
    const res = await final.defense.export();
    const pptx = res.files.find((f) => f.format === 'pptx')!;
    const zip = await JSZip.loadAsync(readFileSync(abs(pptx.relPath)));
    expect(Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))).toHaveLength(15);
    expect(existsSync(abs('11_Final_Defense/Speaker_Notes/Speaker_Notes_and_Panel_Questions_v001.txt'))).toBe(true);
  });
});

describe('Final audit and package', () => {
  it('reports what is missing and refuses a final package', async () => {
    const a = final.run();
    const item = (k: string) => a.items.find((i) => i.key === k)!;
    expect(a.ready).toBe(false);
    expect(item('hours').state).toBe('missing');
    expect(item('hours').detail).toMatch(/460\.0 remaining/);
    expect(item('journals').state).toBe('ok');
    expect(item('part_a').state).toBe('missing');
    expect(item('company_evaluation').state).toBe('missing');
    expect(item('backup').state).toBe('missing');
    await expect(final.buildPackage('final')).rejects.toThrow(/final package needs/);
  });

  it('allows Not Applicable only with a reason', () => {
    expect(() => final.setNotApplicable('supervisor', ' ')).toThrow();
    final.setNotApplicable('supervisor', 'School collects supervisor signatures on paper at the end');
    expect(final.run().items.find((i) => i.key === 'supervisor')!.state).toBe('na');
    final.setNotApplicable('supervisor', null);
  });

  it('builds a clearly labelled draft package with a manifest and the generated documents', async () => {
    const r = await final.buildPackage('draft');
    expect(r.relPath).toBe('12_Final_Submission_Packages/Drafts/OJT_DRAFT_Submission_Package_v001.zip');
    const zip = await JSZip.loadAsync(readFileSync(abs(r.relPath)));
    const names = Object.keys(zip.files);
    expect(names).toContain('Export_Manifest.json');
    expect(names).toContain('Final_Audit.json');
    expect(names.some((n) => n.startsWith('01_Narrative_Report/') && n.endsWith('.pdf'))).toBe(true);
    expect(names.some((n) => n.startsWith('02_DTR/Weekly/') && n.endsWith('.xlsx'))).toBe(true);
    expect(names.some((n) => n.startsWith('08_Final_Defense/') && n.endsWith('.pptx'))).toBe(true);
    expect(names.some((n) => n.includes('admin.png'))).toBe(false);
    const manifest = JSON.parse(await zip.file('Export_Manifest.json')!.async('string'));
    expect(manifest.package).toMatch(/DRAFT/);
    expect(manifest.demo_data).toBe(true);
    expect(await zip.file('README.txt')!.async('string')).toMatch(/DEMO DATA/);
  });
});
