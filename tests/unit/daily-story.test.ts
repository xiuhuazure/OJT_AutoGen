import { describe, expect, it } from 'vitest';
import { dailyStory, dailyStoryIssues } from '@/services/narrative/dailyStory';
import { composeDailyNarrative } from '@/services/narrative/compose';
import { buildWeeklyJournal, type DocContext } from '@/services/documents/builders/weekly';
import type { WeekData, JournalReflection } from '@/services/narrative/weekly';
import { inlineText } from '@/services/documents/model';

describe('daily story format', () => {
  it('requires the student’s first-person voice in both work and reflection', () => {
    expect(dailyStoryIssues('I checked the form. I fixed its spacing.', 'I learned to test the layout.')).toEqual([]);
    expect(dailyStoryIssues('The student checked the form. The student fixed its spacing.', 'The trainee learned to test the layout.').join(' ')).toMatch(/first.person/);
    expect(dailyStoryIssues('I checked the form.', '')).toEqual([]);
  });
  it('keeps sparse prose honest without splitting sentences to simulate longer writing', () => {
    expect(dailyStory('I checked the form. I fixed its spacing.', 'I learned how spacing affects the layout.')).toEqual(['I checked the form. I fixed its spacing.', 'I learned how spacing affects the layout.']);
  });
  it('formats a long day as four paragraphs without removing any recorded detail', () => {
    const text = 'I checked the form. I found a gap. I changed the spacing.\n\nI tested the form. I checked the labels. I saved the changes.\n\nI reviewed the page. I sent my notes. I checked the file.';
    const reflection = 'I learned to check small screens.';
    const story = dailyStory(text, reflection);
    expect(story).toHaveLength(4);
    expect(story[3]).toBe(reflection);
    expect(story.join(' ')).toBe(`${text.replace(/\n\n/g, ' ')} ${reflection}`);
  });
  it('keeps a detailed day to three paragraphs and never duplicates the ending', () => {
    const text = 'I checked the form. I found a gap. I changed the spacing.\n\nI tested the form. I sent my notes. I saved the file.';
    const reflection = 'I learned to check small screens.';
    const story = dailyStory(`${text}\n\n${reflection}`, reflection);
    expect(story).toHaveLength(3);
    expect(story[2]).toBe(reflection);
    expect(story.join(' ').match(/I learned/g)).toHaveLength(1);
    expect(story.join(' ')).toBe(`${text.replace(/\n\n/g, ' ')} ${reflection}`);
  });
  it('does not pad sparse notes with work or learning that was never supplied', () => {
    const result = composeDailyNarrative({ note: 'Attended orientation.', facts: [], detail: 'detailed' });
    expect(result.reflection).toBe('');
    expect(result.narrative).not.toMatch(/tested|fixed|completed|hard work/i);
    expect(result.flags.length).toBeGreaterThan(0);
  });
  it.each(['compact', 'full'])('places each photo above its own daily story and references the figure in the %s journal', (variant) => {
    const context = { profile: { full_name: 'Student', institution: 'School' }, placement: { company_name: 'Host' }, schedule: null, format: { institutionHeader: 'School', journalVariant: variant } } as DocContext;
    const data = { week: 1, start: '2026-12-14', end: '2026-12-18', totalHours: 16, days: [
      { date: '2026-12-14', dayNumber: 1, isWork: true, confirmed: true, narrative: 'I checked the form. I tested the buttons.', reflection: 'I learned to check each button.' },
      { date: '2026-12-15', dayNumber: 2, isWork: true, confirmed: true, narrative: 'I updated the page. I fixed the layout.', reflection: 'I learned to test small screens.' },
    ] } as WeekData;
    const reflection = { summaryOfActivities: '', technicalCompetencies: '', professionalDevelopment: '', challenges: '', plans: [], summary: '' } as JournalReflection;
    const figures = data.days.map((d, i) => ({ date: d.date, bytes: new Uint8Array([1]), mime: 'image/png', caption: `Photo ${i + 1}`, narration: '', evidenceId: String(i) }));
    const doc = buildWeeklyJournal(context, data, reflection, figures);
    const firstPhoto = doc.blocks.findIndex((b) => b.t === 'figure' && b.caption === 'Photo 1');
    const secondHeading = doc.blocks.findIndex((b) => b.t === 'heading' && b.text.includes('DAY 2'));
    const after = doc.blocks[firstPhoto + 1];
    expect(after.t === 'para' && inlineText(after.content)).toMatch(/^In Figure 1 shows Photo 1\. I checked/);
    const secondPhoto = doc.blocks.findIndex((b) => b.t === 'figure' && b.number === 2);
    const secondStory = doc.blocks[secondPhoto + 1];
    expect(secondStory.t === 'para' && inlineText(secondStory.content)).toMatch(/^In Figure 2 shows Photo 2\./);
    expect(firstPhoto).toBeLessThan(secondHeading);
    expect(doc.blocks.filter((b) => b.t === 'figure')).toHaveLength(2);
  });
});
