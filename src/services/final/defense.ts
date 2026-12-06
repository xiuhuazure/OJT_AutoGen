/**
 * Final Defense Preparation (V4 §6.5): an editable slide outline built from
 * approved Narrative Report sections and confirmed records, exported to PPTX
 * (PHINMA-inspired theme) and a PDF handout. Every bullet traces back to a
 * record; slides with no source material are left for the student to fill in.
 */
import PptxGenJS from 'pptxgenjs';
import type { Repo } from '@/services/db/repo';
import { nowIso, uuid } from '@/services/db/sqlite';
import type { WorkspaceService } from '@/services/filesystem/workspace';
import { DocumentExporter, type ExportResult } from '@/services/documents/exporter';
import type { AcademicDocument, Block } from '@/services/documents/model';
import { headerLines } from '@/services/documents/builders/weekly';
import { dataUrl, fitImage, imageSize } from '@/services/documents/render/image';
import { formatHours } from '@/services/time/hours';
import { formatLong, formatRange } from '@/services/time/dates';
import { splitParagraphs, splitSentences, stripTrailingPeriod, joinList, decapitalize } from '@/services/narrative/text';
import { properNounSet } from '@/services/narrative/lexicon';
import { loadSources, type PracticumSources } from './sources';

export const PALETTE = { navy: '26365C', green: '087749', yellow: 'F3C900', gray: '858585' };

export interface DefenseSlide {
  id: string;
  sort: number;
  title: string;
  bullets: string[];
  notes: string;
  evidence_ids: string[];
  include: boolean;
  reviewed: boolean;
}

export interface PanelQuestion {
  question: string;
  /** grounded hint built from the student's own records; the student answers in their own words */
  answerHint: string;
  source: string;
}

const SLIDE_TITLES = [
  'Title',
  'OJT Overview and Objectives',
  'Host Company Profile',
  'Position and Responsibilities',
  'Training Timeline',
  'Weekly Accomplishments Overview',
  'Major Projects and Technical Contributions',
  'Tools and Technologies Used',
  'Technical Skills Developed',
  'Challenges and Solutions',
  'Evidence and Outputs',
  'Professional and Personal Learning',
  'Conclusion',
  'Recommendations',
  'Acknowledgement and Questions',
];

const lc = (s: string) => decapitalize(stripTrailingPeriod(s.trim()), properNounSet());
const firstSentences = (t: string, n: number) => splitSentences(splitParagraphs(t).join(' ')).slice(0, n).map((s) => stripTrailingPeriod(s));

export class DefenseService {
  readonly exporter: DocumentExporter;
  constructor(private repo: Repo, private ws: WorkspaceService) {
    this.exporter = new DocumentExporter(repo, ws);
  }

  slides(): DefenseSlide[] {
    return this.repo.db
      .all<any>('SELECT * FROM defense_slides ORDER BY sort')
      .map((r) => ({ ...r, bullets: JSON.parse(r.bullets), evidence_ids: JSON.parse(r.evidence_ids), include: !!r.include, reviewed: !!r.reviewed }));
  }

  private section(key: string): { content: string; status: string } | null {
    return this.repo.db.get<{ content: string; status: string }>('SELECT content, status FROM narrative_sections WHERE section_key = ?', [key]) ?? null;
  }

  /** Draft slide content from the records. Existing reviewed slides are kept unless `replace` is set. */
  generate(opts: { replace?: boolean } = {}): DefenseSlide[] {
    const existing = this.slides();
    if (existing.length && !opts.replace) {
      const keep = new Set(existing.filter((s) => s.reviewed).map((s) => s.title));
      const drafts = draftSlides(this.repo, loadSources(this.repo), (k) => this.section(k));
      this.repo.db.tx(() => {
        for (const d of drafts) {
          const cur = existing.find((e) => e.title === d.title);
          if (cur && keep.has(cur.title)) continue;
          if (cur) this.repo.db.run('UPDATE defense_slides SET bullets=?, notes=?, evidence_ids=?, updated_at=? WHERE id=?', [JSON.stringify(d.bullets), d.notes, JSON.stringify(d.evidence_ids), nowIso(), cur.id]);
          else this.insert(d);
        }
      });
      return this.slides();
    }
    this.repo.db.tx(() => {
      this.repo.db.run('DELETE FROM defense_slides');
      for (const d of draftSlides(this.repo, loadSources(this.repo), (k) => this.section(k))) this.insert(d);
    });
    this.repo.audit('defense_generated', 'defense', 'final');
    return this.slides();
  }

  private insert(d: Omit<DefenseSlide, 'id'>): void {
    this.repo.db.run('INSERT INTO defense_slides (id, sort, title, bullets, notes, evidence_ids, include, reviewed, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [
      uuid(), d.sort, d.title, JSON.stringify(d.bullets), d.notes, JSON.stringify(d.evidence_ids), d.include ? 1 : 0, d.reviewed ? 1 : 0, nowIso(),
    ]);
  }

  save(s: DefenseSlide): void {
    this.repo.db.run('UPDATE defense_slides SET sort=?, title=?, bullets=?, notes=?, evidence_ids=?, include=?, reviewed=?, updated_at=? WHERE id=?', [
      s.sort, s.title.trim(), JSON.stringify(s.bullets.map((b) => b.trim()).filter(Boolean)), s.notes, JSON.stringify(s.evidence_ids), s.include ? 1 : 0, s.reviewed ? 1 : 0, nowIso(), s.id,
    ]);
  }

  addSlide(title: string, afterSort: number): void {
    this.repo.db.run('UPDATE defense_slides SET sort = sort + 1 WHERE sort > ?', [afterSort]);
    this.insert({ sort: afterSort + 1, title, bullets: [], notes: '', evidence_ids: [], include: true, reviewed: false });
  }

  move(id: string, dir: -1 | 1): void {
    const list = this.slides();
    const i = list.findIndex((s) => s.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    this.repo.db.tx(() => {
      this.repo.db.run('UPDATE defense_slides SET sort=? WHERE id=?', [list[j].sort, list[i].id]);
      this.repo.db.run('UPDATE defense_slides SET sort=? WHERE id=?', [list[i].sort, list[j].id]);
    });
  }

  /** Slide completeness checker. */
  check(): Array<{ id: string; title: string; message: string }> {
    const out: Array<{ id: string; title: string; message: string }> = [];
    const slides = this.slides().filter((s) => s.include);
    if (!slides.length) return [{ id: '', title: 'Presentation', message: 'Generate the slide outline first.' }];
    for (const s of slides) {
      if (s.sort > 0 && !s.bullets.length) out.push({ id: s.id, title: s.title, message: 'No content yet.' });
      if (s.bullets.some((b) => b.includes('['))) out.push({ id: s.id, title: s.title, message: 'Has a placeholder to complete.' });
      if (s.bullets.length > 6) out.push({ id: s.id, title: s.title, message: 'More than 6 bullets; consider splitting the slide.' });
      if (!s.reviewed) out.push({ id: s.id, title: s.title, message: 'Not yet reviewed.' });
    }
    return out;
  }

  /** Likely panel questions with hints drawn from the student's own records. */
  panelQuestions(): PanelQuestion[] {
    const src = loadSources(this.repo);
    const pl = this.repo.placement();
    const q: PanelQuestion[] = [];
    if (pl) q.push({ question: `What was your role at ${pl.company_name}?`, answerHint: this.section('3.1')?.content || `${pl.position_title}; recorded task areas: ${joinList(src.categories.map((c) => c.category.toLowerCase()))}.`, source: 'Chapter 3.1 / daily records' });
    const hl = this.section('3.3')?.content;
    if (hl) q.push({ question: 'Walk us through your most significant project or task.', answerHint: firstSentences(hl, 3).join('. ') + '.', source: 'Chapter 3.3' });
    if (src.challenges[0]) {
      const c = src.challenges[0];
      q.push({ question: 'What was the hardest problem you faced, and how did you solve it?', answerHint: `${formatLong(c.date)}: ${lc(c.problem)}${c.solution ? ` — ${lc(c.solution)}` : ' (no solution recorded; describe it from memory honestly)'}.`, source: `Daily record ${c.date}` });
    }
    if (src.tools[0]) q.push({ question: `How did you use ${src.tools[0].name} in your work?`, answerHint: `Used on ${src.tools[0].days} day(s), e.g. ${joinList(src.tools[0].usedIn.map(lc))}.`, source: 'Tools table (Chapter 4)' });
    if (src.learnings.length) q.push({ question: 'What was the most important skill you learned?', answerHint: src.learnings.slice(0, 3).map((l) => `${lc(l.text)} (${formatLong(l.date)})`).join('; '), source: 'Daily learning reflections' });
    q.push({ question: 'How did your coursework prepare you for the OJT, and what was different in practice?', answerHint: this.section('7.3')?.content || 'Answer from your own experience (Chapter 7.3 is not written yet).', source: 'Chapter 7.3' });
    q.push({ question: 'What would you recommend to future OJT students?', answerHint: this.section('8.2')?.content || 'Answer from your own experience (Chapter 8.2 is not written yet).', source: 'Chapter 8.2' });
    return q;
  }

  async pptx(): Promise<Uint8Array> {
    const profile = this.repo.profile();
    const pl = this.repo.placement();
    const pptx = new PptxGenJS();
    pptx.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 in
    pptx.title = 'OJT Final Defense';
    pptx.author = profile?.full_name ?? '';
    pptx.defineSlideMaster({
      title: 'CONTENT',
      background: { color: 'FFFFFF' },
      objects: [
        { rect: { x: 0, y: 0, w: 13.33, h: 0.12, fill: { color: PALETTE.navy } } },
        { rect: { x: 0, y: 7.3, w: 13.33, h: 0.2, fill: { color: PALETTE.navy } } },
        { rect: { x: 0, y: 7.24, w: 13.33, h: 0.06, fill: { color: PALETTE.yellow } } },
        { text: { text: `${profile?.full_name ?? ''}  |  ${pl?.company_name ?? ''}`, options: { x: 0.5, y: 6.85, w: 9, h: 0.3, fontSize: 10, color: PALETTE.gray, fontFace: 'Arial' } } },
      ],
      slideNumber: { x: 12.4, y: 6.85, w: 0.6, h: 0.3, fontSize: 10, color: PALETTE.gray, fontFace: 'Arial' },
    });
    for (const s of this.slides().filter((x) => x.include)) {
      if (s.sort === 0) {
        const slide = pptx.addSlide();
        slide.background = { color: PALETTE.navy };
        slide.addShape('rect', { x: 0, y: 5.2, w: 13.33, h: 0.08, fill: { color: PALETTE.yellow } });
        slide.addText(s.bullets[0] ?? 'On-the-Job Training Final Defense', { x: 0.8, y: 1.6, w: 11.7, h: 1.4, fontSize: 38, bold: true, color: 'FFFFFF', fontFace: 'Arial' });
        slide.addText(s.bullets.slice(1).join('\n'), { x: 0.8, y: 3.1, w: 11.7, h: 2, fontSize: 20, color: 'FFFFFF', fontFace: 'Arial', valign: 'top' });
        if (s.notes) slide.addNotes(s.notes);
        continue;
      }
      const slide = pptx.addSlide({ masterName: 'CONTENT' });
      slide.addText(s.title, { x: 0.5, y: 0.35, w: 12.3, h: 0.8, fontSize: 28, bold: true, color: PALETTE.navy, fontFace: 'Arial' });
      slide.addShape('rect', { x: 0.5, y: 1.15, w: 1.2, h: 0.06, fill: { color: PALETTE.green } });
      const images: Array<{ data: string; w: number; h: number }> = [];
      for (const id of s.evidence_ids.slice(0, 2)) {
        const e = this.repo.evidenceItem(id);
        if (!e || e.confidentiality === 'confidential' || !/^image\//.test(e.mime ?? '')) continue;
        const bytes = await this.ws.readFile(e.rel_path!).catch(() => null);
        const size = bytes ? imageSize(bytes) : null;
        if (!bytes || !size) continue;
        const fit = fitImage(bytes, 5.6 * 72, (images.length ? 2.6 : 5.2) * 72);
        images.push({ data: dataUrl(bytes, e.mime!), w: fit.width / 72, h: fit.height / 72 });
      }
      const textW = images.length ? 6.6 : 12.3;
      slide.addText(
        s.bullets.map((b) => ({ text: b, options: { bullet: { code: '25A0' }, paraSpaceAfter: 8 } })),
        { x: 0.5, y: 1.45, w: textW, h: 5.2, fontSize: s.bullets.length > 5 ? 16 : 20, color: '222222', fontFace: 'Arial', valign: 'top' },
      );
      let y = 1.45;
      for (const img of images) {
        slide.addImage({ data: img.data, x: 7.3 + (5.6 - img.w) / 2, y, w: img.w, h: img.h });
        y += img.h + 0.2;
      }
      if (s.notes) slide.addNotes(s.notes);
    }
    const out = await pptx.write({ outputType: 'uint8array' });
    return out as Uint8Array;
  }

  /** Slide handout as an academic PDF/DOCX (one slide per section, with talking points). */
  handout(): AcademicDocument {
    const profile = this.repo.profile();
    const pl = this.repo.placement();
    const fmt = this.repo.documentFormat();
    const blocks: Block[] = [{ t: 'title', text: 'FINAL DEFENSE PRESENTATION', subtitle: `${profile?.full_name ?? ''} · ${pl?.company_name ?? ''}` }];
    this.slides()
      .filter((s) => s.include)
      .forEach((s, i) => {
        blocks.push({ t: 'heading', level: 2, text: `Slide ${i + 1}. ${s.title}` });
        if (s.bullets.length) blocks.push({ t: 'list', ordered: false, items: s.bullets });
        if (s.notes) blocks.push({ t: 'para', content: [{ text: 'Talking points: ', bold: true }, { text: s.notes, italic: true }], size: fmt.bodySize - 1 });
      });
    return {
      footerTitle: 'Final Defense Presentation',
      headerLines: profile && pl ? headerLines({ profile, placement: pl, schedule: null, format: fmt }) : [],
      format: { ...fmt, lineSpacing: 1.15 },
      blocks,
      meta: { title: 'Final Defense Presentation', author: profile?.full_name },
    };
  }

  async export(): Promise<ExportResult> {
    if (!this.slides().length) throw new Error('Generate the slide outline first.');
    const pptx = await this.pptx();
    const res = await this.exporter.export({ docType: 'defense_presentation', scopeKey: 'final', folder: '11_Final_Defense/Slides', stem: 'OJT_Final_Defense', doc: this.handout(), formats: ['pdf'], extra: [{ ext: 'pptx', bytes: pptx }] });
    const notes = [
      ...this.slides().filter((s) => s.include).map((s, i) => `Slide ${i + 1}: ${s.title}\n${s.notes || '(no notes)'}\n`),
      '\nLIKELY PANEL QUESTIONS\n',
      ...this.panelQuestions().map((q, i) => `${i + 1}. ${q.question}\n   From your records (${q.source}): ${q.answerHint}\n`),
    ].join('\n');
    await this.ws.writeText(`11_Final_Defense/Speaker_Notes/${this.ws.versionedName('Speaker_Notes_and_Panel_Questions', res.version, 'txt')}`, notes, 'generated');
    return res;
  }
}

/** Draft slide outline from records. Unsupported slides get an explicit placeholder. */
export function draftSlides(repo: Repo, src: PracticumSources, section: (k: string) => { content: string; status: string } | null): Array<Omit<DefenseSlide, 'id'>> {
  const p = repo.profile();
  const pl = repo.placement();
  const sec = (k: string, n = 3) => firstSentences(section(k)?.content ?? '', n);
  const placeholder = (what: string) => [`[Add ${what}]`];
  const period = src.firstDay && src.lastDay ? formatRange(src.firstDay, src.lastDay) : '';
  const evidence = repo.evidence({ scope: 'task' }).filter((e) => e.portfolio_approved && e.confidentiality !== 'confidential' && /^image\//.test(e.mime ?? ''));
  const content: Record<string, { bullets: string[]; notes: string; evidence?: string[] }> = {
    Title: { bullets: ['On-the-Job Training Final Defense', p?.full_name ?? '', p?.degree_program ?? '', `${pl?.company_name ?? ''}${period ? ` · ${period}` : ''}`].filter(Boolean), notes: 'Introduce yourself, your program, and your host company.' },
    'OJT Overview and Objectives': {
      bullets: [`${formatHours(src.approvedHours)} of ${formatHours(src.requiredHours)} required hours`, `${src.weeks.length} reporting weeks, ${src.confirmedDays} training days`, ...sec('1.2', 3)].filter(Boolean),
      notes: section('1.2')?.content ? 'State the objectives you wrote in Chapter 1.2.' : 'Chapter 1.2 (objectives) is not written yet.',
    },
    'Host Company Profile': { bullets: section('2.1')?.status === 'approved' ? sec('2.1', 4) : placeholder('verified company information from Chapter 2'), notes: 'Use only verified company facts.' },
    'Position and Responsibilities': { bullets: [pl?.position_title ? `Position: ${pl.position_title}` : '', pl?.assigned_department ? `Department: ${pl.assigned_department}` : '', ...src.categories.slice(0, 4).map((c) => `${c.category} (${c.days} day${c.days === 1 ? '' : 's'})`)].filter(Boolean), notes: section('3.1')?.content ?? '' },
    'Training Timeline': { bullets: src.weeks.slice(0, 6).map((w) => `Week ${w.week} (${formatRange(w.start, w.end)}): ${[...new Set(w.days.flatMap((d) => d.activities.map((a) => a.title)))].slice(0, 2).join('; ') || '—'}`), notes: 'Summarize how your responsibilities developed over time.' },
    'Weekly Accomplishments Overview': { bullets: src.categories.slice(0, 5).map((c) => `${c.category}: ${c.titles.slice(0, 2).join('; ')}`), notes: '' },
    'Major Projects and Technical Contributions': { bullets: sec('3.3', 4).length ? sec('3.3', 4) : placeholder('your highlight project (Chapter 3.3)'), notes: 'Context, your role, actions, confirmed result, lesson.', evidence: evidence.slice(0, 1).map((e) => e.id) },
    'Tools and Technologies Used': { bullets: src.tools.slice(0, 8).map((t) => `${t.name}${t.category ? ` (${t.category})` : ''}`), notes: 'Mention where you used each tool.' },
    'Technical Skills Developed': { bullets: src.learnings.slice(0, 5).map((l) => stripTrailingPeriod(l.text)), notes: 'Link each skill to a real task.' },
    'Challenges and Solutions': { bullets: src.challenges.slice(0, 3).flatMap((c) => [`Challenge: ${stripTrailingPeriod(c.problem)}`, `Solution: ${c.solution ? stripTrailingPeriod(c.solution) : '[describe what you did]'}`]), notes: 'Situation, Task, Action, Result.' },
    'Evidence and Outputs': { bullets: evidence.slice(0, 4).map((e) => e.caption || e.title), notes: 'Show only non-confidential, approved evidence.', evidence: evidence.slice(0, 2).map((e) => e.id) },
    'Professional and Personal Learning': { bullets: [...sec('7.1', 1), ...sec('7.2', 1), ...sec('7.3', 1)].length ? [...sec('7.1', 1), ...sec('7.2', 1), ...sec('7.3', 1)] : placeholder('your reflections (Chapter 7)'), notes: 'In your own words.' },
    Conclusion: { bullets: sec('8.1', 3).length ? sec('8.1', 3) : placeholder('your conclusion (Chapter 8.1)'), notes: '' },
    Recommendations: { bullets: sec('8.2', 4).length ? sec('8.2', 4) : placeholder('your recommendations (Chapter 8.2)'), notes: '' },
    'Acknowledgement and Questions': { bullets: [pl?.supervisor_name ? `Thank you to ${pl.supervisor_name} and the team at ${pl.company_name}` : 'Thank you', 'Questions?'], notes: '' },
  };
  return SLIDE_TITLES.map((title, i) => ({
    sort: i,
    title,
    bullets: content[title].bullets.length ? content[title].bullets : placeholder('content'),
    notes: content[title].notes,
    evidence_ids: content[title].evidence ?? [],
    include: true,
    reviewed: false,
  }));
}
