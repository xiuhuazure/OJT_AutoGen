import { HOSTED_JOURNAL_MODEL, JOURNAL_WRITING_RULES, journalSource, type JournalWritingInput } from '../src/services/ai/journalPrompt';

export interface WorkerEnv {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  AI?: { run: (model: string, input: Record<string, unknown>) => Promise<{ response?: string }> };
  JOURNAL_AI_ENABLED?: string;
  JOURNAL_AI_ACCESS_KEY?: string;
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const configured = (env: WorkerEnv) => env.JOURNAL_AI_ENABLED === 'true' && !!env.AI && (env.JOURNAL_AI_ACCESS_KEY?.length ?? 0) >= 24;

async function readInput(request: Request): Promise<JournalWritingInput> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Missing notes.');
  let bytes = 0, text = '';
  const decoder = new TextDecoder();
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.length;
    if (bytes > 16_384) { await reader.cancel(); throw new Error('Notes are too long. Use fewer than 16 KB per day.'); }
    text += decoder.decode(chunk.value, { stream: true });
  }
  text += decoder.decode();
  const value = JSON.parse(text) as Record<string, unknown>;
  for (const key of ['date', 'company', 'activities', 'learnings', 'additionalContext']) {
    if (typeof value[key] !== 'string') throw new Error('Invalid journal input.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.date as string) || !(value.activities as string).trim()) throw new Error('Provide a date and activity notes.');
  return { date: value.date as string, company: value.company as string, activities: value.activities as string, learnings: value.learnings as string, additionalContext: value.additionalContext as string };
}

function authorized(supplied: string, expected: string): boolean {
  if (supplied.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/journal/')) return env.ASSETS.fetch(request);
    if (url.pathname === '/api/journal/status' && request.method === 'GET') {
      return json({ enabled: configured(env), reason: configured(env) ? 'Website AI is configured. Consent and an access key are required.' : 'Website AI has not been activated by the site owner.' });
    }
    if (url.pathname !== '/api/journal/draft') return json({ error: 'Not found.' }, 404);
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);
    if (!configured(env)) return json({ error: 'Website AI is not activated. Your notes were not sent to a model.' }, 503);
    if (request.headers.get('origin') !== url.origin) return json({ error: 'Use this website to request a draft.' }, 403);
    if (!authorized(request.headers.get('x-journal-access-key') ?? '', env.JOURNAL_AI_ACCESS_KEY!)) return json({ error: 'Website AI access key is missing or incorrect.' }, 401);
    if (!request.headers.get('content-type')?.includes('application/json')) return json({ error: 'Use JSON.' }, 415);
    let input: JournalWritingInput;
    try { input = await readInput(request); } catch (error) { return json({ error: (error as Error).message }, 400); }
    try {
      const result = await env.AI!.run(HOSTED_JOURNAL_MODEL, { messages: [{ role: 'system', content: JOURNAL_WRITING_RULES }, { role: 'user', content: journalSource(input) }], max_tokens: 1600, temperature: 0.5 });
      const narrative = result.response?.trim() ?? '';
      const paragraphs = narrative.split(/\n\s*\n/).filter(Boolean);
      if (!narrative || paragraphs.length > 4 || !/\b(I|my|me)\b/i.test(narrative) || !/[.!?]["”)]?$/.test(narrative) || /```|^\s*[-*•]\s|^\s*\d+[.)]\s|^\s*#{1,6}\s|^\s*(?:Here is|Word count:|Writing instructions:)/im.test(narrative)) return json({ error: 'The model did not return a clean first-person narrative. Please try again.' }, 502);
      return json({ narrative });
    } catch { return json({ error: 'AI drafting is unavailable. Please try again later; your local notes are kept.' }, 502); }
  },
};
