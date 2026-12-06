/**
 * OJT Narrative Report (V4 §6.2): preliminary pages, Chapters 1–8 and
 * appendices A–I. Drafts are composed only from confirmed records; sections
 * about the company (verify against official material) and personal reflection
 * (the student's own words) are never invented: they start empty with guided
 * questions. Student edits are never overwritten by regeneration.
 */
import type { Repo } from '@/services/db/repo';
import { nowIso } from '@/services/db/sqlite';
import type { WorkspaceService } from '@/services/filesystem/workspace';
import type { AIService } from '@/services/ai/provider';
import { DocumentExporter, type ExportResult } from '@/services/documents/exporter';
import type { AcademicDocument, Block } from '@/services/documents/model';
import { infoTable } from '@/services/documents/model';
import { headerLines, supervisorRole, type DocContext } from '@/services/documents/builders/weekly';
import { formatLong, formatRange } from '@/services/time/dates';
import { formatHours } from '@/services/time/hours';
import { looksPastTenseVerb, splitSentences, ensurePeriod, joinList, splitParagraphs, overlapRatio, wordCount, decapitalize, stripTrailingPeriod } from '@/services/narrative/text';
import { GENERIC_FILLER, unsupportedTerms } from '@/services/narrative/quality';
import { properNounSet } from '@/services/narrative/lexicon';
import { fnv1a } from '@/services/weekly/weekData';
import { categoryLabel, loadSources, sourcesText, type PracticumSources } from './sources';
import { imageSize } from '@/services/documents/render/image';

export type SectionKind = 'generated' | 'student' | 'company' | 'computed';

export interface SectionDef {
  key: string;
  chapter: string; // 'prelim' | '1'..'8'
  title: string;
  kind: SectionKind;
  required: boolean;
  /** guided questions shown to the student (never auto-answered) */
  questions?: string[];
  /** short instruction for the optional AI polish of generated sections */
  instruction?: string;
}

export const CHAPTER_TITLES: Record<string, string> = {
  '1': 'CHAPTER 1: INTRODUCTION',
  '2': 'CHAPTER 2: COMPANY PROFILE AND BACKGROUND',
  '3': 'CHAPTER 3: JOB DESCRIPTION AND ASSIGNED TASKS',
  '4': 'CHAPTER 4: TOOLS, SOFTWARE, OR TECHNOLOGIES USED',
  '5': 'CHAPTER 5: TECHNICAL SKILLS GAINED',
  '6': 'CHAPTER 6: CHALLENGES FACED AND HOW THEY WERE ADDRESSED',
  '7': 'CHAPTER 7: PERSONAL AND PROFESSIONAL REFLECTIONS',
  '8': 'CHAPTER 8: CONCLUSION AND RECOMMENDATIONS',
};

const COMPANY_Q = 'Use official company material (website, brochure, orientation slides, HR) and have it verified. Do not guess.';

export const SECTIONS: SectionDef[] = [
  { key: 'acknowledgement', chapter: 'prelim', title: 'ACKNOWLEDGEMENT', kind: 'student', required: true, questions: ['Whom do you want to thank (supervisor, mentors, coordinator, family)?', 'What specifically did each person help you with?'] },
  { key: 'training_summary', chapter: 'prelim', title: 'TRAINING SUMMARY', kind: 'computed', required: true },
  { key: '1.1', chapter: '1', title: '1.1 Background of the OJT', kind: 'generated', required: true, instruction: 'Write the background of the OJT in first person, past tense, using only the placement facts.' },
  { key: '1.2', chapter: '1', title: '1.2 Objectives of the OJT', kind: 'student', required: true, questions: ['What were your objectives for this OJT (from your syllabus, training plan, or your own goals)?'] },
  { key: '1.3', chapter: '1', title: '1.3 Scope of the Report', kind: 'generated', required: true },
  { key: '1.4', chapter: '1', title: '1.4 Why I Chose This Company', kind: 'student', required: false, questions: ['Why did you apply to or choose this company? (Optional)'] },
  { key: '2.1', chapter: '2', title: '2.1 Company Overview', kind: 'company', required: true, questions: ['What does the company do, and who does it serve?', COMPANY_Q] },
  { key: '2.2', chapter: '2', title: '2.2 Brief History', kind: 'company', required: true, questions: ['When and how was the company founded? Only include verified facts.', COMPANY_Q] },
  { key: '2.3', chapter: '2', title: '2.3 Vision, Mission, and Core Values', kind: 'company', required: true, questions: ['Copy the official vision, mission, and core values exactly as published by the company.'] },
  { key: '2.4', chapter: '2', title: '2.4 Products and Services', kind: 'company', required: true, questions: ['What products or services does the company offer?', COMPANY_Q] },
  { key: '2.5', chapter: '2', title: '2.5 Organizational Structure', kind: 'company', required: true, questions: ['Describe the organizational structure (or attach the official chart). Do not invent positions or names.'] },
  { key: '2.6', chapter: '2', title: '2.6 Profile of the Assigned Department', kind: 'company', required: true, questions: ['What does your assigned department or team do? How many members does it have, and what are their roles?'] },
  { key: '3.1', chapter: '3', title: '3.1 Position and Job Description', kind: 'generated', required: true, instruction: 'Describe the position and job description in first person using only the placement facts and recorded task categories.' },
  { key: '3.2', chapter: '3', title: '3.2 Summary of Assigned Tasks', kind: 'generated', required: true, instruction: 'Summarize the assigned tasks grouped by category, first person, past tense, showing how responsibilities developed.' },
  { key: '3.3', chapter: '3', title: '3.3 Highlight Project / Major Case Study', kind: 'generated', required: true, questions: ['Which task or project best represents your OJT? Confirm the context, your actual role, the actions you took, the confirmed result, and the lesson you learned.'], instruction: 'Write the highlight project as context, my role, actions, confirmed result, and lesson, using only the records.' },
  { key: '3.4', chapter: '3', title: '3.4 Weekly Timeline', kind: 'computed', required: false },
  { key: '4.1', chapter: '4', title: 'Tools and Technologies', kind: 'generated', required: true },
  { key: '5.1', chapter: '5', title: '5.1 Technical/Hard Skills', kind: 'generated', required: true, instruction: 'Describe technical skills gained, each tied to the recorded task where it was practiced.' },
  { key: '5.2', chapter: '5', title: '5.2 Soft/Professional Skills', kind: 'generated', required: true, instruction: 'Describe soft/professional skills with the recorded examples only.' },
  { key: '5.3', chapter: '5', title: '5.3 Trainings and Seminars Attended', kind: 'generated', required: false },
  { key: '6.1', chapter: '6', title: 'Significant Challenges (Situation, Task, Action, Result)', kind: 'generated', required: true },
  { key: '7.1', chapter: '7', title: '7.1 Personal Growth', kind: 'student', required: true, questions: ['How did you change personally during the OJT? Give a real example.'] },
  { key: '7.2', chapter: '7', title: '7.2 Professional Growth', kind: 'student', required: true, questions: ['What professional habits did you develop (communication, time management, accountability)? When did you notice it?'] },
  { key: '7.3', chapter: '7', title: '7.3 Theory Versus Practice', kind: 'student', required: true, questions: ['Which lessons from school did you apply? What was different in a real workplace?'] },
  { key: '7.4', chapter: '7', title: '7.4 Most Memorable Experience', kind: 'student', required: true, questions: ['What was your most memorable experience, and why?'] },
  { key: '7.5', chapter: '7', title: '7.5 Career Direction', kind: 'student', required: true, questions: ['Did the OJT affect your career plans? How? (Only what is true for you.)'] },
  { key: '8.1', chapter: '8', title: '8.1 Conclusion', kind: 'generated', required: true, instruction: 'Write the conclusion relating the recorded experiences to the stated objectives. Do not add achievements.' },
  { key: '8.2', chapter: '8', title: '8.2 Recommendations', kind: 'student', required: true, questions: ['What do you recommend to the host company?', 'To your school/department?', 'To future OJT students?'] },
];

export const APPENDICES: Array<{ letter: string; title: string; source: string }> = [
  { letter: 'A', title: 'MOA / Endorsement and Acceptance Letters', source: 'part_a' },
  { letter: 'B', title: 'Signed Daily Time Record', source: 'dtr' },
  { letter: 'C', title: 'Weekly Journals / Accomplishment Reports', source: 'weekly' },
  { letter: 'D', title: 'Screenshots, Code Samples, and Sample Outputs', source: 'task_evidence' },
  { letter: 'E', title: 'Workplace Participation Photos', source: 'workplace' },
  { letter: 'F', title: 'Training/Seminar Certificates', source: 'certificates' },
  { letter: 'G', title: "Supervisor's Evaluation Form", source: 'company_evaluation' },
  { letter: 'H', title: 'Certificate of Completion', source: 'certificate_of_completion' },
  { letter: 'I', title: 'Curriculum Vitae / Resume', source: 'cv' },
];

export interface NarrativeSection {
  section_key: string;
  title: string;
  content: string;
  content_source: 'empty' | 'generated' | 'student' | 'edited';
  requires_student_input: boolean;
  status: 'draft' | 'reviewed' | 'approved';
  updated_at: string;
}

export interface SectionFlag {
  key: string;
  severity: 'warning' | 'info';
  message: string;
}

const pn = () => properNounSet();
const lc = (s: string) => decapitalize(stripTrailingPeriod(s.trim()), pn());
/** A task title as a verb phrase: "Fixed the navbar" stays, "The contact form" becomes "worked on the contact form". */
export const asAction = (title: string) => {
  const t = lc(title.replace(/^(work(ed|ing)? on)\s+/i, ''));
  return looksPastTenseVerb(t.split(/\s+/)[0] ?? '') ? t : `worked on ${t}`;
};

export class NarrativeReportService {
  readonly exporter: DocumentExporter;
  constructor(private repo: Repo, private ws: WorkspaceService, private ai?: AIService) {
    this.exporter = new DocumentExporter(repo, ws);
  }

  sections(): NarrativeSection[] {
    const rows = new Map(this.repo.db.all<any>('SELECT * FROM narrative_sections').map((r) => [r.section_key, { ...r, requires_student_input: !!r.requires_student_input }]));
    return SECTIONS.map(
      (d) =>
        rows.get(d.key) ?? {
          section_key: d.key, title: d.title, content: '', content_source: 'empty', requires_student_input: d.kind === 'student' || d.kind === 'company', status: 'draft', updated_at: '',
        },
    );
  }

  section(key: string): NarrativeSection {
    const s = this.sections().find((x) => x.section_key === key);
    if (!s) throw new Error(`Unknown section ${key}`);
    return s;
  }

  private upsert(key: string, content: string, source: NarrativeSection['content_source'], status: NarrativeSection['status'] = 'draft'): void {
    const def = SECTIONS.find((d) => d.key === key)!;
    this.repo.db.run(
      `INSERT INTO narrative_sections (section_key, title, content, content_source, requires_student_input, status, updated_at) VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(section_key) DO UPDATE SET content=excluded.content, content_source=excluded.content_source, status=excluded.status, updated_at=excluded.updated_at`,
      [key, def.title, content, source, def.kind === 'student' || def.kind === 'company' ? 1 : 0, status, nowIso()],
    );
  }

  /** Student writes or edits a section. Editing an approved section returns it to draft. */
  save(key: string, content: string): void {
    const def = SECTIONS.find((d) => d.key === key);
    if (!def) throw new Error(`Unknown section ${key}`);
    const cur = this.section(key);
    const source = def.kind === 'generated' && cur.content_source !== 'student' ? 'edited' : 'student';
    this.upsert(key, content.trim(), content.trim() ? source : 'empty');
    this.repo.audit('narrative_section_saved', 'narrative_section', key);
  }

  setStatus(key: string, status: NarrativeSection['status']): void {
    const s = this.section(key);
    if (status !== 'draft' && !s.content.trim() && SECTIONS.find((d) => d.key === key)?.kind !== 'computed') throw new Error('Write the section before marking it reviewed or approved.');
    this.upsert(key, s.content, s.content_source === 'empty' && SECTIONS.find((d) => d.key === key)?.kind === 'computed' ? 'generated' : s.content_source, status);
    this.repo.audit('narrative_section_status', 'narrative_section', key, { status });
  }

  /**
   * Compose drafts for generated sections from confirmed records. Sections the
   * student wrote or edited are left untouched unless listed in `force`.
   */
  async generate(opts: { force?: string[]; useAI?: boolean } = {}): Promise<{ generated: string[]; skipped: string[] }> {
    const src = loadSources(this.repo);
    const drafts = composeSections(this.repo, src);
    const generated: string[] = [];
    const skipped: string[] = [];
    const aiReady = !!(opts.useAI && this.ai && (await this.ai.status()).ready);
    const sourceText = aiReady ? sourcesText(src, this.repo) : '';
    for (const def of SECTIONS) {
      if (def.kind !== 'generated') continue;
      const cur = this.section(def.key);
      const editedByStudent = cur.content_source === 'student' || cur.content_source === 'edited';
      if (editedByStudent && !opts.force?.includes(def.key)) {
        skipped.push(def.key);
        continue;
      }
      let text = drafts[def.key] ?? '';
      if (aiReady && def.instruction && text) {
        try {
          const r = await this.ai!.section(`${def.instruction} Improve this draft's flow without adding facts:\n"""${text}"""`, sourceText);
          if (r.text.trim()) text = r.text.trim();
        } catch {
          /* keep the offline draft */
        }
      }
      this.upsert(def.key, text, text ? 'generated' : 'empty');
      generated.push(def.key);
    }
    this.repo.setSetting('narrative_report_fingerprint', this.fingerprint(src));
    this.repo.audit('narrative_report_generated', 'narrative_report', 'final', { generated, skipped, ai: !!aiReady });
    return { generated, skipped };
  }

  fingerprint(src = loadSources(this.repo)): string {
    return fnv1a(JSON.stringify([src.approvedHours, src.activities.map((a) => [a.id, a.title, a.problem, a.solution, a.learning, a.status]), src.tools.map((t) => t.name)]));
  }

  /** Source records changed after the drafts were generated. */
  stale(): boolean {
    const fp = this.repo.getSetting<string | null>('narrative_report_fingerprint', null);
    return !!fp && fp !== this.fingerprint();
  }

  /** Advisory writing review (V4 §6.2): generic/repetitive language, unsupported claims, tense, missing input. */
  review(): SectionFlag[] {
    const flags: SectionFlag[] = [];
    const src = loadSources(this.repo);
    const source = sourcesText(src, this.repo);
    const secs = this.sections();
    for (const s of secs) {
      const def = SECTIONS.find((d) => d.key === s.section_key)!;
      const t = s.content.trim();
      if (!t) {
        if (def.required && def.kind !== 'computed') flags.push({ key: s.section_key, severity: 'warning', message: def.kind === 'company' ? 'Needs verified company information.' : def.kind === 'student' ? 'Needs your own answer.' : 'Not drafted yet.' });
        continue;
      }
      const lower = t.toLowerCase();
      for (const g of GENERIC_FILLER) if (lower.includes(g)) flags.push({ key: s.section_key, severity: 'info', message: `Generic phrase: "${g}". Replace it with something specific from your records.` });
      if (/\b(i am|i'm|i work|i use|i learn|we are)\b/i.test(t) && !['7.5', '8.2', 'acknowledgement'].includes(s.section_key))
        flags.push({ key: s.section_key, severity: 'info', message: 'Possible present-tense wording; the report is written in past tense.' });
      if (!/\b(i|my|me)\b/i.test(t) && def.kind !== 'company') flags.push({ key: s.section_key, severity: 'info', message: 'No first-person wording. The report is a first-person account.' });
      if (def.kind !== 'company') {
        const extra = unsupportedTerms(t, `${source}\n${secs.filter((x) => x.content_source === 'student').map((x) => x.content).join('\n')}`);
        if (extra.length) flags.push({ key: s.section_key, severity: 'warning', message: `Mentions not found in your confirmed records: ${extra.join(', ')}. Confirm or remove.` });
      }
      for (const o of secs) {
        if (o.section_key >= s.section_key || !o.content.trim()) continue;
        if (wordCount(t) > 25 && overlapRatio(t, o.content) > 0.6) flags.push({ key: s.section_key, severity: 'warning', message: `Repeats much of section ${o.section_key}. Avoid copying the same summary into several chapters.` });
      }
      if (def.kind === 'company' && s.status !== 'approved') flags.push({ key: s.section_key, severity: 'info', message: 'Mark as approved once the company facts are verified against official material.' });
    }
    return flags;
  }

  completeness(): { done: number; total: number; missing: Array<{ key: string; title: string; reason: string }> } {
    const missing: Array<{ key: string; title: string; reason: string }> = [];
    const req = SECTIONS.filter((d) => d.required);
    for (const d of req) {
      const s = this.section(d.key);
      if (d.kind === 'computed') {
        if (s.status !== 'approved') missing.push({ key: d.key, title: d.title, reason: 'Review and approve' });
      } else if (!s.content.trim()) missing.push({ key: d.key, title: d.title, reason: d.kind === 'company' ? 'Verified company information needed' : d.kind === 'student' ? 'Your own answer needed' : 'Draft not generated' });
      else if (s.status !== 'approved') missing.push({ key: d.key, title: d.title, reason: 'Not yet approved' });
    }
    return { done: req.length - missing.length, total: req.length, missing };
  }

  docContext(): DocContext {
    const profile = this.repo.profile();
    const placement = this.repo.placement();
    if (!profile || !placement) throw new Error('Complete the student profile and placement in Settings first.');
    const sched = this.repo.schedules();
    return { profile, placement, schedule: sched[sched.length - 1] ?? null, format: this.repo.documentFormat() };
  }

  async build(): Promise<AcademicDocument> {
    const c = this.docContext();
    const src = loadSources(this.repo);
    const secs = new Map(this.sections().map((s) => [s.section_key, s]));
    const body = (key: string, fallback = '[To be completed by the student.]'): Block[] => {
      const t = secs.get(key)?.content.trim();
      return (t ? splitParagraphs(t) : [fallback]).map((p) => ({ t: 'para', content: p, indent: true }) as Block);
    };
    const { profile: p, placement: pl } = c;
    const period = src.firstDay && src.lastDay ? formatRange(src.firstDay, src.lastDay) : '—';
    const blocks: Block[] = [];

    // Title page
    blocks.push(
      { t: 'spacer', pt: 60 },
      { t: 'para', content: p.institution.toUpperCase(), align: 'center', size: c.format.bodySize + 2 },
      { t: 'para', content: p.department || p.degree_program, align: 'center' },
      { t: 'spacer', pt: 60 },
      { t: 'title', text: 'ON-THE-JOB TRAINING NARRATIVE REPORT', subtitle: `${pl.company_name}` },
      { t: 'spacer', pt: 40 },
      { t: 'para', content: 'In Partial Fulfillment of the Requirements for the Degree', align: 'center', italic: true },
      { t: 'para', content: p.degree_program, align: 'center', italic: true },
      { t: 'spacer', pt: 60 },
      { t: 'para', content: [{ text: 'Submitted by:', bold: true }], align: 'center' },
      { t: 'para', content: p.full_name, align: 'center' },
      { t: 'para', content: p.year_section || ' ', align: 'center' },
      { t: 'spacer', pt: 30 },
      { t: 'para', content: period, align: 'center' },
      { t: 'pagebreak' },
    );
    // Approval sheet (placeholders only — never pre-signed)
    blocks.push(
      { t: 'heading', level: 1, text: 'APPROVAL SHEET' },
      { t: 'para', content: `This On-the-Job Training Narrative Report prepared and submitted by ${p.full_name}, in partial fulfillment of the requirements for the degree of ${p.degree_program}, has been examined and is recommended for acceptance and approval.`, indent: true },
      { t: 'spacer', pt: 24 },
      {
        t: 'signatures',
        blocks: [
          { heading: 'Training Supervisor:', name: pl.supervisor_name || '______________________', role: supervisorRole(pl), extra: [pl.company_name] },
          { heading: 'OJT Coordinator/Adviser:', name: '______________________', role: 'OJT Coordinator', extra: [p.institution] },
        ],
      },
      { t: 'pagebreak' },
      { t: 'heading', level: 1, text: 'ACKNOWLEDGEMENT', toc: true },
      ...body('acknowledgement'),
      { t: 'pagebreak' },
      { t: 'toc', title: 'TABLE OF CONTENTS' },
      { t: 'pagebreak' },
      { t: 'heading', level: 1, text: 'TRAINING SUMMARY', toc: true },
      infoTable([
        ['Student Trainee', p.full_name],
        ['Degree Program', p.degree_program],
        ['Institution', p.institution],
        ['Host Company', pl.company_name],
        ['Company Address', pl.company_address],
        ['Assigned Department', pl.assigned_department],
        ['Position', pl.position_title],
        ['Training Supervisor', `${pl.supervisor_name}${pl.supervisor_designation ? `, ${pl.supervisor_designation}` : ''}`],
        ['Training Period', period],
        ['Required Hours', formatHours(src.requiredHours)],
        ['Approved Hours Rendered', formatHours(src.approvedHours)],
        ['Reporting Weeks', String(src.weeks.length)],
        ['Confirmed Training Days', String(src.confirmedDays)],
      ]),
    );

    // Chapters
    for (const ch of ['1', '2', '3', '4', '5', '6', '7', '8']) {
      blocks.push({ t: 'heading', level: 1, text: CHAPTER_TITLES[ch], pageBreakBefore: true, toc: true });
      for (const def of SECTIONS.filter((d) => d.chapter === ch)) {
        const s = secs.get(def.key)!;
        if (!def.required && !s.content.trim() && def.kind !== 'computed') continue;
        if (ch !== '4' && ch !== '6') blocks.push({ t: 'heading', level: 2, text: def.title, toc: true });
        if (def.key === '3.4') {
          if (s.content.trim()) blocks.push(...body('3.4'));
          blocks.push(timelineTable(src));
          continue;
        }
        if (def.key === '4.1') {
          blocks.push(...body('4.1', 'The table below lists the tools and technologies I used, taken from my confirmed daily records.'));
          blocks.push({ t: 'para', content: [{ text: 'Table 1. ', bold: true }, { text: 'Tools, software, and technologies used during the OJT', italic: true }], align: 'center', size: c.format.bodySize - 1 });
          blocks.push(toolsTable(src));
          continue;
        }
        blocks.push(...body(def.key));
      }
    }

    // Appendices
    blocks.push({ t: 'heading', level: 1, text: 'APPENDICES', pageBreakBefore: true, toc: true });
    blocks.push({ t: 'para', content: 'The appendices contain the supporting documents of this report. Uploaded official documents are included as their original files in the submission package and are listed here.', indent: true });
    blocks.push({ t: 'table', header: true, columns: [{ header: 'Appendix', width: 14, align: 'center' }, { header: 'Title', width: 46 }, { header: 'Included Documents', width: 40 }], rows: this.appendixIndex().map((a) => [a.letter, a.title, a.items.length ? a.items.join('; ') : 'Not yet available']) });
    let fig = 0;
    const task = this.repo.evidence({ scope: 'task' }).filter((e) => e.portfolio_approved && e.confidentiality !== 'confidential' && /^image\//.test(e.mime ?? ''));
    if (task.length) {
      blocks.push({ t: 'heading', level: 2, text: 'Appendix D. Screenshots, Code Samples, and Sample Outputs', pageBreakBefore: true, toc: true });
      for (const e of task) {
        const bytes = await this.ws.readFile(e.rel_path!).catch(() => null);
        if (!bytes || !imageSize(bytes)) continue;
        fig++;
        blocks.push({ t: 'figure', number: fig, bytes, mime: e.mime!, widthIn: 5.5, caption: e.caption || e.title, narration: e.narration || undefined, source: `Evidence ${e.id.slice(0, 8)}${e.related_date ? `, ${formatLong(e.related_date)}` : ''}` });
      }
    }
    const events = this.repo.workplaceEvents().filter((e) => e.review_status === 'confirmed' && e.confidentiality !== 'confidential');
    if (events.length) {
      blocks.push({ t: 'heading', level: 2, text: 'Appendix E. Workplace Participation Photos', pageBreakBefore: true, toc: true });
      for (const ev of events) {
        blocks.push({ t: 'heading', level: 3, text: `${ev.title} (${formatLong(ev.event_date)})` });
        blocks.push(...splitParagraphs(ev.narrative).map((t) => ({ t: 'para', content: t, indent: true }) as Block));
        for (const img of this.repo.workplaceImages(ev.id).filter((i) => i.include_in_report)) {
          const bytes = await this.ws.readFile(img.evidence.rel_path!).catch(() => null);
          if (!bytes || !imageSize(bytes)) continue;
          fig++;
          blocks.push({ t: 'figure', number: fig, bytes, mime: img.evidence.mime!, widthIn: 5, caption: img.caption || ev.title, narration: img.image_note || undefined, source: `Workplace event, ${formatLong(ev.event_date)}` });
        }
      }
    }

    return {
      footerTitle: 'OJT Narrative Report',
      headerLines: headerLines(c),
      logo: null,
      format: c.format,
      blocks,
      meta: { title: 'OJT Narrative Report', subject: `${pl.company_name} On-the-Job Training`, author: p.full_name },
    };
  }

  appendixIndex(): Array<{ letter: string; title: string; items: string[] }> {
    const files = (prefix: string) => this.repo.allFiles().filter((f) => f.rel_path.startsWith(prefix) && !f.archived_at).map((f) => f.original_name || f.rel_path.split('/').pop()!);
    const docs = (type: string) => this.repo.documentVersions({ docType: type }).filter((d) => d.format === 'pdf').map((d) => `${d.doc_type.replace(/_/g, ' ')} ${d.scope_key} v${String(d.version).padStart(3, '0')}`);
    const ce = (kind: string) => this.repo.db.all<{ original_name: string }>(`SELECT f.original_name FROM company_evaluations c JOIN stored_files f ON f.id = c.file_id WHERE c.doc_kind = ?`, [kind]).map((r) => r.original_name);
    const items: Record<string, string[]> = {
      part_a: [...files('01_Pre_Deployment_Documents/Endorsement_Letter'), ...files('01_Pre_Deployment_Documents/MOA_and_Company_Acceptance')],
      dtr: [...files('03_DTR/Signed'), ...docs('dtr_complete')],
      weekly: [...docs('weekly_training_journal'), ...docs('weekly_accomplishment_report')],
      task_evidence: this.repo.evidence({ scope: 'task' }).filter((e) => e.portfolio_approved).map((e) => e.title),
      workplace: this.repo.workplaceEvents().filter((e) => e.review_status === 'confirmed').map((e) => `${e.title} (${e.event_date})`),
      certificates: this.repo.evidence({ scope: 'certificate' }).map((e) => e.title),
      company_evaluation: ce('company_evaluation'),
      certificate_of_completion: ce('certificate_of_completion'),
      cv: files('01_Pre_Deployment_Documents/CV_and_Resume'),
    };
    return APPENDICES.map((a) => ({ letter: a.letter, title: a.title, items: items[a.source] ?? [] }));
  }

  async export(): Promise<ExportResult> {
    const doc = await this.build();
    const res = await this.exporter.export({ docType: 'narrative_report', scopeKey: 'final', folder: '08_Narrative_Report/Exports', stem: 'OJT_Narrative_Report', doc, fingerprint: this.fingerprint() });
    // a JSON snapshot of the section text that produced this version
    await this.ws.writeText(`08_Narrative_Report/Drafts/${this.ws.versionedName('Narrative_Sections', res.version, 'json')}`, JSON.stringify(this.sections(), null, 2), 'snapshot').catch(() => undefined);
    return res;
  }
}

// ---------------------------------------------------------------- composition

function timelineTable(src: PracticumSources): Block {
  return {
    t: 'table',
    header: true,
    size: 10,
    columns: [{ header: 'Week', width: 10, align: 'center' }, { header: 'Period', width: 24 }, { header: 'Hours', width: 12, align: 'center' }, { header: 'Main Tasks', width: 54 }],
    rows: src.weeks.map((w) => {
      const titles = [...new Set(w.days.filter((d) => d.confirmed).flatMap((d) => d.activities.map((a) => a.title)))].slice(0, 4);
      return [String(w.week), formatRange(w.start, w.end), formatHours(w.totalHours), titles.join('; ') || '—'];
    }),
  };
}

function toolsTable(src: PracticumSources): Block {
  return {
    t: 'table',
    header: true,
    size: 10,
    columns: [{ header: 'Tool/Technology', width: 20 }, { header: 'Category', width: 17 }, { header: 'Purpose in My Work', width: 37 }, { header: 'Proficiency Before', width: 13, align: 'center' }, { header: 'Proficiency After', width: 13, align: 'center' }],
    rows: src.tools.map((t) => [t.name, t.category, t.purpose || `Used in ${joinList(t.usedIn.map(lc))}.`, t.proficiencyBefore || '—', t.proficiencyAfter || '—']),
  };
}

/** Description sentences without the ones that just repeat the title or are to-do notes. */
function narrativeSentences(description: string, title: string): string {
  return splitSentences(description)
    .filter((x) => overlapRatio(x, title) < 0.8 && !/^(still\s+)?(need|needs|have|has) to\b|^(will|tomorrow|next)\b/i.test(x.trim()))
    .map(ensurePeriod)
    .join(' ');
}

/** Offline drafts, built only from confirmed facts. Empty string when a section has no source data. */
export function composeSections(repo: Repo, src: PracticumSources): Record<string, string> {
  const p = repo.profile();
  const pl = repo.placement();
  const out: Record<string, string> = {};
  if (!p || !pl) return out;
  const period = src.firstDay && src.lastDay ? `from ${formatLong(src.firstDay)} to ${formatLong(src.lastDay)}` : '';
  const dept = pl.assigned_department ? ` in the ${pl.assigned_department}` : '';

  out['1.1'] = [
    `I completed my On-the-Job Training (OJT) at ${pl.company_name}${dept} as an ${pl.position_title || 'OJT trainee'}${period ? ` ${period}` : ''}. The OJT is a requirement of the ${p.degree_program} program of ${p.institution}, which requires ${formatHours(src.requiredHours)} hours of supervised training in an actual workplace.`,
    src.approvedHours > 0
      ? `During this period I rendered ${formatHours(src.approvedHours)} approved hours over ${src.confirmedDays} confirmed training days, under the supervision of ${pl.supervisor_name || 'my training supervisor'}.`
      : '',
  ].filter(Boolean).join('\n\n');

  out['1.3'] = `This report covers my training at ${pl.company_name}${period ? ` ${period}` : ''}. It is based on my confirmed daily records, my Daily Time Record, my weekly training journals and accomplishment reports, and the evidence I collected during the training. It describes the company, my position and assigned tasks, the tools I used, the skills I developed, the challenges I encountered, and my reflections on the experience.`;

  if (src.categories.length) {
    const cats = src.categories.map((c) => c.category.toLowerCase());
    out['3.1'] = `As an ${pl.position_title || 'OJT trainee'}${dept}, I reported to ${pl.supervisor_name || 'my training supervisor'}${pl.supervisor_designation ? `, ${pl.supervisor_designation}` : ''}. My work was mainly in the areas of ${joinList(cats)}, based on the tasks recorded in my daily logs.`;
    out['3.2'] = src.categories
      .map((c, i) => {
        const titles = c.titles.slice(0, 6).map(asAction);
        const span0 = c.first === c.last ? `on ${formatLong(c.first)}` : `between ${formatLong(c.first)} and ${formatLong(c.last)}`;
        if (src.categories.length === 1 && c.category === categoryLabel('')) return `During my training ${span0}, my assigned work covered ${c.days} day${c.days === 1 ? '' : 's'} of recorded tasks. I ${joinList(titles)}.`;
        const lead = i === 0 ? 'Most of my assigned work was' : i === src.categories.length - 1 ? 'Finally, I also worked on' : 'I was also assigned to';
        const span = c.first === c.last ? `on ${formatLong(c.first)}` : `between ${formatLong(c.first)} and ${formatLong(c.last)}`;
        return i === src.categories.length - 1 && i > 0
          ? `${lead} ${c.category.toLowerCase()} tasks ${span}, where I ${joinList(titles)}.`
          : `${lead} in ${c.category.toLowerCase()} (${c.days} day${c.days === 1 ? '' : 's'}, ${span}). In this area I ${joinList(titles)}.`;
      })
      .join('\n\n');
  }

  // highlight: the longest continued task chain, otherwise the activity with the richest record
  const chainLen = (a: (typeof src.activities)[number]) => src.activities.filter((x) => x.title.toLowerCase() === a.title.toLowerCase()).length;
  const best = [...src.activities].sort((a, b) => chainLen(b) - chainLen(a) || (b.problem ? 1 : 0) - (a.problem ? 1 : 0) || b.description.length - a.description.length)[0];
  if (best) {
    const related = src.activities.filter((x) => x.date >= best.date && (x.title.toLowerCase() === best.title.toLowerCase()));
    const parts = [
      `One of the tasks that best represents my training was when I ${asAction(best.title)} on ${formatLong(best.date)}. ${narrativeSentences(best.description, best.title)}`.trim(),
      best.problem && overlapRatio(best.problem, best.description) < 0.6 ? `While working on it, ${lc(best.problem)}. ${best.solution ? `I addressed this when ${lc(best.solution)}.` : '[Describe how this was resolved — not recorded in your daily log.]'}` : '',
      related.length > 1 ? `I continued this work on ${joinList(related.slice(1).map((r) => formatLong(r.date)))}.` : '',
      best.output && !best.description.toLowerCase().includes(best.output.toLowerCase().slice(0, 40)) ? (/^i\s/i.test(best.output) ? ensurePeriod(best.output) : `The recorded output was ${lc(best.output)}.`) : '',
      best.learning ? `From this task, I learned ${lc(best.learning)}.` : '',
    ];
    out['3.3'] = parts.filter(Boolean).join(' ');
  }

  if (src.tools.length) out['4.1'] = `Throughout the training I used ${src.tools.length} tool${src.tools.length === 1 ? '' : 's'} and technolog${src.tools.length === 1 ? 'y' : 'ies'}, listed in Table 1. The purposes are based on the tasks where each tool appears in my confirmed daily records. The proficiency columns reflect my own assessment.`;

  if (src.learnings.length) {
    out['5.1'] = src.learnings
      .slice(0, 8)
      .map((l, i) => `${i === 0 ? 'The first technical skill I developed was' : i % 2 ? 'I also learned' : 'In addition, I learned'} ${lc(l.text)}, which I practiced when I ${asAction(l.activity)} on ${formatLong(l.date)}.`)
      .join(' ');
  }
  if (src.softSkillExamples.length) {
    out['5.2'] = src.softSkillExamples
      .slice(0, 5)
      .map((s, i) => `${i === 0 ? 'Aside from technical skills, I also developed professional skills.' : ''} On ${formatLong(s.date)}, when I ${asAction(s.activity)}, ${lc(s.text)}.`.trim())
      .join(' ');
  }
  const trainings = repo.workplaceEvents().filter((e) => e.category === 'Training/Seminar' && e.review_status === 'confirmed');
  const certs = repo.evidence({ scope: 'certificate' });
  if (trainings.length || certs.length) {
    out['5.3'] = [
      ...trainings.map((t) => `On ${formatLong(t.event_date)}, I attended ${t.title}. ${t.narrative ? splitParagraphs(t.narrative)[0] : ''}`.trim()),
      certs.length ? `My certificates (${joinList(certs.map((c) => c.title))}) are included in Appendix F.` : '',
    ].filter(Boolean).join('\n\n');
  }

  if (src.challenges.length) {
    out['6.1'] = src.challenges
      .slice(0, 6)
      .map((c, i) =>
        [
          `Challenge ${i + 1}: ${c.title}`,
          `Situation: On ${formatLong(c.date)}, while I was working on ${lc(c.title)}, ${lc(c.problem)}.`,
          `Task: ${c.description ? ensurePeriod(c.description) : `I needed to complete ${lc(c.title)}.`}`,
          `Action: ${c.solution ? `${ensurePeriod(c.solution.charAt(0).toUpperCase() + c.solution.slice(1))}` : '[Describe what you did — not recorded in your daily log.]'}`,
          `Result: ${c.status === 'completed' && c.solution ? 'The issue was resolved and the task was completed.' : c.solution ? 'The issue was addressed, and the task continued on the following workday.' : '[Describe the actual result — not recorded in your daily log.]'}`,
        ].join('\n'),
      )
      .join('\n\n');
  }

  const objectives = repo.db.scalar<string>(`SELECT content FROM narrative_sections WHERE section_key = '1.2'`) ?? '';
  if (src.confirmedDays > 0) {
    out['8.1'] = [
      `My On-the-Job Training at ${pl.company_name} gave me ${formatHours(src.approvedHours)} hours of actual workplace experience${src.categories.some((c) => c.category !== categoryLabel('')) ? ` in ${joinList(src.categories.filter((c) => c.category !== categoryLabel('')).slice(0, 3).map((c) => c.category.toLowerCase()))}` : ''}.`,
      src.tools.length ? `I worked with ${joinList(src.tools.slice(0, 5).map((t) => t.name))}, and I applied them to real assigned tasks rather than classroom exercises.` : '',
      src.challenges.length ? `The challenges I recorded, such as when ${lc(src.challenges[0].problem)}, taught me to investigate problems carefully and to ask for guidance when needed.` : '',
      objectives.trim() ? 'Looking back at the objectives I set at the start of the training, my confirmed records show the tasks through which I worked toward each of them.' : '',
    ].filter(Boolean).join(' ');
  }
  return out;
}

export { categoryLabel };
