import { describe, expect, it, vi } from 'vitest';
import worker, { type WorkerEnv } from '../../worker/index';
import { JOURNAL_WRITING_RULES } from '@/services/ai/journalPrompt';

const input = { date: '2026-12-14', company: 'Lean Tech Labs Software Development Services', activities: 'First day. Online orientation. Introduced ourselves. Discussed possible projects. Started an initial planning draft for a system improvement.', learnings: 'I learned that planning comes before development and that a Gantt chart helps organize a timeline.', additionalContext: 'Sir David said not to feel nervous or pressured and to enjoy learning. I felt more comfortable.' };
const output = 'On my first day of OJT, I attended the online orientation at Lean Tech Labs Software Development Services. We introduced ourselves and discussed possible projects.\n\nDuring the meeting, Sir David encouraged us to enjoy learning and not feel nervous or pressured. His words helped me feel more comfortable.\n\nAfter the discussion, I started an initial planning draft for a system improvement. This was still an early version of the plan.\n\nMy main learning was that planning mattered before development. I also learned how a Gantt chart could help organize a timeline.';
const secret = 'private-test-session-key-12345';
const request = (value: unknown = input, key = secret, origin = 'https://journal.example') => new Request('https://journal.example/api/journal/draft', { method: 'POST', headers: { 'content-type': 'application/json', origin, 'x-journal-access-key': key }, body: JSON.stringify(value) });
const setup = () => {
  const run = vi.fn().mockResolvedValue({ response: output });
  const env: WorkerEnv = { ASSETS: { fetch: vi.fn().mockResolvedValue(new Response('static app')) }, AI: { run }, JOURNAL_AI_ENABLED: 'true', JOURNAL_AI_ACCESS_KEY: secret };
  return { env, run };
};

describe('website AI', () => {
  it('uses the supplied writing standard and sends the actual separate source fields', async () => {
    const { env, run } = setup();
    const response = await worker.fetch(request(), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ narrative: output });
    const parameters = run.mock.calls[0][1];
    expect(parameters.messages[0].content).toBe(JOURNAL_WRITING_RULES);
    expect(parameters.messages[0].content).toContain('250–400');
    expect(parameters.messages[0].content).toContain('shorter honest narrative');
    expect(parameters.messages[1].content).toContain(input.learnings);
    expect(parameters.messages[1].content).toContain(input.additionalContext);
    expect(parameters.messages[1].content).not.toContain(secret);
    expect(parameters.max_tokens).toBe(1600);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
  it('never calls the model without owner activation, same-origin access and a valid key', async () => {
    const { env, run } = setup();
    env.JOURNAL_AI_ENABLED = 'false';
    expect((await worker.fetch(request(), env)).status).toBe(503);
    env.JOURNAL_AI_ENABLED = 'true';
    expect((await worker.fetch(request(input, 'wrong'), env)).status).toBe(401);
    expect((await worker.fetch(request(input, secret, 'https://other.example'), env)).status).toBe(403);
    expect((await worker.fetch(request({ ...input, activities: 'x'.repeat(20_000) }), env)).status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });
  it('rejects list or instruction-shaped output and keeps static pages working', async () => {
    const { env, run } = setup();
    run.mockResolvedValue({ response: '- I attended orientation.' });
    expect((await worker.fetch(request(), env)).status).toBe(502);
    expect(await (await worker.fetch(new Request('https://journal.example/'), env)).text()).toBe('static app');
  });
});
