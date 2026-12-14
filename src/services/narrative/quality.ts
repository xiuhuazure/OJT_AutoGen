/**
 * Advisory writing-quality checks. Flags are suggestions; the student decides.
 */
import { contentWords, splitParagraphs, splitSentences, wordCount } from './text';

export type QualityCode =
  | 'label_style' | 'bullets' | 'too_short' | 'repeated_opening' | 'generic_filler' | 'unsupported_praise'
  | 'present_tense' | 'not_first_person' | 'casual' | 'copied_paragraph' | 'repeated_sentence' | 'unsupported_detail' | 'empty';

export interface QualityFlag {
  code: QualityCode;
  severity: 'warning' | 'info';
  message: string;
}

export const GENERIC_FILLER = [
  'this activity enhanced my skills', 'i gained valuable knowledge', 'various tasks', 'valuable experience', 'enhanced my skills',
  'i learned a lot', 'it was a great experience', 'invaluable', 'honed my skills',
];
export const UNSUPPORTED_PRAISE = ['successfully', 'excellent', 'high-quality', 'fully optimized', 'seamless', 'perfectly', 'flawless', 'cutting-edge', 'outstanding', 'world-class'];

export function isLabelStyle(text: string): boolean {
  const labels = text.match(/(^|\.\s+|\n)\s*(task|activities?|tools?|problems?|solutions?|skills?|outputs?|learnings?)\s*:/gim) ?? [];
  return labels.length >= 2;
}

export function checkNarrative(
  text: string,
  opts: { otherNarratives?: string[]; sourceText?: string; allowPraiseFromSource?: boolean } = {},
): QualityFlag[] {
  const flags: QualityFlag[] = [];
  const t = text.trim();
  if (!t) return [{ code: 'empty', severity: 'warning', message: 'The journal narrative is empty.' }];
  const lower = t.toLowerCase();
  const src = (opts.sourceText ?? '').toLowerCase();
  const seen = new Set<string>();
  for (const sentence of splitParagraphs(t).flatMap(splitSentences)) {
    const key = sentence.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
    if (wordCount(sentence) >= 8 && seen.has(key)) {
      flags.push({ code: 'repeated_sentence', severity: 'warning', message: 'A sentence is repeated in this entry. Remove the repetition so each paragraph adds something specific to your day.' });
      break;
    }
    seen.add(key);
  }

  if (isLabelStyle(t)) flags.push({ code: 'label_style', severity: 'warning', message: 'Reads like a list of labels (Task:, Tools:, …). Write full sentences in paragraphs.' });
  if (/^\s*(?:[-*•]|\d+[.)])\s+/m.test(t)) flags.push({ code: 'bullets', severity: 'warning', message: 'Use paragraphs, not bullet points, for the daily description.' });
  if (wordCount(t) < 25) flags.push({ code: 'too_short', severity: 'info', message: 'Short entry. Add detail only if it actually happened.' });

  for (const g of GENERIC_FILLER) {
    if (lower.includes(g) && !src.includes(g)) flags.push({ code: 'generic_filler', severity: 'info', message: `Generic phrase "${g}". Prefer something specific to your day.` });
  }
  for (const p of UNSUPPORTED_PRAISE) {
    if (new RegExp(`\\b${p}\\b`, 'i').test(t) && !src.includes(p)) {
      flags.push({ code: 'unsupported_praise', severity: 'warning', message: `"${p}" makes a claim your notes do not support.` });
    }
  }
  if (/\b(I am|I'm|I will|I'll|I work|I do|I fix|I use|I create|I make|I check)\b/.test(t)) {
    flags.push({ code: 'present_tense', severity: 'info', message: 'Some sentences may be in present or future tense. Journal entries use past tense.' });
  }
  if (!/\b(I|my|me|we|our)\b/.test(t)) flags.push({ code: 'not_first_person', severity: 'warning', message: 'The narrative is not written in the first person.' });
  if (/^\s*(so|basically|okay|like)\b/im.test(t) || /\b(gonna|wanna|kinda|lol)\b/i.test(t)) {
    flags.push({ code: 'casual', severity: 'info', message: 'Casual phrasing detected. Keep the tone suitable for academic submission.' });
  }

  const others = opts.otherNarratives ?? [];
  const firstKey = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean).slice(0, 3).join(' ');
  const myOpen = firstKey(splitSentences(t)[0] ?? '');
  if (myOpen && others.some((o) => firstKey(splitSentences(o)[0] ?? '') === myOpen)) {
    flags.push({ code: 'repeated_opening', severity: 'info', message: `Another day in this week opens the same way ("${myOpen}…"). Vary the opening.` });
  }
  const paras = splitParagraphs(t);
  for (const o of others) {
    const op = new Set(splitParagraphs(o).map((p) => p.trim()));
    if (paras.some((p) => wordCount(p) > 12 && op.has(p.trim()))) {
      flags.push({ code: 'copied_paragraph', severity: 'warning', message: 'A paragraph is identical to another day\'s entry.' });
      break;
    }
  }

  if (opts.sourceText != null) {
    const novel = unsupportedTerms(t, opts.sourceText);
    if (novel.length) {
      flags.push({ code: 'unsupported_detail', severity: 'warning', message: `Possible detail not found in your notes: ${novel.slice(0, 6).join(', ')}. Remove it unless it actually happened.` });
    }
  }
  return flags;
}

const ALLOWED_GLUE = new Set(
  'during day work worked working training also then later after afterward afterwards address addressed output result through practice gave able helped allowed continued began week today morning afternoon task tasks activity activities process completed following used using difficulty arose additional attention order course time first next final finally further particular particularly specifically focus focusing focused this that which while when where these those provided opportunity experience understanding learned learn relevant'.split(' '),
);

/** Capitalized words, numbers, and content words in `text` absent from the source notes/facts. */
export function unsupportedTerms(text: string, source: string): string[] {
  const srcWords = new Set(contentWords(source).flatMap((w) => [w, w.replace(/(ed|ing|s|es)$/, '')]));
  const out = new Set<string>();
  for (const w of contentWords(text)) {
    const stem = w.replace(/(ed|ing|s|es)$/, '');
    if (srcWords.has(w) || srcWords.has(stem) || ALLOWED_GLUE.has(w) || ALLOWED_GLUE.has(stem)) continue;
    if (/^\d/.test(w)) out.add(w);
  }
  // Proper nouns / named entities (capitalized words that are not sentence-initial)
  const SKIP = /^(I|My|The|This|During|For|To|After|Later|On|In|Throughout|Through|By|At|When|While|It|These|That|Today|Mr|Ms|Mrs|Dr|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/;
  for (const sentence of splitSentences(text)) {
    const words = sentence.split(/\s+/);
    for (let i = 1; i < words.length; i++) {
      const w = words[i].replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9+#]+$/g, '');
      if (!/^[A-Z]/.test(w) || SKIP.test(w)) continue;
      if (!source.toLowerCase().includes(w.toLowerCase())) out.add(w);
    }
  }
  return [...out];
}
