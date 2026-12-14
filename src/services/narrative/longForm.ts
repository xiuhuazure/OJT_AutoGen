import { normalizeSentence, noteSentences } from './compose';
import { decapitalize, overlapRatio, splitParagraphs, splitSentences, wordCount } from './text';

/** Expand source topics once each. Unknown topics receive no generic padding. */
export function expandOfflineStory(note: string, narrative: string, reflection: string): { narrative: string; reflection: string; suggestedReflection: boolean } {
  if (!note.trim() || wordCount(narrative) >= 200) return { narrative, reflection, suggestedReflection: false };
  const source = noteSentences(note);
  const used = new Set<string>();
  const insights: string[] = [];
  const contexts: string[][] = source.map((line) => {
    const sentences: string[] = [];
    const add = (key: string, text: string, insight?: string) => {
      if (used.has(key)) return;
      used.add(key); sentences.push(text);
      if (insight) insights.push(insight);
    };
    if (/orientation/i.test(line)) {
      add('orientation', 'As an OJT student, I was being introduced to the training before moving into the assigned work. This gave me a starting point for understanding where my role would fit and how the activities ahead related to my OJT.', 'I saw orientation as a way to understand my place in the training before taking on the work.');
      if (/owner|welcom|introduc/i.test(line)) add('introduction', 'The welcome and introduction to the owner were part of getting to know the workplace itself. For me, this connected the company named in my training with the people involved in it.');
      else add('orientation-purpose', 'At this stage, my attention was on the introduction to the training and the work ahead. It was the beginning of the experience that the following activities would build on.');
    }
    if (/\bPOS\b/i.test(line)) add('pos', 'The POS work gave the project discussion a specific focus. I needed to connect the tasks being described with the project they belonged to, so I could understand what my part in that work would involve.', 'I saw why I needed to understand the project itself as well as the tasks assigned within it.');
    if (/sprint|milestone/i.test(line)) add('sprints', 'The mention of sprints and milestones also gave the work a structure. I understood this as work organized into stages, with each stage connected to progress in the project. This was a useful point for me to keep in mind when preparing for the tasks ahead.', 'I could connect the sprint structure with the milestones discussed for the work.');
    if (/deliverable|expected output|submission/i.test(line)) add('deliverables', 'For me, this meant understanding what the work was expected to produce. Knowing the deliverables would help me connect an assigned activity with the output that needed to come from it. I treated this as a point to make clear before carrying the work further.', 'I saw that understanding a task also meant knowing the output expected from it.');
    if (/work\s*hours|workplace|schedule/i.test(line)) add('workplace', 'The workplace and work-hour questions concerned the day-to-day side of my OJT. These details would affect how I followed the workplace routine alongside the project requirements. They were points to clarify as part of preparing for my responsibilities.', 'I also saw why the workplace routine and work hours needed to be clear alongside the project requirements.');
    if (/plan|initial|draft/i.test(line)) add('planning', 'I was working with an early version that could be developed as the requirements became clearer. Starting the plan gave the work an initial direction, while leaving room to review what still needed attention. My part here was in preparing the plan, with the improvement itself still ahead.', 'I saw an initial plan as a working starting point that could change as the task became clearer.');
    if (/discuss|\btalk\b|meeting|meet\b/i.test(line) && !/orientation|\bPOS\b|sprint|milestone|deliverable|work\s*hours|workplace/i.test(line)) add('discussion', 'For me, the discussion was about understanding the assignments before moving into the work. I needed to connect the tasks being discussed with what would be expected of me. This made the conversation part of preparing for the project, with the actual assignments still guiding what came next.', 'I saw why discussing the assignments was part of preparing to carry them out.');
    if (/test|check|review|debug/i.test(line) && !/plan|draft/i.test(line)) add('checking', 'This part of my work concerned checking the task described above. I needed to distinguish the work done from the result of checking it. A check on one part would guide what needed attention next, within the limits of that task.', 'I saw why checking work was a separate part of understanding its progress.');
    return sentences;
  });
  const groups = Math.min(3, source.length);
  const paragraphs: string[] = [];
  for (let i = 0; i < groups; i++) {
    const start = Math.floor(i * source.length / groups), end = Math.floor((i + 1) * source.length / groups);
    const opening = source.slice(start, end).map((line) => normalizeSentence(line)).join(' ');
    const lead = i === 0 ? opening : i === 1 ? opening.replace(/^I\s+/, 'I also ') : `From there, ${decapitalize(opening)}`;
    paragraphs.push([lead, ...contexts.slice(start, end).flat()].join(' '));
  }
  const normalizedSource = source.map((line) => normalizeSentence(line));
  const extras = splitParagraphs(narrative).flatMap(splitSentences).filter((s) => !normalizedSource.some((line) => overlapRatio(s, line) >= 0.7));
  if (extras.length && paragraphs.length) paragraphs[paragraphs.length - 1] += ` ${[...new Set(extras)].join(' ')}`;
  const suggestedReflection = !reflection.trim() && insights.length > 0;
  const variedInsights = insights.map((sentence, index) => index === 0 ? sentence : sentence
    .replace(/^I saw why I needed to /, 'I needed to ')
    .replace(/^I saw that /, 'For me, ')
    .replace(/^I also saw why /, 'I also needed to understand why ')
    .replace(/^I saw an initial plan as /, 'My initial plan could be '));
  const ending = reflection.trim() || (suggestedReflection ? `${variedInsights.join(' ')} Looking back on these activities, I could connect the preparation for the work with my own responsibilities as a student trainee.` : '');
  return { narrative: paragraphs.join('\n\n'), reflection: ending, suggestedReflection };
}
