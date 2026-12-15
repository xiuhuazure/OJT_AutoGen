import { expect, it } from 'vitest';
import { composeDailyNarrative } from '@/services/narrative/compose';
import { AIService } from '@/services/ai/provider';

it('does not invent supervisor comments, feelings, tools or a reflection from sparse offline notes', () => {
  const result = composeDailyNarrative({ note: 'Attended online orientation. Started an initial plan for system improvement.', facts: [], detail: 'detailed' });
  expect(result.narrative).toContain('I attended');
  expect(result.narrative).not.toMatch(/David|nervous|comfortable|Gantt|completed|my role would fit/i);
  expect(result.reflection).toBe('');
});
it('develops distinct activities and puts supplied learning in a first-person reflection', () => {
  const result = composeDailyNarrative({
    note: 'First online meet Orientation\nDiscussed about Projects and works to be assigned\nStart the initial draft of planning for the system improvement.',
    learnings: 'Planning comes before development. Gantt charts help organize activities.', facts: [], detail: 'detailed',
  });
  expect(result.narrative.split('\n\n')).toHaveLength(3);
  expect(result.narrative).toContain('I attended my first online orientation');
  expect(result.narrative).toContain('I started an initial plan');
  expect(result.reflection).toContain('I learned that planning comes before development.');
  expect(result.reflection).toContain('Gantt charts');
  expect(result.narrative).not.toMatch(/This activity formed part|My part in it|Sir David|completed/);
});
it('does not elaborate hypothetical or cancelled activities', () => {
  const result = composeDailyNarrative({ note: 'I did not attend orientation. I might draft a plan for the system.', facts: [], detail: 'detailed' });
  expect(result.narrative).not.toContain('The orientation was');
  expect(result.narrative).not.toContain('Planning provides');
});
it('stays deterministic and never repeats an explanatory sentence within one report', () => {
  const input = { note: 'Attended orientation. Attended orientation. Discussed projects. Discussed tasks. Started an initial plan for system development.', facts: [], detail: 'detailed' as const };
  const a = composeDailyNarrative(input), b = composeDailyNarrative(input);
  expect(a).toEqual(b);
  expect(a.narrative.match(/I attended orientation\./g)).toHaveLength(1);
});
it('ignores old enabled AI preferences without reading secrets or making a request', async () => {
  const service = new AIService({} as never, () => ({ enabled: true, provider: 'anthropic' } as never));
  expect(await service.status()).toMatchObject({ enabled: false, ready: false });
  await expect(service.section('write', 'notes')).rejects.toThrow('removed');
});
