import { splitParagraphs } from './text';

export function dailyStoryIssues(narrative: string, reflection: string): string[] {
  const issues: string[] = [];
  const paragraphs = dailyStory(narrative, reflection);
  if (!paragraphs.length || paragraphs.length > 4) issues.push('Use up to four connected paragraphs. Aim for 3–4 when the notes support them; keep sparse notes honest.');
  if (!/\b(I|my|me)\b/i.test(narrative)) issues.push('Tell the story as the OJT student in first person using I, my or me. Describe your own role, including in group work.');
  if (reflection.trim() && !/\b(I|my|me)\b/i.test(reflection)) issues.push('Write the closing reflection in your own first-person voice, such as “I learned…” or “My work…”.');
  return issues;
}

/** Format only recorded wording; never pad a short day with invented events. */
export function dailyStory(narrative: string, reflection: string): string[] {
  const ending = reflection.trim();
  let body = narrative.trim();
  if (ending && body.endsWith(ending)) body = body.slice(0, -ending.length).trim();
  const paragraphs = splitParagraphs(body);
  if (ending) paragraphs.push(splitParagraphs(ending).join(' '));
  return paragraphs;
}
