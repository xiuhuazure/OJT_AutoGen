/** Local writing rules. Explanations describe an activity's purpose, never an invented event. */
import { decapitalize, ensurePeriod, stripTrailingPeriod, uniqueCaseInsensitive, wordCount } from './text';
import { properNounSet } from './lexicon';

const TOPICS: Array<{ key: string; match: RegExp; purpose: string[] }> = [
  { key: 'orientation', match: /\borientation\b/i, purpose: [
    'The orientation was an introduction to my training and the work ahead.',
    'This was the introductory part of my training, before moving into the assigned work.',
  ] },
  { key: 'planning', match: /\b(plan(?:ning)?|draft)\b.*\b(system|project|improvement|development)\b|\b(system|project|development)\b.*\b(plan|planning|draft)\b|\binitial plan\b/i, purpose: [
    'A plan gives the work a direction before development begins. It helps put the proposed activities in order and provides a basis for deciding what needs attention.',
    'Planning provides a way to organize a project before moving into development. It gives the proposed work a starting point while leaving room for later changes.',
  ] },
  { key: 'responsibilities', match: /\b(establish\w*|defin\w*|clarif\w*|discuss\w*)\b.*\b(roles?|objectives?|goals?|milestones?)\b/i, purpose: [
    'The roles concerned the responsibilities within the work, while the objectives and goals described what the project was meant to achieve. Milestones provide points for tracking progress along the way.',
    'Setting out roles and goals gives the planning work a more specific focus. Roles relate to responsibilities, while goals describe the direction of the work.',
  ] },
  { key: 'assignment', match: /\bassign(?:ing|ed)?\b.*\b(project|tasks?|work)\b/i, purpose: [
    'The assignment concerned the work to be taken on. A project assignment gives a specific focus to the tasks that need attention.',
    'This part of the work concerned the project assignment. Establishing an assignment helps connect a project with the work that needs to be carried out.',
  ] },
  { key: 'discussion', match: /\b(discuss\w*|talk\w*)\b.*\b(projects?|tasks?|expectations|deliverables)\b/i, purpose: [
    'The discussion concerned the work expected during my training. Going over an assignment provides context for the tasks ahead and the expectations that come with them.',
    'This part of the day focused on the work and its expectations. The discussion was a step toward preparing for the assignments ahead.',
  ] },
  { key: 'testing', match: /\b(test(?:ed|ing)?|checked)\b.*\b(form|input|validation|login|feature|page|application)\b/i, purpose: [
    'Checking how a feature behaves is part of comparing it with what it is meant to do. This gives testing a practical place in reviewing an application.',
    'These checks relate to how the feature behaves when it is used. Testing provides a way to examine that behavior while reviewing the application.',
  ] },
  { key: 'debugging', match: /\b(debugg\w*|fix(?:ed|ing)?|resolv\w*)\b.*\b(bug|error|issue|problem)\b/i, purpose: [
    'Work on an issue focuses on the affected part of the system. A correction to that part still needs to be considered separately from the rest of the project.',
    'This work concerned a specific issue in the system. Addressing that issue was separate from completing the whole project.',
  ] },
];

function topic(sentence: string): string {
  return TOPICS.find((t) => t.match.test(sentence))?.key ?? '';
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

/** Group source-specific topics, preserve order, and cap the body at three paragraphs. */
export function developParagraphs(sentences: string[], seed = 0): string[] {
  const unique = uniqueCaseInsensitive(sentences).filter(Boolean);
  const groups: string[][] = [];
  for (const sentence of unique) {
    const last = groups.at(-1);
    const key = topic(sentence);
    const previous = last ? topic(last[0]) : '';
    const newTopic = key && previous && key !== previous;
    if (!last || (groups.length < 3 && (newTopic || (last.length >= 2 && key !== previous)))) groups.push([sentence]);
    else last.push(sentence);
  }
  // Separate distinct short notes instead of one long list-like paragraph.
  if (groups.length === 1 && unique.length >= 3) {
    groups.splice(0, 1, ...Array.from({ length: Math.min(3, unique.length) }, () => [] as string[]));
    unique.forEach((s, i) => groups[Math.min(groups.length - 1, Math.floor(i * groups.length / unique.length))].push(s));
  }
  const explained = new Set<string>();
  return groups.map((sentences, index) => {
    const connected: string[] = [];
    for (const sentence of sentences) {
      const previous = connected.at(-1);
      if (previous && /^I\b/.test(previous) && /^I\b/.test(sentence) && wordCount(previous) + wordCount(sentence) < 35 && !/\band I\b/.test(previous)) {
        connected[connected.length - 1] = `${stripTrailingPeriod(previous)}, and ${sentence}`;
      } else connected.push(sentence);
    }
    let paragraph = connected.join(' ');
    const rule = TOPICS.find((t) => sentences.some((s) => t.match.test(s)));
    // Never expand a negated, hypothetical, question, or unfinished fragment into an assertion.
    const safe = sentences.some((s) => rule?.match.test(s) && /^(I\b|We\b|Today, (?:I|we)\b)/i.test(s) && !/\b(not|never|no|might|may|would|will|cancelled|canceled)\b|\?/i.test(s));
    if (rule && safe && !explained.has(rule.key) && wordCount(paragraph) < 95) {
      // Definitions of specific planning terms need those terms in the source.
      const options = rule.key === 'responsibilities'
        ? rule.purpose.filter((p) => ['roles', 'objectives', 'goals', 'milestones'].every((term) => !new RegExp(`\\b${term}\\b`, 'i').test(p) || new RegExp(`\\b${term}\\b`, 'i').test(paragraph)))
        : rule.purpose;
      if (options.length) paragraph += ' ' + options[(Math.abs(seed) + index) % options.length];
      explained.add(rule.key);
    }
    return paragraph;
  });
}

/** Learning fragments become reflection prose; complete statements retain their meaning. */
export function learningSentence(text: string): string {
  const t = stripTrailingPeriod(text.trim().replace(/^[-*•]\s*/, '').replace(/^(?:learnings?|reflection)\s*:\s*/i, ''))
    .replace(/\bis\s+(very\s+)?important step\b/gi, 'is a $1important step')
    .replace(/\bstep for creating\b/gi, 'step in creating');
  if (!t) return '';
  if (/^(I|We|My|Our)\b/i.test(t)) return ensurePeriod(t.replace(/^i\b/, 'I'));
  if (/^(learned|learnt|realized|realised|understood|discovered)\b/i.test(t)) return ensurePeriod(`I ${decapitalize(t)}`);
  if (/^(?:a |the )?importance of\b/i.test(t)) return ensurePeriod(`I learned about ${decapitalize(t)}`);
  if (/\b(is|are|can|helps?|requires?|comes?|gives?)\b/i.test(t)) return ensurePeriod(`I learned that ${decapitalize(t, properNounSet(['Gantt']))}`);
  return ensurePeriod(`I learned about ${t}`);
}
