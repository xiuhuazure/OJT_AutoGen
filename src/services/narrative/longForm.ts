import { normalizeSentence, noteSentences } from './compose';
import { decapitalize, overlapRatio, splitParagraphs, splitSentences, wordCount } from './text';

/** Context describes the recorded kind of work, never extra events or results. */
const CONTEXT: Array<{ match: RegExp; prose: string; insight: string }> = [
  { match: /orientation/i,
    prose: 'I began this part of my training with an introduction to the OJT experience. The orientation gave the day a starting point and placed the work ahead in the setting of my role as a student trainee. It was an early step in getting involved in the training. From that introduction, my focus could move toward the activities and responsibilities connected with the work. This gave the opening part of the day a clear place in the story of my training.',
    insight: 'I could see the importance of having a starting point before taking on the work itself.' },
  { match: /discuss|meeting|meet\b/i,
    prose: 'This part of the day centered on discussing the work ahead. As an OJT student, I was at the stage of understanding what that work would involve. Talking about an assignment was a step toward preparing for it, even though it did not mean that the whole task had already been carried out. The work being discussed gave this part of the day its direction. It connected the introduction to the training with the activities that would follow.',
    insight: 'I could see that discussing work and carrying it out were different parts of the process.' },
  { match: /plan|initial|draft/i,
    prose: 'My work here was still at the initial stage. A first draft gave the work a starting point, with room for changes as the plan developed. This stage was about giving the work an early direction before moving toward a finished result. For me, starting the plan was one part of the larger task, and it needed to be understood as work in progress. The draft was an early step toward the improvement being planned, with further work still ahead.',
    insight: 'I could see why an initial plan needed room for further work instead of being treated as a finished result.' },
  { match: /test|check|review|debug/i,
    prose: 'My focus in this part of the day was on the condition of the work. Checking a task was part of understanding how it stood and where further attention might be needed. As a student trainee, I needed to connect this stage with the work itself: a change or an output had to be considered alongside the checks made on it. This was one part of moving through the task carefully, with any remaining work still depending on the results of those checks.',
    insight: 'I could see why checks needed to be described clearly, without treating one check as proof that all the work was finished.' },
  { match: /code|develop|build|fix|creat|design|edit|updat|implement/i,
    prose: 'This brought my attention to the hands-on part of the task and the change or output connected with it. As an OJT student, I was working on one part of a larger process. Each part had its own purpose, and progress on it needed to be understood in relation to the whole task. The activity gave this part of my day a practical focus. From there, the next steps would depend on the state of the work and what still needed attention.',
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
    const original = lines.map((line) => normalizeSentence(line)).join(' ');
    const opening = i === 0 ? original : `${i === 1 ? 'As the day continued,' : 'From there,'} ${decapitalize(original)}`;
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
  const ending = reflection.trim() || (suggestedReflection ? `Looking back on my day as an OJT student, ${insights[0]} ${insights.slice(1).join(' ')} Together, these activities gave me points to think about as I moved through my training. I could carry those ideas into the next stage, while continuing to connect each task with my own part in the work.` : '');
  const expanded = paragraphs.join('\n\n');
  return { narrative: wordCount(expanded) > wordCount(narrative) ? expanded : narrative, reflection: ending, suggestedReflection };
}
