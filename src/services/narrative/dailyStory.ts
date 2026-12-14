import { splitParagraphs, splitSentences } from './text';

/** Format only recorded wording; never pad a short day with invented events. */
export function dailyStory(narrative: string, reflection: string): string[] {
  const ending = reflection.trim();
  let body = narrative.trim();
  if (ending && body.endsWith(ending)) body = body.slice(0, -ending.length).trim();
  const sentences = splitParagraphs(body).flatMap(splitSentences);
  const paragraphs: string[] = [];
  if (sentences.length) {
    const groups = ending ? (sentences.length > 4 ? 2 : 1) : (sentences.length > 1 ? 2 : 1);
    const middle = Math.ceil(sentences.length / groups);
    for (let i = 0; i < sentences.length; i += middle) paragraphs.push(sentences.slice(i, i + middle).join(' '));
  }
  if (ending) paragraphs.push(splitParagraphs(ending).join(' '));
  return paragraphs;
}
