import { splitParagraphs, splitSentences } from './text';

/** Format only recorded wording; never pad a short day with invented events. */
export function dailyStory(narrative: string, reflection: string): string[] {
  const ending = reflection.trim();
  let body = narrative.trim();
  if (ending && body.endsWith(ending)) body = body.slice(0, -ending.length).trim();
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
