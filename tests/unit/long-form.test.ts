import { describe, expect, it } from 'vitest';
import { composeDailyNarrative, noteSentences } from '@/services/narrative/compose';
import { expandOfflineStory } from '@/services/narrative/longForm';
import { dailyStory, dailyStoryIssues } from '@/services/narrative/dailyStory';
import { wordCount } from '@/services/narrative/text';

export const SHORT_ORIENTATION_NOTE = 'First online meet Orientation\nDiscussed about Projects and works to be assigned\nStart the initial draft of planning for the system improvement.';

describe('automatic offline long form', () => {
  it('expands the screenshot note into a substantial four-paragraph first-person draft', () => {
    expect(noteSentences(SHORT_ORIENTATION_NOTE)).toHaveLength(3);
    const base = composeDailyNarrative({ note: SHORT_ORIENTATION_NOTE, facts: [], detail: 'detailed' });
    const result = expandOfflineStory(SHORT_ORIENTATION_NOTE, base.narrative, base.reflection);
    const story = dailyStory(result.narrative, result.reflection);
    expect(story).toHaveLength(4);
    expect(wordCount(story.join(' '))).toBeGreaterThanOrEqual(280);
    expect(story[0]).toMatch(/^I attended my first online orientation meeting/);
    expect(result.narrative).toContain('I discussed Projects');
    expect(result.narrative).toContain('I started an initial plan');
    expect(result.suggestedReflection).toBe(true);
    expect(dailyStoryIssues(result.narrative, result.reflection)).toEqual([]);
    expect(story.join(' ')).not.toMatch(/Zoom|Google Meet|React|database|supervisor|successfully|completed the system|approved/i);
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
