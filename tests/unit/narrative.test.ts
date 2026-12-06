import { describe, expect, it } from 'vitest';
import { extractOffline } from '@/services/narrative/extract';
import { composeDailyNarrative, rewriteOffline } from '@/services/narrative/compose';
import { checkNarrative, isLabelStyle, unsupportedTerms } from '@/services/narrative/quality';
import { splitSentences } from '@/services/narrative/text';

const SPEC_NOTE =
  "Today, I worked on the company's website. I fixed the responsive layout, updated the navigation bar, and corrected some CSS issues. I used React, Tailwind CSS, and VS Code. I encountered a problem with the mobile navigation but resolved it after reviewing the component structure.";

const toFacts = (r: ReturnType<typeof extractOffline>) =>
  r.activities.map((a) => ({ ...a, tools: a.tools.join(', '), no_problem_confirmed: false }));

describe('offline extraction', () => {
  const r = extractOffline(SPEC_NOTE);
  const a = r.activities[0];
  it('detects only tools that are actually mentioned', () => {
    expect(a.tools).toEqual(expect.arrayContaining(['React', 'Tailwind CSS', 'Visual Studio Code']));
    expect(a.tools).not.toContain('JavaScript');
    expect(a.tools).not.toContain('Git');
  });
  it('extracts the task, problem and solution', () => {
    expect(a.title.toLowerCase()).toContain("company's website");
    expect(a.problem.toLowerCase()).toContain('mobile navigation');
    expect(a.solution.toLowerCase()).toContain('component structure');
  });
  it('asks a targeted question when learning is missing (max two questions)', () => {
    expect(r.questions.length).toBeLessThanOrEqual(2);
    expect(r.questions.join(' ')).toMatch(/learn/i);
  });
  it('splits bulleted notes into multiple activities', () => {
    const m = extractOffline('- Worked on the login page using React.\n- Reviewed the database schema in MySQL.');
    expect(m.activities.length).toBe(2);
    expect(m.activities[1].tools).toContain('MySQL');
  });
  it('splits sentences without breaking Node.js or decimals', () => {
    expect(splitSentences('I used Node.js 2.5 today. Then I tested it.')).toEqual(['I used Node.js 2.5 today.', 'Then I tested it.']);
  });
});

describe('narrative composer', () => {
  const extracted = extractOffline(SPEC_NOTE);
  const facts = toFacts(extracted);
  const r = composeDailyNarrative({ note: SPEC_NOTE, facts, detail: 'standard' });

  it('writes first-person past-tense prose, not labels', () => {
    expect(r.narrative).toMatch(/\bI\b/);
    expect(isLabelStyle(r.narrative)).toBe(false);
    expect(r.narrative).not.toMatch(/Task:|Tools:|Problem:|Solution:/);
    expect(checkNarrative(r.narrative).some((f) => f.code === 'present_tense')).toBe(false);
  });

  it('does not add unsupported events, feelings, praise or results', () => {
    const src = `${SPEC_NOTE} ${facts.map((f) => Object.values(f).join(' ')).join(' ')}`;
    expect(unsupportedTerms(r.narrative, src)).toEqual([]);
    for (const w of ['successfully', 'excited', 'happy', 'proud', 'perfectly', 'supervisor']) expect(r.narrative.toLowerCase()).not.toContain(w);
  });

  it('keeps the student sequence (website work before the mobile issue)', () => {
    expect(r.narrative.indexOf('website')).toBeLessThan(r.narrative.indexOf('mobile navigation'));
  });

  it('does not invent a reflection when no learning was provided', () => {
    expect(r.reflection).toBe('');
    expect(r.flags.join(' ')).toMatch(/learn/i);
  });

  it('uses the confirmed learning field for the reflection', () => {
    const withLearning = composeDailyNarrative({ note: SPEC_NOTE, facts: facts.map((f) => ({ ...f, learning: 'Responsive web design, component organization, and CSS debugging.' })), detail: 'standard' });
    expect(withLearning.reflection).toMatch(/responsive web design/i);
  });

  it('turns fragments into first-person sentences', () => {
    const x = composeDailyNarrative({ note: 'Reviewed the database structure. Modified queries for the reports module.', facts: [], detail: 'standard' });
    expect(x.narrative.startsWith('I reviewed')).toBe(true);
  });

  it('varies an opening that repeats another day', () => {
    const x = composeDailyNarrative({ note: 'Today, I worked on the payroll module.', facts: [], detail: 'standard', otherOpenings: ['Today, I worked on the website.'] });
    expect(x.narrative.startsWith('Today, I worked')).toBe(false);
    expect(x.narrative).toMatch(/I worked on the payroll module/);
  });

  it('handles a short day without padding', () => {
    const x = composeDailyNarrative({ note: 'Attended orientation.', facts: [], detail: 'standard' });
    expect(x.narrative).toBe('I attended orientation.');
  });

  it('removes casual phrasing', () => {
    const x = composeDailyNarrative({ note: 'So today i fixed the navbar lol', facts: [], detail: 'standard' });
    expect(x.narrative).toBe('Today, I fixed the navbar.');
  });

  it('concise rewrite never adds content', () => {
    const c = rewriteOffline('concise', r.narrative, { note: SPEC_NOTE, facts, detail: 'standard' });
    const src = `${SPEC_NOTE} ${facts.map((f) => Object.values(f).join(' ')).join(' ')}`;
    expect(unsupportedTerms(c.text, src)).toEqual([]);
    expect(c.text.length).toBeLessThanOrEqual(r.narrative.length);
  });

  it('transitions are not invented when the note has no sequence', () => {
    const t = rewriteOffline('transitions', 'I updated the form. I fixed the table.', { note: 'I updated the form. I fixed the table.', facts: [], detail: 'standard' });
    expect(t.text).not.toMatch(/After that|Later/);
  });
});

describe('quality checks', () => {
  it('rejects label-style descriptions', () => {
    const f = checkNarrative('Task: Website development. Tools: React. Problem: Mobile navigation. Solution: Reviewed structure.');
    expect(f.map((x) => x.code)).toContain('label_style');
  });
  it('flags generic filler and unsupported praise', () => {
    const f = checkNarrative('I successfully completed various tasks. This activity enhanced my skills.', { sourceText: 'I completed tasks.' });
    const codes = f.map((x) => x.code);
    expect(codes).toContain('generic_filler');
    expect(codes).toContain('unsupported_praise');
  });
  it('flags repeated openings and copied paragraphs', () => {
    const p = 'Today, I worked on the website and fixed the navigation bar for the mobile layout of the landing page.';
    const codes = checkNarrative(p, { otherNarratives: [p] }).map((x) => x.code);
    expect(codes).toContain('repeated_opening');
    expect(codes).toContain('copied_paragraph');
  });
  it('detects invented named entities', () => {
    expect(unsupportedTerms('I met with Mr. Santos about the Jenkins pipeline.', 'I worked on the pipeline.')).toEqual(expect.arrayContaining(['Santos', 'Jenkins']));
  });
});

describe('bulleted notes', () => {
  it('turn into first-person prose without bullet markers', () => {
    const note = '- Added input validation to the contact form using React.\n- Reviewed pull requests with the team in GitHub.';
    const r = composeDailyNarrative({ note, facts: [], detail: 'standard' });
    expect(r.narrative).not.toMatch(/^\s*-/m);
    expect(r.narrative).toMatch(/^I added input validation/);
    expect(r.narrative).toMatch(/I reviewed pull requests/);
  });
});
