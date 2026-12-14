import { describe, expect, it } from 'vitest';
import { composeDailyNarrative, noteSentences } from '@/services/narrative/compose';
import { expandOfflineStory } from '@/services/narrative/longForm';
import { dailyStory, dailyStoryIssues } from '@/services/narrative/dailyStory';
import { wordCount } from '@/services/narrative/text';
import { checkNarrative } from '@/services/narrative/quality';

export const SHORT_ORIENTATION_NOTE = 'First online meet Orientation\nDiscussed about Projects and works to be assigned\nStart the initial draft of planning for the system improvement.';

describe('automatic offline long form', () => {
  it('warns about repeated long sentences inside a single entry', () => {
    const line = 'This activity formed part of my work for the day as an OJT student.';
    expect(checkNarrative(`${line}\n\n${line}`).some((flag) => flag.code === 'repeated_sentence')).toBe(true);
  });
  it('expands the screenshot note into a substantial four-paragraph first-person draft', () => {
    expect(noteSentences(SHORT_ORIENTATION_NOTE)).toHaveLength(3);
    const base = composeDailyNarrative({ note: SHORT_ORIENTATION_NOTE, facts: [], detail: 'detailed' });
    const result = expandOfflineStory(SHORT_ORIENTATION_NOTE, base.narrative, base.reflection);
    const story = dailyStory(result.narrative, result.reflection);
    expect(story).toHaveLength(4);
    expect(wordCount(story.join(' '))).toBeGreaterThanOrEqual(240);
    expect(story[0]).toMatch(/^I attended my first online orientation meeting/);
    expect(result.narrative).toMatch(/I(?: also)? discussed Projects/);
    expect(result.narrative).toContain('I started an initial plan');
    expect(result.suggestedReflection).toBe(true);
    expect(dailyStoryIssues(result.narrative, result.reflection)).toEqual([]);
    expect(story.join(' ')).not.toMatch(/Zoom|Google Meet|React|database|supervisor|successfully|completed the system|approved/i);
  });
  it('keeps the user’s Lean Tech, POS and deliverables notes distinct without repeated filler', () => {
    const note = 'OJT Zoom Orientation and Welcoming to Lean Tech and Owner Introduction.\nTalk about tasks/projects and expectations on work (POS and sprints per milestones).\nWhat are the expected deliverables & other concerns about the workplace and work hours.';
    const base = composeDailyNarrative({ note, facts: [], detail: 'detailed' });
    const result = expandOfflineStory(note, base.narrative, '');
    const paragraphs = dailyStory(result.narrative, result.reflection);
    expect(paragraphs).toHaveLength(4);
    expect(paragraphs[0]).toMatch(/^I joined the OJT orientation on Zoom.*Lean Tech.*owner/);
    expect(paragraphs[1]).toContain('POS');
    expect(paragraphs[1]).toContain('sprints');
    expect(paragraphs[2]).toContain('deliverables');
    expect(paragraphs[2]).toContain('work hours');
    expect(paragraphs.join(' ')).not.toMatch(/This activity formed part|own purpose and limits|rather than presenting finished work|My reflection was about the process/);
    const sentences = paragraphs.join(' ').match(/[^.!?]+[.!?]/g)!.map((s) => s.trim());
    expect(new Set(sentences).size).toBe(sentences.length);
  });
  it('does not paste a fallback paragraph into unknown activities', () => {
    const note = 'Sorted blue folders.\nCounted red envelopes.\nLabeled green boxes.';
    const result = expandOfflineStory(note, 'I sorted blue folders. I counted red envelopes. I labeled green boxes.', 'I learned to keep materials in order.');
    expect(result.narrative).not.toContain('training process');
    expect(result.narrative.match(/I sorted/g)).toHaveLength(1);
    expect(result.narrative.match(/counted/g)).toHaveLength(1);
  });
  it('keeps an explicit reflection and recorded technical details', () => {
    const result = expandOfflineStory('Fixed the navbar.', 'I fixed the navbar. I used React and changed z-index to 20.', 'I learned to check the mobile layout.');
    expect(result.narrative).toContain('React');
    expect(result.narrative).toContain('z-index to 20');
    expect(result.reflection).toBe('I learned to check the mobile layout.');
    expect(result.suggestedReflection).toBe(false);
  });
  it('does not expand empty input or overwrite an existing long account', () => {
    expect(expandOfflineStory('', '', '').narrative).toBe('');
    const long = 'I checked the layout. '.repeat(60);
    expect(expandOfflineStory('Checked layout.', long, 'My reflection.').narrative).toBe(long);
  });
});
