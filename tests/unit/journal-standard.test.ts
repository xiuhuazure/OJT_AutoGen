import { expect, it } from 'vitest';
import { composeDailyNarrative } from '@/services/narrative/compose';
import { AIService } from '@/services/ai/provider';
import { extractOffline } from '@/services/narrative/extract';
import { splitActivityClauses } from '@/services/narrative/ruleWriting';

const planningNote = 'We were creating a project plan for the whole 500 hours of OJT and establishing our roles, objectives, goals, and milestones for this OJT and assigning the project.';

it('builds a four-paragraph story from previously unseen notes and moves the learning to the end', () => {
  const { narrative, reflection } = composeDailyNarrative({
    note: 'Reconciling the front desk receipts against the cash log. I used the register printout to check the totals. The totals differed because one receipt appeared twice. I removed the duplicate entry. Looking back, I learned how to find this problem by tracing each receipt.',
    facts: [], detail: 'detailed',
  });
  expect(narrative.split('\n\n')).toHaveLength(3);
  expect(narrative).toContain('I worked on reconciling the front desk receipts');
  expect(narrative.indexOf('register printout')).toBeLessThan(narrative.indexOf('appeared twice'));
  expect(narrative.indexOf('appeared twice')).toBeLessThan(narrative.indexOf('removed the duplicate'));
  expect(narrative).not.toContain('I learned');
  expect(reflection).toBe('Looking back, I learned how to find this problem by tracing each receipt.');
});

it('develops project review shorthand without assigning unattributed advice to the student or supervisor', () => {
  const note = 'Reporting of Sprint Plan, Goals and Milestones of Projects. Presenting of Prototype with the improvements. Discussing improvements of the system. Providing Real World Advises.';
  const facts = extractOffline(note).activities.map((item) => ({ ...item, tools: item.tools.join(', ') }));
  const { narrative, reflection } = composeDailyNarrative({
    note, facts, detail: 'detailed',
    learnings: 'I learned that in Real World is very different from school and you need to be a risk taker.',
  });
  const paragraphs = narrative.split('\n\n');
  expect(paragraphs).toHaveLength(3);
  expect(paragraphs[0]).toContain('I reported on the sprint plan, project goals, and milestones.');
  expect(paragraphs[1]).toContain('I presented the prototype');
  expect(paragraphs[2]).toContain('Practical advice was also shared.');
  expect(narrative).not.toMatch(/I provided|Sir David|approved|reporting of|presenting of/i);
  expect(reflection).toContain('different from working on school assignments');
  expect(reflection).toContain('willing to take calculated risks');
});

it('turns recurring presentation prep fragments into first-person paragraphs with the notes retained once', () => {
  const note = 'Polishing the prototype. Polishing the Google Deck Slides. Finalizing the Google Deck Slides. Finalizing the prototype. And finalizing the script on how to present it.';
  const extraction = extractOffline(note);
  const { narrative, reflection } = composeDailyNarrative({ note, facts: extraction.activities.map((a) => ({ ...a, tools: a.tools.join(', ') })), detail: 'detailed' });
  const paragraphs = narrative.split('\n\n');
  expect(paragraphs).toHaveLength(3);
  expect(paragraphs[0]).toMatch(/^I worked on polishing and finalizing the prototype/);
  expect(paragraphs[1]).toMatch(/^I worked on polishing and finalizing the Google Slides deck/);
  expect(paragraphs[2]).toMatch(/^I also worked on finalizing the script/);
  expect(narrative.split(/\s+/).length).toBeGreaterThanOrEqual(90);
  expect(narrative).not.toMatch(/I finalized|I presented|Sir David|approved|Gantt/);
  expect(reflection).toBe('');
});

it('handles unrelated shorthand and keeps distinct details about the same item', () => {
  const { narrative } = composeDailyNarrative({ note: 'Checking the forms. Fixing a broken link. Reviewing the inventory. Reviewing the inventory with the team.', facts: [], detail: 'detailed' });
  expect(narrative).toContain('I worked on checking the forms.');
  expect(narrative).toMatch(/I (?:also )?worked on fixing a broken link\./);
  expect(narrative).toContain('I worked on reviewing the inventory with the team.');
});

it('develops the December 17 design and presentation note into a four-paragraph story with the reflection', () => {
  const note = "We are creating a mockup and wireframe. We are creating a prototype to visualize the proposed features and functions. Creating also the PDF files that we will give to Sir David. And the PDF to present on Monday. I'm tired today because we accomplish a lot today.";
  const extraction = extractOffline(note);
  const { narrative, reflection } = composeDailyNarrative({ note, facts: extraction.activities.map((a) => ({ ...a, tools: a.tools.join(', ') })), detail: 'detailed', learnings: 'I learn how to integrate each process in a POS system.' });
  const paragraphs = narrative.split('\n\n');
  expect(paragraphs).toHaveLength(3);
  expect(paragraphs[0]).toContain('I worked with the group on a mockup and a wireframe.');
  expect(paragraphs[1]).toMatch(/prototype.*proposed features and functions/);
  expect(paragraphs[2]).toMatch(/PDF files to give to Sir David.*presentation on Monday/);
  expect(narrative).not.toMatch(/submitted|approved|completed|I felt tired/);
  expect(reflection).toMatch(/I felt tired.*I learned how to integrate each process in a POS system/);
  expect(`${narrative} ${reflection}`.split(/\s+/).length).toBeGreaterThanOrEqual(140);
});

it('develops the meeting agenda from the screenshot into three body paragraphs and a closing reflection', () => {
  const note = 'We had a meeting without Sir David, with my 2 OJT colleagues. We planned the OJT schedules, the new features, the improved features, the sprint development process, and the sprint Gantt chart. I feel so collaborated today with my colleagues.';
  const extraction = extractOffline(note);
  const { narrative, reflection } = composeDailyNarrative({ note, facts: extraction.activities.map((a) => ({ ...a, tools: a.tools.join(', ') })), detail: 'detailed' });
  const paragraphs = narrative.split('\n\n');
  expect(paragraphs).toHaveLength(3);
  expect(paragraphs[0]).toMatch(/two of my OJT colleagues without Sir David present.*OJT schedule/);
  expect(paragraphs[1]).toContain('new features and changes to the ones already in place');
  expect(paragraphs[2]).toMatch(/sprints.*Gantt chart/);
  expect(reflection).toBe('I felt that I worked well with my colleagues today.');
  expect(`${narrative} ${reflection}`.split(/\s+/).length).toBeGreaterThanOrEqual(130);
  expect(narrative).not.toMatch(/approved|completed|implemented|finished/);
});

it('turns group-planning notes into related paragraphs and closes with the recorded reaction and learning', () => {
  const note = `${planningNote} I felt accomplished today.`;
  const extraction = extractOffline(note);
  const result = composeDailyNarrative({ note, facts: extraction.activities.map((a) => ({ ...a, tools: a.tools.join(', ') })), detail: 'detailed', learnings: 'I learned that that planning is very important step for creating a system.' });
  const paragraphs = result.narrative.split('\n\n');
  expect(paragraphs).toHaveLength(3);
  expect(paragraphs[0]).toContain('all 500 hours of our training');
  expect(paragraphs[1]).toMatch(/roles.*objectives/);
  expect(paragraphs[2]).toMatch(/milestones.*project assignment/);
  expect(paragraphs.every((paragraph) => paragraph.split(/\s+/).length >= 30)).toBe(true);
  expect(result.narrative).not.toMatch(/I felt|A plan gives|Roles relate|assignment identifies/i);
  expect(result.reflection).toBe('I felt accomplished today. I also learned that planning is a very important step in creating a system.');
  expect(extraction.activities[0].status).toBe('ongoing');
  expect(result.narrative).not.toMatch(/completed|finished|approved|Sir David|Gantt|I assigned|I established/);
});

it('recognizes project-before-plan wording and group work without requiring an exact opening', () => {
  const result = composeDailyNarrative({ note: 'We were creating a project plan for our OJT.', facts: [], detail: 'detailed' });
  expect(result.narrative).toBe('I worked with the group on a project plan for our OJT.');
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
