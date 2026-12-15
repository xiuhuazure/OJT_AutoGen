/** Local writing rules for ordering and connecting recorded activities. */
import { decapitalize, ensurePeriod, stripTrailingPeriod, uniqueCaseInsensitive, wordCount } from './text';
import { properNounSet } from './lexicon';

const TOPICS: Record<string, RegExp> = {
  orientation: /\borientation\b/i,
  responsibilities: /\b(establish\w*|defin\w*|clarif\w*|work(?:ing|ed)? out)\b.*\b(roles?|objectives?|goals?|milestones?)\b/i,
  assignment: /\bassign(?:ing|ed)?\b.*\b(project|tasks?|work)\b/i,
  planning: /\b(?:plan(?:ning)?|draft)\b/i,
  discussion: /\b(?:discuss\w*|talk\w*)\b/i,
  testing: /\b(?:test\w*|checked)\b/i,
  troubleshooting: /\b(?:bug|error|issue|problem|fix(?:ed|ing)?)\b/i,
};

function topic(sentence: string): string {
  return Object.entries(TOPICS).find(([, pattern]) => pattern.test(sentence))?.[0] ?? '';
}

/** A closing reaction already recorded by the student can sit with their learning. */
export function isPersonalReaction(sentence: string): boolean {
  return /^I (?:also )?(?:felt|was (?:glad|proud|relieved|happy|nervous|frustrated|disappointed|excited|surprised)\b)\b/i.test(sentence);
}

/** Preserve the ongoing group action while giving the student a natural opening. */
function polishActivity(sentence: string): string {
  return sentence
    .replace(/^(?:I took part in|We were) creating (an? .+? plan\b|an? plan\b)/i, 'I worked with the group on $1')
    .replace(/^We were establishing (our )?roles\b/i, (_, owner) => 'We were working out ' + (owner ?? '') + 'roles')
    .replace(/^We were assigning the project\.$/i, 'Our work also included assigning the project.');
}

/** Split shared-subject ongoing actions, preserving group work and unfinished status.
 * Object lists (roles, goals and milestones) are not action boundaries.
 */
export function splitActivityClauses(sentence: string): string[] {
  const match = /^(I|We)\s+(was|were)\s+(.+?)[.!]?$/i.exec(sentence.trim());
  if (!match || /\b(not|never|might|may|would|will|if|unless)\b|[?"“”]/i.test(sentence)) return [sentence];
  const clauses = stripTrailingPeriod(match[3]).split(/,?\s+and\s+(?=(?:creating|establishing|defining|clarifying|assigning|reviewing|checking|testing|updating|preparing|discussing|planning|designing|developing|writing|researching)\b)/i);
  if (clauses.length < 2) return [sentence];
  const group = match[1].toLowerCase() === 'we';
  return clauses.map((clause, i) => ensurePeriod(group && i === 0
    ? `I took part in ${clause}`
    : `${group ? 'We were' : 'I was'} ${clause}`));
}

/** Group related facts, giving longer descriptions room to read as a story. */
export function developParagraphs(sentences: string[]): string[] {
  const groups: string[][] = [];
  const unique = uniqueCaseInsensitive(sentences);
  for (const sentence of unique) {
    const last = groups.at(-1);
    const key = topic(sentence);
    const previous = last ? last.map(topic).find(Boolean) : '';
    const samePlanningThread = previous === 'responsibilities' && key === 'assignment';
    const length = last ? wordCount(last.join(' ')) : 0;
    const topicChanged = key && previous && key !== previous && !samePlanningThread;
    if (!last || (groups.length < 3 && (topicChanged || (length >= 55 && !isPersonalReaction(sentence))))) {
      groups.push([sentence]);
    } else {
      last.push(sentence);
    }
  }
  return groups.map((paragraph, index) => {
    const lines = paragraph.map(polishActivity);
    if (index > 0 && groups[index - 1].some((s) => topic(s) === 'planning') && /^We were working out\b/.test(lines[0])) {
      lines[0] = lines[0].replace(/^We/, 'As part of that plan, we').replace(/ for this OJT\.$/i, '.');
    }
    return lines.join(' ');
  });
}

/** Learning fragments become reflection prose; complete statements retain their meaning. */
export function learningSentence(text: string): string {
  const t = stripTrailingPeriod(text.trim().replace(/^[-*•]\s*/, '').replace(/^(?:learnings?|reflection)\s*:\s*/i, ''))
    .replace(/\bis\s+(very\s+)?important step\b/gi, 'is a $1important step')
    .replace(/\bstep for creating\b/gi, 'step in creating')
    .replace(/^(?:(I (?:learned|learnt|realized|realised) that)\s+)?that\s+/i, (_, opener) => opener ? `${opener} ` : '');
  if (!t) return '';
  if (/^(I|We|My|Our)\b/i.test(t)) return ensurePeriod(t.replace(/^i\b/, 'I'));
  if (/^(learned|learnt|realized|realised|understood|discovered)\b/i.test(t)) return ensurePeriod(`I ${decapitalize(t)}`);
  if (/^(?:a |the )?importance of\b/i.test(t)) return ensurePeriod(`I learned about ${decapitalize(t)}`);
  if (/\b(is|are|can|helps?|requires?|comes?|gives?)\b/i.test(t)) return ensurePeriod(`I learned that ${decapitalize(t, properNounSet(['Gantt']))}`);
  return ensurePeriod(`I learned about ${t}`);
}
