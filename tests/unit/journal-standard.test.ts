import { expect, it } from 'vitest';
import { composeDailyNarrative } from '@/services/narrative/compose';
import { AIService } from '@/services/ai/provider';
import { extractOffline } from '@/services/narrative/extract';
import { splitActivityClauses } from '@/services/narrative/ruleWriting';

const planningNote = 'We were creating a project plan for the whole 500 hours of OJT and establishing our roles, objectives, goals, and milestones for this OJT and assigning the project.';

it('develops the actual compound group-planning note into three distinct body paragraphs', () => {
  const extraction = extractOffline(planningNote);
  const result = composeDailyNarrative({ note: planningNote, facts: extraction.activities.map((a) => ({ ...a, tools: a.tools.join(', ') })), detail: 'detailed', learnings: 'I learned that planning is very important step for creating a system.' });
  expect(result.narrative.split('\n\n')).toHaveLength(3);
  expect(result.narrative).toContain('I took part in creating a project plan for the full 500 hours of OJT.');
  expect(result.narrative).toContain('We were establishing our roles, objectives, goals, and milestones');
  expect(result.narrative).toContain('We were assigning the project.');
  expect(result.narrative.length).toBeGreaterThan(planningNote.length * 2);
  expect(result.reflection).toBe('I learned that planning is a very important step in creating a system.');
  expect(extraction.activities[0].status).toBe('ongoing');
  expect(result.narrative).not.toMatch(/completed|finished|approved|Sir David|Gantt|I assigned|I established/);
});

it('recognizes project-before-plan wording and group work without requiring an exact opening', () => {
  const result = composeDailyNarrative({ note: 'We were creating a project plan for our OJT.', facts: [], detail: 'detailed' });
  expect(result.narrative).toMatch(/A plan gives|Planning provides/);
});

it('keeps negative compound notes and object lists intact', () => {
  const negative = 'We were not creating a project plan and assigning the project.';
  expect(splitActivityClauses(negative)).toEqual([negative]);
  expect(splitActivityClauses('We were establishing roles, objectives, goals, and milestones.')).toHaveLength(1);
  expect(splitActivityClauses('We were creating a plan and testing the form.')).toEqual(['I took part in creating a plan.', 'We were testing the form.']);
});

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
