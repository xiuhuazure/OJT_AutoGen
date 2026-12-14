import { normalizeSentence, noteSentences } from './compose';
import { overlapRatio, splitParagraphs, splitSentences, wordCount } from './text';

/** Context describes the recorded kind of work, never extra events or results. */
const CONTEXT: Array<{ match: RegExp; prose: string; insight: string }> = [
  { match: /orientation/i,
    prose: 'This was the opening part of my OJT experience, before moving further into the work itself. An orientation served as an introduction to the training, so this part of my day centered on getting started rather than presenting finished work. It marked the beginning of my involvement as a student trainee. From that starting point, the next part of the day moved toward the projects and the work ahead.',
    insight: 'I could see the importance of having a starting point before taking on the work itself.' },
  { match: /discuss|meeting|meet\b/i,
    prose: 'This part of the day centered on discussing the work ahead. As an OJT student, I was at the stage of understanding what that work would involve. Talking about an assignment was a step toward preparing for it, even though it did not mean that the whole task had already been carried out. The work being discussed gave this part of the day its direction. It connected the introduction to the training with the activities that would follow.',
    insight: 'I could see that discussing work and carrying it out were different parts of the process.' },
  { match: /plan|initial|draft/i,
    prose: 'My work here was still at the initial stage. A first draft gave the work a starting point, with room for changes as the plan developed. This stage was about giving the work an early direction before moving toward a finished result. For me, starting the plan was one part of the larger task, and it needed to be understood as work in progress. The draft was an early step toward the improvement being planned, with further work still ahead.',
    insight: 'I could see why an initial plan needed room for further work instead of being treated as a finished result.' },
  { match: /test|check|review|debug/i,
    prose: 'This part of my day focused on checking the work described in my notes. Checking was a separate part of the task, because doing the work and knowing its condition were not the same thing. My account kept the result at the level I had recorded. A check on one part of the work did not mean that every part had already been completed or approved. This helped me describe the task clearly while leaving room for any further work that was still needed.',
    insight: 'I could see why checks needed to be described clearly, without treating one check as proof that all the work was finished.' },
  { match: /code|develop|build|fix|creat|design|edit|updat|implement/i,
    prose: 'This was the hands-on part of the work described in my notes. My focus was on the task itself and the change or output connected with it. I kept the work within that scope rather than treating one activity as the completion of a whole project. A single part of a project could take its own time and attention, even when the daily note was brief. Any result or unfinished part still needed to be understood in relation to that specific task.',
    insight: 'I could see the value of describing my own part of a task clearly, including the difference between progress and completion.' },
];

export function expandOfflineStory(note: string, narrative: string, reflection: string): { narrative: string; reflection: string; suggestedReflection: boolean } {
  if (!note.trim()) return { narrative, reflection, suggestedReflection: false };
  if (wordCount(narrative) >= 250) return { narrative, reflection, suggestedReflection: false };
  const source = noteSentences(note);
  const groups = Math.min(3, Math.max(1, source.length));
  const insights: string[] = [];
  const paragraphs: string[] = [];
  for (let i = 0; i < groups; i++) {
    const lines = source.slice(Math.floor(i * source.length / groups), Math.floor((i + 1) * source.length / groups));
    const opening = lines.map((line) => normalizeSentence(line)).join(' ');
    const context = CONTEXT.find((c) => c.match.test(lines.join(' '))) ?? {
      prose: 'This activity formed part of my work for the day as an OJT student. My part in it was one step in the training process, with its own purpose and limits. The activity gave this part of the day a clear focus. It was important for me to keep that particular task in view, instead of treating one piece of work as the whole project. Further work would depend on the next requirements of the training.',
      insight: 'I could see the importance of understanding my own role in each activity and taking the work one step at a time.',
    };
    paragraphs.push([opening, context?.prose].filter(Boolean).join(' '));
    if (context) insights.push(context.insight);
  }
  // Retain any recorded facts that the short note did not contain.
  const sourceSentences = source.map((line) => normalizeSentence(line));
  const extras = splitParagraphs(narrative).flatMap(splitSentences).filter((s) => !sourceSentences.some((line) => overlapRatio(s, line) >= 0.7));
  if (extras.length) paragraphs[paragraphs.length - 1] += ` ${extras.join(' ')}`;
  // A reflection inferred from activity context is explicitly a suggestion,
  // requiring the student's review before confirmation.
  const suggestedReflection = !reflection.trim() && insights.length > 0;
  const ending = reflection.trim() || (suggestedReflection ? `Looking back on my day as an OJT student, ${insights[0].replace(/^I/, 'I')} ${insights.slice(1).join(' ')} These were points for me to carry into the next stage of my training. My reflection was about the process shown by these activities, rather than claiming that all the work had already been completed.` : '');
  const expanded = paragraphs.join('\n\n');
  return { narrative: wordCount(expanded) > wordCount(narrative) ? expanded : narrative, reflection: ending, suggestedReflection };
}
