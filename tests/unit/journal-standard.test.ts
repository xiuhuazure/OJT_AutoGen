import { expect, it } from 'vitest';
import { composeDailyNarrative } from '@/services/narrative/compose';
import { journalSource, JOURNAL_WRITING_RULES } from '@/services/ai/journalPrompt';

it('does not invent supervisor comments, feelings, tools or a reflection from sparse offline notes', () => {
  const result = composeDailyNarrative({ note: 'Attended online orientation. Started an initial plan for system improvement.', facts: [], detail: 'detailed' });
  expect(result.narrative).toContain('I attended');
  expect(result.narrative).not.toMatch(/David|nervous|comfortable|Gantt|completed|my role would fit/i);
  expect(result.reflection).toBe('');
});
it('keeps learning and context as data and requests only paragraph output', () => {
  const prompt = journalSource({ date: '2026-12-14', company: 'Lean Tech', activities: 'Orientation', learnings: 'Gantt chart timeline', additionalContext: 'Sir David reassured us.' });
  expect(prompt).toContain('"learnings": "Gantt chart timeline"');
  expect(prompt).toContain('"additionalContext": "Sir David reassured us."');
  expect(JOURNAL_WRITING_RULES).toContain('ONLY the finished narrative in paragraphs');
  expect(JOURNAL_WRITING_RULES).not.toContain('Sir David');
});
