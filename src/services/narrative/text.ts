/** Small text utilities shared by the narrative engine. */

export function splitParagraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

const ABBREV = /\b(e\.g|i\.e|etc|vs|Mr|Ms|Mrs|Dr|Sr|Jr|Inc|Co|Ltd|St|No|approx|Dept)\.$/i;

/** Sentence splitter that tolerates abbreviations, decimals, and versions like Node.js / v2.1. */
export function splitSentences(text: string): string[] {
  const src = text.replace(/\s+/g, ' ').trim();
  if (!src) return [];
  const out: string[] = [];
  let buf = '';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    buf += ch;
    if (ch === '.' || ch === '!' || ch === '?') {
      const next = src[i + 1];
      const after = src[i + 2];
      if (next === undefined) continue;
      if (next !== ' ') continue; // e.g. Node.js, 2.5, v1.2
      if (ch === '.' && ABBREV.test(buf)) continue;
      if (after && /[a-z]/.test(after) && ch === '.') {
        // lowercase after period usually means abbreviation; keep going
        continue;
      }
      out.push(buf.trim());
      buf = '';
      i++; // skip the space
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

/** Also split bullet/numbered lines into separate items. */
export function splitLines(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•▪◦]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);
}

export function wordCount(text: string): number {
  return (text.match(/[A-Za-z0-9][A-Za-z0-9'’\-.]*/g) ?? []).length;
}

export function ensurePeriod(s: string): string {
  const t = s.trim();
  if (!t) return t;
  return /[.!?]["”')\]]?$/.test(t) ? t : `${t}.`;
}

export function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Lowercase the first letter unless it starts an acronym/proper noun (e.g. "API", "React"). */
export function decapitalize(s: string, properNouns: Set<string> = new Set()): string {
  const t = s.trim();
  if (!t) return t;
  const firstWord = t.split(/[\s,]/)[0];
  if (/^I(['’](m|ve|d|ll))?$/.test(firstWord)) return t; // the pronoun "I" is always capitalized
  if (/^[A-Z0-9]{2,}/.test(firstWord) || properNouns.has(firstWord.toLowerCase()) || /[A-Z].*[A-Z]/.test(firstWord.slice(1))) return t;
  return t[0].toLowerCase() + t.slice(1);
}

export function stripTrailingPeriod(s: string): string {
  return s.trim().replace(/[.!?]+$/, '');
}

export function joinList(items: string[]): string {
  const xs = items.map((x) => x.trim()).filter(Boolean);
  if (xs.length <= 1) return xs.join('');
  if (xs.length === 2) return `${xs[0]} and ${xs[1]}`;
  return `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`;
}

export function uniqueCaseInsensitive(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const i of items.map((x) => x.trim()).filter(Boolean)) {
    const k = i.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(i);
    }
  }
  return out;
}

const STOP = new Set(
  'a an the and or but of to in on at for with by from into onto as is was were be been being it its this that these those i me my we our us you your he she they them their his her which who whom what when where why how also then after before during while some several many more most other such than too very can could would should will shall may might must do did done has have had not no nor so up out about over under again further once here there all any both each few own same only just'.split(' '),
);

export function contentWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9+#.\-]*/g) ?? [])
    .map((w) => w.replace(/[.\-]+$/, ''))
    .filter((w) => w.length > 2 && !STOP.has(w));
}

/** Fraction of `a`'s content words present in `b`. */
export function overlapRatio(a: string, b: string): number {
  const wa = new Set(contentWords(a));
  if (wa.size === 0) return 1;
  const wb = new Set(contentWords(b));
  let hit = 0;
  for (const w of wa) if (wb.has(w) || wb.has(w.replace(/s$/, '')) || wb.has(`${w}s`)) hit++;
  return hit / wa.size;
}

const IRREGULAR_PAST = new Set(
  'was were did made built wrote drew took gave met ran began brought bought caught found got had held kept knew led left lost meant paid put read said saw sent set sat spent stood taught thought told understood went won felt heard learned learnt sought fed fought'.split(' '),
);

export function looksPastTenseVerb(word: string): boolean {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return false;
  if (IRREGULAR_PAST.has(w)) return true;
  if (w === 'used') return true;
  return /^[a-z]{3,}ed$/.test(w) && !['speed', 'breed', 'embed'].includes(w);
}

/**
 * "Reviewed the component structure" → "I reviewed the component structure".
 * Leaves complete sentences (with a subject) untouched.
 */
export function toFirstPersonClause(text: string, properNouns: Set<string> = new Set()): string {
  const t = text.trim();
  if (!t) return t;
  const first = t.split(/\s+/)[0];
  if (looksPastTenseVerb(first)) return `I ${decapitalize(t, properNouns)}`;
  return t;
}
