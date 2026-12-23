/** Local writing rules for ordering and connecting recorded activities. */
import { decapitalize, ensurePeriod, stripTrailingPeriod, uniqueCaseInsensitive, wordCount } from './text';
import { properNounSet } from './lexicon';

const TOPICS: Record<string, RegExp> = {
  orientation: /\borientation\b/i,
  responsibilities: /\b(establish\w*|defin\w*|clarif\w*|work(?:ing|ed)? out)\b.*\b(roles?|objectives?|goals?|milestones?)\b/i,
  assignment: /\bassign(?:ing|ed)?\b.*\b(project|tasks?|work)\b/i,
  planning: /\b(?:plan(?:ning)?|draft)\b/i,
  discussion: /\b(?:discuss\w*|talk\w*)\b/i,
  feedback: /\b(?:advice|feedback)\b/i,
  layout: /\b(?:mock-?ups?|wireframes?)\b/i,
  prototype: /\bprototypes?\b/i,
  slides: /\b(?:Google (?:Deck )?Slides|slide decks?|presentation slides?)\b/i,
  script: /\b(?:presentation script|script (?:on how|for how) to present)\b/i,
  presentation: /\b(?:PDFs?|presentation|present(?:ing|ed)?)\b/i,
  testing: /\b(?:test\w*|checked)\b/i,
  troubleshooting: /\b(?:bug|error|issue|problem|fix(?:ed|ing)?)\b/i,
};

const PROGRESS_ACTION = /^(?:and\s+)?(polishing|finali[sz]ing|refining|revising|updating|checking|reviewing|testing|preparing|editing|organi[sz]ing|drafting|building|fixing|documenting|improving|practi[cs]ing|creating|reconciling|designing|researching|writing|reading|comparing|encoding|recording|collecting|sorting|configuring|debugging|validating|analy[sz]ing|installing|cleaning|verifying|observing|assisting|entering|tracking|mapping|training|setting|formatting|uploading)\s+(.+)$/i;

const REPORT_ACTIONS: Record<string, string> = {
  reporting: 'I reported on',
  presenting: 'I presented',
  demonstrating: 'I demonstrated',
  discussing: 'I took part in a discussion about',
  explaining: 'I explained',
};

export function normalizeProgressNote(sentence: string): string {
  if (/[?]$/.test(sentence)) return sentence;
  if (/^Providing (?:real[- ]world advi[cs]es?|practical advice)\.?$/i.test(sentence)) return 'Practical advice was also shared.';
  const report = /^(?:and\s+)?(reporting|presenting|demonstrating|discussing|explaining)\s+(?:(?:of|on|about)\s+)?(.+)$/i.exec(sentence);
  const match = PROGRESS_ACTION.exec(sentence);
  const fragment = report ?? match;
  if (!fragment || /\b(?:is|are|was|were|can|could|will|would|should|must|took|takes|helped|helps)\b/i.test(fragment[2])) return sentence;
  if (report) {
    const object = report[2]
      .replace(/^sprint plan,\s*goals\s+and milestones of projects(?=\.|$)/i, 'the sprint plan, project goals, and milestones')
      .replace(/^prototype\b/i, 'the prototype')
      .replace(/\bimprovements of the system\b/i, 'improvements to the system');
    return `${REPORT_ACTIONS[report[1].toLowerCase()]} ${object}`;
  }
  if (!match) return sentence;
  const object = match[2].replace(/\bGoogle Deck Slides\b/gi, 'Google Slides deck');
  return `I worked on ${decapitalize(match[1])} ${object}`;
}

/** Connect a project update to its demonstration and discussion when all three are recorded. */
function developProjectReview(key: string, lines: string[], topics: Set<string>): string[] {
  if (!topics.has('planning') || !topics.has('prototype') || !topics.has('discussion')) return lines;
  const [first, ...rest] = lines;
  if (key === 'planning' && /^I reported on the sprint plan, project goals, and milestones\.$/i.test(first)) {
    return [first, 'I used that part of the report to explain where the project was headed and how the sprint fit into the milestones we were working toward.', ...rest];
  }
  if (key === 'prototype' && /^I presented the prototype with the improvements\.$/i.test(first)) {
    return ['I presented the prototype to show the improvements we had made. Showing the changes in the prototype made it easier to connect the project update to what had actually changed in the system.', ...rest];
  }
  if (key === 'discussion' && /^I took part in a discussion about improvements to the system\.$/i.test(first)) {
    return [first, 'We looked at where the system could still be improved beyond the changes shown in the prototype.', ...rest];
  }
  return lines;
}

function topic(sentence: string): string {
  return Object.entries(TOPICS).find(([, pattern]) => pattern.test(sentence))?.[0] ?? '';
}

/** Fill out a short body by splitting at recorded sentence boundaries. */
function balanceGroups(groups: string[][], minimum: number): void {
  while (groups.length < minimum) {
    const splittable = groups
      .map((sentences, index) => ({ sentences, index, words: wordCount(sentences.join(' ')) }))
      .filter(({ sentences }) => sentences.length > 1)
      .sort((a, b) => b.words - a.words)[0];
    if (!splittable) break;
    const { sentences, index, words } = splittable;
    let split = 1;
    let prefixWords = wordCount(sentences[0]);
    while (split < sentences.length - 1 && prefixWords + wordCount(sentences[split]) / 2 < words / 2) {
      prefixWords += wordCount(sentences[split++]);
    }
    groups.splice(index, 1, sentences.slice(0, split), sentences.slice(split));
  }
}

function connectRecordedWork(lines: string[]): string {
  return lines.map((line, index) => {
    if (!index) return line;
    const previous = /^((?:I|We) (?:worked on|reviewed|checked|tested|updated))\b/.exec(lines[index - 1]);
    if (!previous || !line.startsWith(previous[1] + ' ')) return line;
    return line.replace(/^(I|We) /, '$1 also ');
  }).join(' ');
}

/** Combine unfinished work on the same item, without discarding details from longer notes. */
function combineRepeatedWork(sentences: string[]): string[] {
  const matches = sentences.map((sentence) => /^I worked on (polishing|refining|finali[sz]ing) ((?:the|my|our|a|an) [\w -]+)\.$/i.exec(sentence));
  const consumed = new Set<number>();
  return sentences.flatMap((sentence, index) => {
    if (consumed.has(index)) return [];
    const match = matches[index];
    if (!match || /^final/i.test(match[1])) return [sentence];
    const partner = matches.findIndex((other, i) => i > index && !consumed.has(i) && other && /^final/i.test(other[1]) && other[2].toLowerCase() === match[2].toLowerCase());
    if (partner < 0) return [sentence];
    consumed.add(partner);
    return [`I worked on ${match[1]} and finalizing ${match[2]}.`];
  });
}

/** Connect related presentation materials through their role in the recorded work. */
function presentationContext(key: string, lines: string[], topics: Set<string>): string[] {
  const [first = ''] = lines;
  if (!topics.has('slides') || !topics.has('script')) return lines;
  if (key === 'prototype' && /^I worked on (?:polishing|refining) and finalizing (?:the|my|our) prototype\.$/i.test(first)) {
    return [first, 'The prototype was the work I would show. Polishing it was part of preparing something I could present alongside the slides and script.', ...lines.slice(1)];
  }
  if (key === 'slides' && /^I worked on (?:polishing|refining) /i.test(first)) {
    return [first, 'While the prototype showed the work itself, the slides would help me walk through it during the presentation.', ...lines.slice(1)];
  }
  if (key === 'script' && /^I worked on finali[sz]ing (?:the|my|our) script on how to present it\.$/i.test(first)) {
    return ['I also worked on finalizing the script I would use to present the work. While the slides covered what I would show, the script was where I worked out how I would explain it.', ...lines.slice(1)];
  }
  return lines;
}

/** A closing reaction already recorded by the student can sit with their learning. */
export function isPersonalReaction(sentence: string): boolean {
  return /^(?:I (?:also )?(?:feel|felt)\b|I(?: was| am|['’]m)\s+(?:tired|glad|proud|relieved|happy|nervous|frustrated|disappointed|excited|surprised)\b)/i.test(sentence);
}

/** Preserve the ongoing group action while giving the student a natural opening. */
function polishActivity(sentence: string): string {
  return sentence
    .replace(/^(?:I took part in|We were) creating (an? .+? plan\b|an? plan\b)/i, 'I worked with the group on $1')
    .replace(/^We were establishing (our )?roles\b/i, (_, owner) => 'We were working out ' + (owner ?? '') + 'roles')
    .replace(/^We were assigning the project\.$/i, 'Our work also included assigning the project.');
}

/** Develop the purpose of recorded design work without claiming it was finished. */
function developDesignParagraph(lines: string[], key: string, hasLayout: boolean): string[] {
  return lines.flatMap((sentence) => {
    if (key === 'layout' && /^(I|We) (?:am|are|was|were) (?:creating|making|drafting|working on) (?:a |the )(?:mock-?up and (?:a )?wireframe|wireframe and (?:a )?mock-?up)\.$/i.test(sentence)) {
      const group = /^we\b/i.test(sentence);
      return [
        group ? 'I worked with the group on a mockup and a wireframe.' : 'I worked on a mockup and a wireframe.',
        'The wireframe gave the layout a basic structure, while the mockup showed how the proposed design could look. This gave the design a more concrete form while the work was still in progress.',
      ];
    }
    if (key === 'prototype' && /^(I|We) (?:am|are|was|were) (?:creating|making|building|working on) (?:a |the )prototype to (?:visualize|visualise|show) the proposed features and functions\.$/i.test(sentence)) {
      const subject = /^we\b/i.test(sentence) ? 'we' : 'I';
      const opening = hasLayout ? 'Alongside the layout work, ' : '';
      const actor = opening ? subject : subject === 'we' ? 'We' : 'I';
      return [`${opening}${actor} worked on a prototype to show the proposed features and functions. The prototype helped give a clearer picture of how those ideas could work in the system and how the planned functions could fit into the design.`];
    }
    return [sentence];
  });
}

function polishPresentation(sentence: string): string {
  const handoff = /^(?:(I|We) (?:am|are|was|were) )?(?:creating|preparing|making)(?: also)? the (PDFs?|PDF files?) that (I|we) (?:will|would) give to (.+)\.$/i.exec(sentence);
  if (handoff) {
    const [, actor, files, giver, recipient] = handoff;
    return `${(actor ?? giver).toLowerCase() === 'we' ? 'We' : 'I'} also worked on preparing the ${files} to give to ${recipient}.`;
  }
  const presentation = /^And the PDF to present on (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\.$/i.exec(sentence);
  return presentation ? `There was also a PDF to prepare for the presentation on ${presentation[1]}. Preparing that material was part of getting the work ready to present.` : sentence;
}

/** Develop a planning thread by connecting scope, responsibilities and milestones.
 * Only consume clauses whose full meaning is covered by the prose below.
 */
function planningStory(sentences: string[]): string[] | undefined {
  const [opening, responsibilities = '', assignment = '', ...context] = sentences;
  const scope = /^(?:I took part in|We were) (?:creating|preparing|drafting) a project plan for (?:the full (\d+) hours of OJT|(?:our|my) OJT)\.$/i.exec(opening ?? '');
  const details = /^We were (?:establishing|defining|clarifying|setting|working out) (?:our )?([a-z, ]+?)(?: for this OJT)?\.$/i.exec(responsibilities);
  const planningTerms = details?.[1].toLowerCase().split(/\s*,\s*|\s+and\s+/).map((term) => term.replace(/^and\s+/, '')) ?? [];
  const hasRolesAndMilestones = planningTerms.includes('roles') && planningTerms.includes('milestones');
  const hasGoals = planningTerms.includes('goals') || planningTerms.includes('objectives');
  const onlyKnownTerms = planningTerms.every((term) => ['roles', 'milestones', 'goals', 'objectives'].includes(term));
  const wasAssigning = /^We were (?:assigning the project|working on the project assignment)\.$/i.test(assignment);
  if (!scope || !hasRolesAndMilestones || !hasGoals || !onlyKnownTerms || !wasAssigning) return;

  const coverage = scope[1] ? `all ${scope[1]} hours of our training` : 'our OJT work';
  return [
    `I spent part of my OJT day working with the group on a project plan that would cover ${coverage}. As we put it together, we were thinking about the work ahead and how to give it enough structure to guide us during training.`,
    'Part of putting the plan together was working out our roles and deciding what we wanted to achieve. We were looking at who would be responsible for different parts of the work and how those responsibilities would fit with the objectives we were setting for the project.',
    [
      'Alongside the roles and goals, we were setting milestones and working out the project assignment. That part of the plan tied the work we were assigning to the progress we wanted to make during our training.',
      ...context,
    ].join(' '),
  ];
}

const MEETING_AGENDA = {
  schedule: /^(?:OJT |training )?schedules?$/i,
  newFeatures: /^new features?$/i,
  improvements: /^(?:improved features?|(?:feature )?improvements|improvements? to existing features)$/i,
  sprints: /^sprint (?:development )?(?:process|workflow)$/i,
  chart: /^(?:sprint )?Gantt chart$/i,
};

/** Turn a recorded agenda into a meeting account, retaining any extra notes. */
function meetingStory(sentences: string[]): string[] | undefined {
  const [meeting = '', agenda = '', ...context] = sentences;
  if (!/^(?:I|We) (?:had|attended|joined|held|took part in) (?:a|the) meeting\b[^?]*\.$/i.test(meeting)) return;
  const list = /^We (?:planned|were planning) (.+)\.$/i.exec(agenda);
  if (!list) return;

  const items = list[1].split(/\s*,\s*|\s+and\s+/i).map((item) => item.replace(/^(?:and\s+)?(?:the\s+)?/i, ''));
  const topics = items.map((item) => Object.entries(MEETING_AGENDA).find(([, pattern]) => pattern.test(item))?.[0]);
  if (topics.includes(undefined) || new Set(topics).size < 3) return;

  const opening = meeting.replace(/^We had a meeting without ([^,]+), with (?:my )?(\d+|two|three|four|five) (OJT colleagues|colleagues|teammates)\.$/i,
    (_, absent, count, peers) => `I met with ${count === '2' ? 'two' : count} of my ${peers} without ${absent} present.`);
  const features = topics.includes('newFeatures') && topics.includes('improvements')
    ? 'We were planning both new features and changes to the ones already in place. That gave us two kinds of work to account for as we put the plan together.'
    : topics.includes('newFeatures') ? 'We also planned the new features, so the plan covered what we wanted to add.'
    : topics.includes('improvements') ? 'We also went over the improvements we wanted to make to the existing features.' : '';
  const schedule = topics.includes('schedule') ? 'We worked on the OJT schedule to give the work a place within our training time.' : '';
  const sprints = topics.includes('sprints') ? 'We also worked through how development would be organized into sprints. This part of the plan was about how we would carry out the work in stages.' : '';
  const chart = topics.includes('chart') ? 'The Gantt chart was part of that planning. It gave us a way to lay out the work against the timeline and see where each part would fit.' : '';
  return [
    [opening, 'The meeting was a chance for me to work through the plan with the people I was training with.', schedule].filter(Boolean).join(' '),
    features,
    [sprints, chart, ...context].filter(Boolean).join(' '),
  ].filter(Boolean);
}

/** Split shared-subject ongoing actions, preserving group work and unfinished status.
 * Object lists (roles, goals and milestones) are not action boundaries.
 */
export function splitActivityClauses(sentence: string): string[] {
  const match = /^(I|We)\s+(was|were)\s+(.+?)[.!]?$/i.exec(sentence.trim());
  if (!match || /\b(not|never|might|may|would|will|if|unless)\b|[?"“”]/i.test(sentence)) return [sentence];
  const clauses = stripTrailingPeriod(match[3]).split(/,?\s+and\s+(?=(?:creating|establishing|defining|clarifying|assigning|reviewing|checking|testing|updating|preparing|discussing|planning|designing|developing|writing|researching|setting)\b)/i);
  if (clauses.length < 2) return [sentence];
  const group = match[1].toLowerCase() === 'we';
  return clauses.map((clause, i) => ensurePeriod(group && i === 0
    ? `I took part in ${clause}`
    : `${group ? 'We were' : 'I was'} ${clause}`));
}

/** Group related facts, giving longer descriptions room to read as a story. */
export function developParagraphs(sentences: string[], minimum = 0): string[] {
  const groups: string[][] = [];
  const unique = combineRepeatedWork(uniqueCaseInsensitive(sentences.map(normalizeProgressNote)));
  const planned = meetingStory(unique) ?? planningStory(unique);
  if (planned) return planned;
  const topics = new Set(unique.map(topic));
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
  balanceGroups(groups, Math.min(3, minimum, unique.length));
  return groups.map((paragraph, index) => {
    const key = paragraph.map(topic).find(Boolean) ?? '';
    const hadLayout = groups.slice(0, index).some((group) => group.some((sentence) => topic(sentence) === 'layout'));
    const design = developDesignParagraph(paragraph.map(polishActivity), key, hadLayout);
    const lines = developProjectReview(key, presentationContext(key, design, topics), topics);
    if (key === 'presentation') return lines.map(polishPresentation).join(' ');
    if (index > 0 && groups[index - 1].some((s) => topic(s) === 'planning') && /^We were working out\b/.test(lines[0])) {
      lines[0] = lines[0].replace(/^We/, 'As part of that plan, we').replace(/ for this OJT\.$/i, '.');
    }
    return connectRecordedWork(lines);
  });
}

/** Learning fragments become reflection prose; complete statements retain their meaning. */
export function learningSentence(text: string): string {
  const t = stripTrailingPeriod(text.trim().replace(/^[-*•]\s*/, '').replace(/^(?:learnings?|reflection)\s*:\s*/i, ''))
    .replace(/^I learned that in (?:the )?real world is very different from school and you need to be a risk taker$/i, 'I learned that working on a real project is different from working on school assignments. It also made me think about the importance of being willing to take calculated risks')
    .replace(/^I learn (?=how\b|that\b|about\b)/i, 'I learned ')
    .replace(/^I['’]m tired today because (we|I) accomplish a lot today$/i, 'I felt tired by the end of the day because $1 had gotten a lot done')
    .replace(/^I (?:feel|felt) (?:so |very )?collaborated today with my (colleagues|teammates)$/i, 'I felt that I worked well with my $1 today')
    .replace(/\bis\s+(very\s+)?important step\b/gi, 'is a $1important step')
    .replace(/\bstep for creating\b/gi, 'step in creating')
    .replace(/^(?:(I (?:learned|learnt|realized|realised) that)\s+)?that\s+/i, (_, opener) => opener ? `${opener} ` : '');
  if (!t) return '';
  if (/^(?:(?:Today|Looking back|By the end of the day),\s*)?(?:I|We|My|Our)\b/i.test(t)) return ensurePeriod(t.replace(/^i\b/, 'I'));
  if (/^(learned|learnt|realized|realised|understood|discovered)\b/i.test(t)) return ensurePeriod(`I ${decapitalize(t)}`);
  if (/^(?:a |the )?importance of\b/i.test(t)) return ensurePeriod(`I learned about ${decapitalize(t)}`);
  if (/\b(is|are|can|helps?|requires?|comes?|gives?)\b/i.test(t)) return ensurePeriod(`I learned that ${decapitalize(t, properNounSet(['Gantt']))}`);
  return ensurePeriod(`I learned about ${t}`);
}
