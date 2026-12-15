/**
 * Narrative Journal Composer — OFFLINE deterministic version.
 *
 * Builds first-person, past-tense journal prose from the student's OWN
 * sentences plus their confirmed structured facts. It never adds events,
 * feelings, dialogue, causes, results, or praise. It reorganizes, groups
 * into paragraphs, fixes fragments ("Fixed the navbar" → "I fixed the
 * navbar"), varies repeated openings, and attaches confirmed facts that the
 * note did not already mention. Detailed mode groups activity topics and adds
 * short explanations of their purpose. No AI provider is used.
 */
import { properNounSet } from './lexicon';
import { developParagraphs, learningSentence, splitActivityClauses } from './ruleWriting';
import {
  capitalize, contentWords, decapitalize, ensurePeriod, joinList, overlapRatio, splitLines, splitParagraphs, splitSentences,
  stripTrailingPeriod, toFirstPersonClause, uniqueCaseInsensitive, wordCount,
} from './text';

export interface ComposeFacts {
  title: string;
  description?: string;
  tools: string;
  output: string;
  problem: string;
  solution: string;
  learning: string;
  supervisor_feedback: string;
  no_problem_confirmed?: boolean;
}

export interface ComposeInput {
  note: string;
  learnings?: string;
  facts: ComposeFacts[];
  detail: 'concise' | 'standard' | 'detailed';
  /** first few words of other days' narratives in the same week, to avoid identical openings */
  otherOpenings?: string[];
  /** stable variation seed (e.g. day number) */
  seed?: number;
}

export interface ComposeResult {
  narrative: string;
  reflection: string;
  flags: string[];
}

const PROBLEM_RE = /\b(problem|issue|error|bug|difficult\w*|challeng\w*|struggl\w*|encounter\w*|fail\w*|couldn['’]?t|could not|did not work|didn['’]?t work|not working|broken|stuck)\b/i;
const SOLUTION_RE = /\b(resolv\w*|solv\w*|workaround|managed to|to address|to fix|after (review|check|ask|read|consult|research|debug|test)\w*)\b/i;
const LEARN_RE = /\b(learn\w*|understood|realiz\w*|realis\w*|discover\w*|became familiar|gained (an )?understanding|insight)\b/i;
const TOOLS_ONLY_RE = /^(?:today,?\s*)?(?:i\s+)?(?:used|was using|utilized|made use of)\b/i;
const SEQUENCE_RE = /\b(then|after(wards)?|later|next|finally|first|before|in the (morning|afternoon)|by the end)\b/i;

const CASUAL_FIXES: Array<[RegExp, string]> = [
  [/^\s*(so|basically|okay so|ok so|anyway|well|like),?\s+/i, ''],
  [/\bgonna\b/gi, 'going to'],
  [/\bwanna\b/gi, 'want to'],
  [/\bkinda\b/gi, 'somewhat'],
  [/\bsorta\b/gi, 'somewhat'],
  [/\blol\b|\bhaha+\b/gi, ''],
  [/\bu\b/g, 'you'],
  [/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ''],
  [/\s{2,}/g, ' '],
  [/\s+([,.;:!?])/g, '$1'],
  [/!+/g, '.'],
];

export function normalizeSentence(s: string, pn = properNounSet()): string {
  let t = s.trim();
  const welcome = /^(?:OJT\s+)?(?:(Zoom|Google Meet|Teams|online)\s+)?orientation\s+and\s+welcoming\s+to\s+(.+?)\s+and\s+owner\s+introduction[.!]?$/i.exec(t);
  if (welcome) return `I joined the OJT orientation${welcome[1] ? ` ${welcome[1].toLowerCase() === 'online' ? 'online' : `on ${welcome[1]}`}` : ''}, where I was welcomed to ${welcome[2]} and introduced to the owner.`;
  t = t.replace(/^talk(?:ed)?\s+about\s+/i, 'I discussed ')
    .replace(/^introduced\s+ourselves\b/i, 'We introduced ourselves')
    .replace(/^first day[.!]?$/i, 'This was my first day of OJT')
    .replace(/^online orientation[.!]?$/i, 'I attended an online orientation')
    .replace(/^what\s+(?:are|were)\s+(?:the\s+)?/i, 'I considered questions about ')
    .replace(/tasks\/projects/gi, 'tasks and projects')
    .replace(/expectations on work/gi, 'work expectations')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\(([^)]*sprints?)\s+per\s+milestones\)/gi, ', including $1 linked to milestones')
    .replace(/\s+,/g, ',');
  t = t.replace(/^first\s+online\s+(?:meet(?:ing)?\s+)?orientation[.!]?$/i, 'I attended my first online orientation meeting')
    .replace(/^start\s+the\s+initial\s+draft\s+of\s+planning\s+for\s+(.+?)[.!]?$/i, 'I started an initial plan for $1')
    .replace(/^discussed\s+about\s+/i, 'I discussed ');
  const actions: Record<string, string> = { start: 'started', plan: 'planned', draft: 'drafted', check: 'checked', fix: 'fixed', review: 'reviewed', update: 'updated', test: 'tested', attend: 'attended', discuss: 'discussed', create: 'created', develop: 'developed', research: 'researched', design: 'designed', write: 'wrote', prepare: 'prepared' };
  t = t.replace(/^(start|plan|draft|check|fix|review|update|test|attend|discuss|create|develop|research|design|write|prepare)\s+/i, (_, verb: string) => `I ${actions[verb.toLowerCase()]} `);
  for (const [re, rep] of CASUAL_FIXES) t = t.replace(re, rep);
  t = t.replace(/\bi\b/g, 'I').replace(/\bim\b/gi, "I'm");
  t = t.replace(/^today\s+(?=I\b)/i, 'Today, ');
  t = t.replace(/\bthe whole (\d+ hours)\b/gi, 'the full $1');
  t = toFirstPersonClause(t, pn);
  t = capitalize(t.trim());
  return ensurePeriod(t);
}

const VARIANT_OPENERS = ['During the day,', 'On this training day,', 'For this day,', 'Throughout the day,'];

function openingKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).slice(0, 3).join(' ');
}

function varyOpening(first: string, others: string[], seed: number): string {
  const key = openingKey(first);
  const clash = others.some((o) => openingKey(o) === key);
  if (!clash) return first;
  const m = /^(Today|This day),?\s+(.*)$/i.exec(first);
  const body = m ? m[2] : first;
  for (let i = 0; i < VARIANT_OPENERS.length; i++) {
    const op = VARIANT_OPENERS[(seed + i) % VARIANT_OPENERS.length];
    const candidate = `${op} ${/^I\b/.test(body) ? body : decapitalize(body)}`;
    if (!others.some((o) => openingKey(o) === openingKey(candidate))) return candidate;
  }
  return first;
}

function covered(fact: string, narrative: string): boolean {
  if (!fact.trim()) return true;
  return overlapRatio(fact, narrative) >= 0.6;
}

function asClause(text: string): string {
  return decapitalize(stripTrailingPeriod(text.trim()));
}

/** Sentences of a note; bulleted or numbered lines become separate sentences (markers removed). */
export function noteSentences(note: string): string[] {
  return splitLines(note).flatMap((line) => splitSentences(line)).flatMap(splitActivityClauses);
}

export function composeDailyNarrative(input: ComposeInput): ComposeResult {
  const flags: string[] = [];
  const pn = properNounSet(input.facts.flatMap((f) => f.tools.split(',')));
  const note = input.note.trim();
  const sentences = noteSentences(note)
    .map((s) => normalizeSentence(s, pn))
    .filter((s) => wordCount(s) > 0);

  const toolsField = uniqueCaseInsensitive(input.facts.flatMap((f) => f.tools.split(/,|;/)));
  const actions: string[] = [];
  const challenge: string[] = [];
  const learning: string[] = [];
  const toolSentences: string[] = [];
  // Keep the student's chronology: sentences before the first problem stay in the
  // first paragraph; from the first problem onward they form the second paragraph.
  let inChallenge = false;
  for (const s of sentences) {
    if (LEARN_RE.test(s) && !PROBLEM_RE.test(s)) learning.push(s);
    else if (PROBLEM_RE.test(s) && !inChallenge) {
      inChallenge = true;
      challenge.push(s);
    } else if (inChallenge) challenge.push(s);
    else if (SOLUTION_RE.test(s) && !actions.length) challenge.push(s);
    else if (TOOLS_ONLY_RE.test(s)) toolSentences.push(s);
    else actions.push(s);
  }

  // Tools: keep the student's own sentence unless concise mode and tools are in the structured field.
  if (!(input.detail === 'concise' && toolsField.length)) actions.push(...toolSentences);

  let all = [...actions, ...challenge, ...learning].join(' ');
  const additions: { actions: string[]; challenge: string[] } = { actions: [], challenge: [] };

  for (const f of input.facts) {
    if (f.title && !covered(f.title, all)) additions.actions.push(normalizeSentence(f.title, pn));
    if (f.description && !covered(f.description, all)) additions.actions.push(...noteSentences(f.description).map((s) => normalizeSentence(s, pn)));
    if (input.detail !== 'concise') {
      const toolsList = uniqueCaseInsensitive(f.tools.split(/,|;/));
      const missingTools = toolsList.filter((t) => !all.toLowerCase().includes(t.toLowerCase()));
      if (missingTools.length && missingTools.length === toolsList.length) {
        additions.actions.push(`For this work, I used ${joinList(missingTools)}.`);
      }
      if (f.output && !covered(f.output, all)) {
        const o = toFirstPersonClause(stripTrailingPeriod(f.output), pn);
        additions.actions.push(/^I\b/.test(o) ? ensurePeriod(o) : `My work resulted in ${asClause(f.output)}.`);
      }
    }
    if (f.problem && !covered(f.problem, all)) {
      additions.challenge.push(ensurePeriod(`During the work, ${asClause(f.problem)}`));
    }
    if (f.solution && !covered(f.solution, all)) {
      const sol = toFirstPersonClause(stripTrailingPeriod(f.solution), pn);
      additions.challenge.push(ensurePeriod(/^I\b/.test(sol) ? `To work on this, ${sol}` : `To work on this, ${asClause(sol)}`));
    }
    if (input.detail === 'detailed' && f.supervisor_feedback && !covered(f.supervisor_feedback, all)) {
      additions.actions.push(ensurePeriod(capitalize(f.supervisor_feedback.trim())));
    }
    all += ' ' + [...additions.actions, ...additions.challenge].join(' ');
  }

  const p1 = [...actions, ...additions.actions];
  const p2 = [...challenge, ...additions.challenge];
  if (p1.length === 0 && p2.length === 0 && learning.length === 0) {
    return { narrative: '', reflection: '', flags: ['There is not enough information to write a journal entry. Add notes about what you did.'] };
  }
  if (p1.length) p1[0] = varyOpening(p1[0], input.otherOpenings ?? [], input.seed ?? 0);
  else if (p2.length) p2[0] = varyOpening(p2[0], input.otherOpenings ?? [], input.seed ?? 0);

  const paragraphs: string[] = [];
  const shortDay = p1.length + p2.length + learning.length <= 3 || input.detail === 'concise';
  if (input.detail === 'detailed') {
    paragraphs.push(...developParagraphs([...p1, ...p2], input.seed));
  } else if (shortDay) {
    paragraphs.push([...p1, ...p2, ...(input.detail === 'concise' ? [] : learning)].join(' '));
  } else {
    if (p1.length) paragraphs.push(p1.join(' '));
    if (p2.length) paragraphs.push(p2.join(' '));
    if (learning.length) {
      if (paragraphs.length && learning.length === 1) paragraphs[paragraphs.length - 1] += ` ${learning[0]}`;
      else paragraphs.push(learning.join(' '));
    }
  }

  // Reflection for "Knowledge and Skills Acquired": only from confirmed learning facts or learning sentences.
  const learnFacts = uniqueCaseInsensitive([
    ...noteSentences(input.learnings ?? ''),
    ...input.facts.map((f) => f.learning).filter(Boolean), ...learning,
  ]);
  let reflection = '';
  if (learnFacts.length) {
    const parts = learnFacts.filter((l, i, all) => !all.slice(0, i).some((p) => overlapRatio(l, p) > 0.85)).map(learningSentence);
    reflection = parts.map((part, i) => i > 0 ? part.replace(/^I learned that /, 'I also learned that ').replace(/^I learned about /, 'I also learned about ') : part).join(' ');
  } else if (learning.length) {
    reflection = learning.join(' ');
  } else {
    flags.push('No learning was recorded. Add what you learned; OJT AutoGen will not invent a reflection.');
  }

  const narrative = paragraphs.map((p) => p.replace(/\s{2,}/g, ' ').trim()).filter(Boolean).join('\n\n');
  if (wordCount(narrative) < 25) flags.push('This entry is short. You may add more detail from your day if available.');
  for (const f of input.facts) {
    if (!f.problem && !f.no_problem_confirmed) {
      flags.push('Confirm whether any problem was encountered. If none, tick "No problem encountered" so N/A can be used.');
      break;
    }
  }
  return { narrative, reflection, flags };
}

// ---------------------------------------------------------------------------
// Offline rewrite actions. All preserve the same underlying facts and are
// presented as a preview; the student decides whether to apply them.

export type RewriteAction = 'concise' | 'natural' | 'detail' | 'transitions' | 'restore';

export interface RewriteResult {
  text: string;
  changed: boolean;
  note: string;
}

export function rewriteOffline(action: RewriteAction, current: string, input: ComposeInput): RewriteResult {
  if (action === 'restore') {
    const pn = properNounSet();
    const text = splitParagraphs(input.note)
      .map((p) => noteSentences(p).map((s) => normalizeSentence(s, pn)).join(' '))
      .join('\n\n');
    return { text, changed: text !== current, note: 'Restored your original wording (with only capitalization and punctuation normalized).' };
  }
  if (action === 'detail') {
    const r = composeDailyNarrative({ ...input, detail: 'detailed' });
    return { text: r.narrative, changed: r.narrative !== current, note: 'Added confirmed details from your notes and structured facts. Nothing new was invented.' };
  }
  if (action === 'concise') {
    const pn = properNounSet();
    const sentences = splitParagraphs(current).flatMap((p) => splitSentences(p));
    const kept: string[] = [];
    for (const s of sentences) {
      if (TOOLS_ONLY_RE.test(s) && input.facts.some((f) => f.tools.trim())) continue;
      if (kept.some((k) => overlapRatio(s, k) > 0.75)) continue;
      kept.push(normalizeSentence(s, pn));
    }
    const max = Math.max(3, Math.ceil(kept.length * 0.7));
    const text = kept.slice(0, max).join(' ');
    return { text, changed: text !== current, note: 'Removed repeated and list-like sentences. Review that no important fact was dropped.' };
  }
  if (action === 'natural') {
    const pn = properNounSet();
    const paras = splitParagraphs(current).map((p) => splitSentences(p).map((s) => normalizeSentence(s, pn)));
    // Reduce monotonous "I ..." starts by merging short consecutive action sentences.
    const out = paras.map((ss) => {
      const merged: string[] = [];
      for (const s of ss) {
        const prev = merged[merged.length - 1];
        if (prev && /^I\s+\w+ed\b/.test(prev) && /^I\s+\w+ed\b/.test(s) && wordCount(prev) + wordCount(s) < 26) {
          merged[merged.length - 1] = `${stripTrailingPeriod(prev)}, and ${decapitalize(s.replace(/^I\s+/, ''))}`;
        } else merged.push(s);
      }
      return merged.join(' ');
    });
    const text = out.join('\n\n');
    return { text, changed: text !== current, note: 'Smoothed casual phrasing and merged short repetitive sentences. Offline mode makes conservative changes only.' };
  }
  // transitions
  const paras = splitParagraphs(current);
  if (!SEQUENCE_RE.test(input.note)) {
    if (paras.length > 1 && !/^(During|To address|After|Later|While)\b/.test(paras[1])) {
      paras[1] = `In the course of this work, ${decapitalize(paras[1])}`;
      return { text: paras.join('\n\n'), changed: true, note: 'Added a linking phrase between paragraphs. Your note did not state an order of events, so no sequence was implied.' };
    }
    return { text: current, changed: false, note: 'Your note does not describe an order of events, so no chronological transitions were added (to avoid implying a sequence that did not happen).' };
  }
  const sentences = paras.map((p) => splitSentences(p));
  const transitions = ['After that,', 'Later,', 'I then'];
  let ti = 0;
  const out = sentences.map((ss) =>
    ss
      .map((s, i) => {
        if (i === 0 || ti >= transitions.length || !/^I\s/.test(s) || SEQUENCE_RE.test(s.split(/\s+/).slice(0, 3).join(' '))) return s;
        const t = transitions[ti++];
        return t === 'I then' ? s.replace(/^I\s+/, 'I then ') : `${t} ${s}`;
      })
      .join(' '),
  );
  const text = out.join('\n\n');
  return { text, changed: text !== current, note: 'Added transitions where your note indicates a sequence of events.' };
}

export function firstWords(text: string, n = 4): string {
  return contentWords(text).length ? text.trim().split(/\s+/).slice(0, n).join(' ') : '';
}
