/**
 * OFFLINE structured-fact extractor (deterministic fallback when AI is off).
 * It only copies or lightly reshapes what the student actually wrote. Every
 * output is a DRAFT the student must review; uncertain fields are flagged.
 */
import { detectTools, properNounSet } from './lexicon';
import { capitalize, ensurePeriod, splitLines, splitParagraphs, splitSentences, stripTrailingPeriod, toFirstPersonClause, wordCount } from './text';
import type { ActivityStatus } from '@/types/domain';

export interface ExtractedActivity {
  title: string;
  description: string;
  tools: string[];
  output: string;
  problem: string;
  solution: string;
  learning: string;
  supervisor_feedback: string;
  status: ActivityStatus;
}

export interface ExtractionResult {
  activities: ExtractedActivity[];
  flags: string[];
  questions: string[];
  source: 'offline' | 'ai';
}

const PROBLEM_RE = /\b(problem|issue|error|bug|difficult\w*|challeng\w*|struggl\w*|encounter\w*|fail\w*|couldn['’]?t|could not|did not work|didn['’]?t work|was not working|wasn['’]?t working|broken|confus\w*|stuck)\b/i;
const SOLUTION_RE = /\b(resolv\w*|fix(ed|ing)?|solv\w*|solution|workaround|managed to|after (review|check|ask|read|consult|research|debug|test)\w*|by (review|check|ask|read|consult|research|debug|test|us)\w*|addressed|corrected)\b/i;
const LEARN_RE = /\b(learn\w*|understood|understand|realiz\w*|realis\w*|discover\w*|became familiar|familiari[sz]ed|now know|gained (an )?understanding|improved my|insight)\b/i;
const OUTPUT_RE = /\b(completed|finished|created|built|developed|implemented|produced|prepared|submitted|deployed|updated|designed|wrote|drafted|delivered|published|set up|configured|migrated|added|fixed|corrected|revised)\b/i;
const FEEDBACK_RE = /\b(supervisor|mentor|manager|team lead|lead developer|boss|sir|ma['’]?am)\b.*\b(said|told|advised|instructed|asked|suggested|reviewed|approved|commented|reminded|explained|showed)\b/i;
const ONGOING_RE = /\b(still (working|in progress|ongoing)|not (yet )?(finished|done|complete)|will continue|continue (it|this|working) tomorrow|to be continued|in progress|unfinished)\b/i;
const REVISION_RE = /\b(for revision|needs? revision|asked (me )?to revise|to be revised)\b/i;
const TASK_RE = /\b(?:worked on|working on|assigned to|tasked (?:with|to)|my task (?:was|is) to|my task (?:was|is)|focused on|was asked to|continued (?:working on|with|to work on)|started (?:working on)?)\s+(.+)/i;

function cleanClause(s: string): string {
  return stripTrailingPeriod(s.replace(/^(today|this morning|this afternoon|in the (morning|afternoon)|later|then|after that|afterwards|also|so),?\s+/i, '').trim());
}

function taskFrom(sentences: string[]): { title: string; certain: boolean } {
  for (const s of sentences) {
    const m = TASK_RE.exec(s);
    if (m) {
      let t = m[1].split(/[.;]|,\s*(?:and\s+)?(?:I|where|which)\b|\b(?:and I|but)\b/)[0].trim();
      t = t.replace(/^(the|a|an)\s+(?=\w)/i, (x) => x.toLowerCase());
      if (wordCount(t) >= 2) return { title: capitalize(stripTrailingPeriod(t)), certain: true };
    }
  }
  const first = sentences[0] ? cleanClause(sentences[0]) : '';
  const words = first.split(/\s+/);
  return { title: capitalize(words.slice(0, 12).join(' ')), certain: false };
}

function splitProblemSolution(sentence: string): { problem: string; solution: string } {
  const m = /^(.*?)\b(?:but|however|and then|so)\b\s*(.*)$/i.exec(sentence);
  if (m && PROBLEM_RE.test(m[1]) && SOLUTION_RE.test(m[2])) {
    return { problem: ensurePeriod(capitalize(cleanClause(m[1]))), solution: ensurePeriod(capitalize(cleanClause(m[2]))) };
  }
  if (PROBLEM_RE.test(sentence) && !SOLUTION_RE.test(sentence)) return { problem: ensurePeriod(capitalize(cleanClause(sentence))), solution: '' };
  if (SOLUTION_RE.test(sentence) && !PROBLEM_RE.test(sentence)) return { problem: '', solution: ensurePeriod(capitalize(cleanClause(sentence))) };
  return { problem: ensurePeriod(capitalize(cleanClause(sentence))), solution: '' };
}

function segmentNote(note: string): string[] {
  const paras = splitParagraphs(note);
  const lines = splitLines(note);
  // A bulleted/numbered list is treated as separate activities.
  if (/^\s*(?:[-*•]|\d+[.)])\s+/m.test(note) && lines.length > 1) return lines;
  if (paras.length > 1) return paras;
  return [note.trim()];
}

export function extractOffline(note: string, opts: { carryOver?: Partial<ExtractedActivity> } = {}): ExtractionResult {
  const flags: string[] = [];
  const questions: string[] = [];
  const text = note.trim();
  if (!text) return { activities: [], flags: ['No notes were entered.'], questions: ['What did you work on today?'], source: 'offline' };
  const segments = segmentNote(text);
  const pn = properNounSet();
  const activities: ExtractedActivity[] = [];

  for (const seg of segments) {
    const sentences = splitSentences(seg);
    if (sentences.length === 0) continue;
    const { title, certain } = taskFrom(sentences);
    const tools = detectTools(seg);
    const problems: string[] = [];
    const solutions: string[] = [];
    const learnings: string[] = [];
    const outputs: string[] = [];
    const feedback: string[] = [];
    for (const s of sentences) {
      const isProblem = PROBLEM_RE.test(s);
      const isSolution = SOLUTION_RE.test(s) && (isProblem || /\b(resolv|solv|workaround|managed|after|by )/i.test(s));
      if (isProblem || isSolution) {
        const ps = splitProblemSolution(s);
        if (ps.problem) problems.push(ps.problem);
        if (ps.solution) solutions.push(ps.solution);
      }
      if (LEARN_RE.test(s)) learnings.push(ensurePeriod(capitalize(cleanClause(s))));
      if (FEEDBACK_RE.test(s)) feedback.push(ensurePeriod(capitalize(cleanClause(s))));
      if (!isProblem && OUTPUT_RE.test(s) && !LEARN_RE.test(s) && !/\b(used|using)\b/i.test(s.split(/\s+/).slice(0, 3).join(' '))) {
        outputs.push(ensurePeriod(capitalize(cleanClause(s))));
      }
    }
    let status: ActivityStatus = 'completed';
    if (REVISION_RE.test(seg)) status = 'for_revision';
    else if (ONGOING_RE.test(seg) || /^(?:today,?\s+)?(?:I|we)\s+(?:was|were)\s+(?:creating|establishing|assigning|developing|planning|preparing|working|testing|reviewing)\b/i.test(seg.trim())) status = 'ongoing';
    const description = sentences
      .filter((s) => !/^(i )?(used|using)\b/i.test(s.replace(/^today,?\s*/i, '')))
      .map((s) => ensurePeriod(capitalize(toFirstPersonClause(cleanClause(s), pn))))
      .join(' ');
    activities.push({
      title: opts.carryOver?.title && segments.length === 1 && !certain ? opts.carryOver.title : title,
      description,
      tools: tools.length ? tools : opts.carryOver?.tools ?? [],
      output: outputs[0] ?? '',
      problem: problems.join(' '),
      solution: solutions.join(' '),
      learning: learnings.join(' '),
      supervisor_feedback: feedback.join(' '),
      status,
    });
    if (!certain) flags.push(`Task title for "${title.slice(0, 40)}…" was inferred from your first sentence. Please check it.`);
  }

  const first = activities[0];
  if (wordCount(text) < 25) questions.push('What specific part of the task did you work on?');
  if (first && !first.output) questions.push('What did you complete or produce by the end of the day?');
  if (activities.every((a) => !a.learning)) questions.push('What did you understand or learn from doing it?');
  if (activities.some((a) => a.problem && !a.solution)) questions.push('What happened after you tried to solve the problem?');
  if (activities.every((a) => a.tools.length === 0)) flags.push('No tools or technologies were mentioned. Add them only if you actually used any.');
  if (activities.every((a) => !a.problem)) flags.push('No problem was reported. Confirm "No problem encountered" if that is accurate; nothing will be invented.');
  return { activities, flags, questions: questions.slice(0, 2), source: 'offline' };
}
