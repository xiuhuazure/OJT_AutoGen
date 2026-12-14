import { splitParagraphs, splitSentences } from './text';

export function dailyStoryIssues(narrative: string, reflection: string): string[] {
  const issues: string[] = [];
  const paragraphs = dailyStory(narrative, reflection);
  if (paragraphs.length < 3 || paragraphs.length > 4) issues.push('Write 3–4 detailed paragraphs, including your closing reflection. Add actual task details when the draft is too short.');
  if (!/\b(I|my|me)\b/i.test(narrative)) issues.push('Tell the story as the OJT student in first person using I, my or me. Describe your own role, including in group work.');
  if (!reflection.trim()) issues.push('Add your own learning as the closing reflection.');
  else if (!/\b(I|my|me)\b/i.test(reflection)) issues.push('Write the closing reflection in your own first-person voice, such as “I learned…” or “My work…”.');
  return issues;
}

/** Format only recorded wording; never pad a short day with invented events. */
export function dailyStory(narrative: string, reflection: string): string[] {
  const ending = reflection.trim();
  let body = narrative.trim();
  if (ending && body.endsWith(ending)) body = body.slice(0, -ending.length).trim();
  const existing = splitParagraphs(body);
  if (ending && existing.length >= 2 && existing.length <= 3) return [...existing, splitParagraphs(ending).join(' ')];
  const sentences = splitParagraphs(body).flatMap(splitSentences);
  const paragraphs: string[] = [];
  if (sentences.length) {
    const groups = ending ? Math.min(sentences.length, sentences.length >= 9 ? 3 : 2) : Math.min(sentences.length, sentences.length >= 12 ? 4 : 3);
    for (let i = 0; i < groups; i++) {
      paragraphs.push(sentences.slice(Math.floor(i * sentences.length / groups), Math.floor((i + 1) * sentences.length / groups)).join(' '));
    }
  }
  if (ending) paragraphs.push(splitParagraphs(ending).join(' '));
  return paragraphs;
}
