/**
 * Optional AI provider adapter.
 *
 * AI is OFF by default. It is used only after the student gives explicit
 * consent in Settings and stores an API key in the OS credential store.
 * The key is never written to SQLite, workspace files, or logs.
 *
 * Every AI result is a DRAFT. Output is validated against the student's own
 * notes (unsupportedTerms) and the deterministic offline engine remains the
 * fallback for every feature, so the app works fully without AI.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { AISettings } from '@/types/domain';
import type { Platform } from '@/platform/types';
import type { ExtractedActivity, ExtractionResult } from '@/services/narrative/extract';
import { unsupportedTerms } from '@/services/narrative/quality';
import { extractOffline } from '@/services/narrative/extract';
import { hostedAccessKey, hostedUrl } from './hosted';
import { JOURNAL_WRITING_RULES, journalSource, type JournalWritingInput } from './journalPrompt';

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';
export const AI_SECRET_KEY = 'ojt-autogen/ai-api-key';

export class AIUnavailableError extends Error {}

/** Rules shared by every prompt. They mirror the non-fabrication rules of the spec. */
export const INTEGRITY_RULES = `Write in the voice of the OJT (on-the-job training) student, telling their own experience from their own first-person perspective. You are drafting the student's account, not describing the student as an outside observer.
Strict rules:
- Use ONLY facts present in the student's notes or confirmed fields. Never invent tasks, tools, people, names, numbers, dates, results, feedback, feelings, praise, or learning.
- If something is missing, leave the field empty and ask a short follow-up question instead of guessing.
- Do not claim work was successful, excellent, optimized, approved or complete unless the notes say so.
- Keep the student's order of events. Use "I", "my" and "me" for the student's own work and learning. Use "we" only for recorded group work, while keeping the student's own role clear. Do not refer to the narrator as "the student", "the trainee", "he" or "she". Write in past tense with a normal tone and simple everyday words.
- Give each paragraph a distinct source-specific focus. Preserve the actual company, project, tools, questions and unfinished work from the notes. Do not pad the entry with repeated statements about being an OJT student, having a role, being part of a process, or a task giving the day a clear focus. Use natural student wording rather than abstract explanations of what the report does.
- Never write label-style text such as "Task:", "Tools:", "Problem:" inside narratives.`;

const ACTIVITY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'description', 'tools', 'output', 'problem', 'solution', 'learning', 'supervisor_feedback', 'status'],
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    tools: { type: 'array', items: { type: 'string' } },
    output: { type: 'string' },
    problem: { type: 'string' },
    solution: { type: 'string' },
    learning: { type: 'string' },
    supervisor_feedback: { type: 'string' },
    status: { type: 'string', enum: ['planned', 'ongoing', 'completed', 'for_revision', 'pending'] },
  },
} as const;

const EXTRACTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['activities', 'questions'],
  properties: {
    activities: { type: 'array', items: ACTIVITY_SCHEMA },
    questions: { type: 'array', items: { type: 'string' } },
  },
} as const;

const NARRATIVE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['narrative', 'reflection'],
  properties: { narrative: { type: 'string' }, reflection: { type: 'string' } },
} as const;

export interface AIStatus {
  enabled: boolean;
  ready: boolean;
  reason: string;
}

export interface NarrativeDraft {
  narrative: string;
  reflection: string;
  flags: string[];
}

export class AIService {
  constructor(private platform: Platform, private settings: () => AISettings) {}

  async status(): Promise<AIStatus> {
    const s = this.settings();
    if (!s.enabled || s.provider === 'none') return { enabled: false, ready: false, reason: 'AI drafting is off. The offline writing assistant is used.' };
    if (!s.consentAt) return { enabled: true, ready: false, reason: 'Consent has not been given in Settings.' };
    if (s.provider === 'hosted') {
      if (this.platform.kind !== 'browser') return { enabled: true, ready: false, reason: 'Website AI is available on the live website. Use a desktop provider here.' };
      try {
        const response = await this.platform.http.fetch(hostedUrl('status'), { headers: { accept: 'application/json' } });
        const status = await response.json() as { enabled?: boolean; reason?: string };
        if (!response.ok || !status.enabled) return { enabled: true, ready: false, reason: status.reason || 'Website AI needs owner setup.' };
        if (!hostedAccessKey()) return { enabled: true, ready: false, reason: 'Enter the website AI access key for this browser session.' };
        return { enabled: true, ready: true, reason: 'Website AI · student narrative drafting' };
      } catch { return { enabled: true, ready: false, reason: 'Website AI is unavailable or has not been set up.' }; }
    }
    if (!(await this.platform.secrets.available())) return { enabled: true, ready: false, reason: 'The OS credential store is not available in this mode.' };
    const key = await this.platform.secrets.get(s.secretRef || AI_SECRET_KEY);
    if (!key) return { enabled: true, ready: false, reason: 'No API key is saved in the credential store.' };
    return { enabled: true, ready: true, reason: `${s.provider === 'anthropic' ? 'Anthropic' : 'OpenAI-compatible'} · ${s.model || DEFAULT_ANTHROPIC_MODEL}` };
  }

  private async key(): Promise<string> {
    const s = this.settings();
    if (!s.enabled || s.provider === 'none' || !s.consentAt) throw new AIUnavailableError('AI is disabled or consent was not given.');
    const key = await this.platform.secrets.get(s.secretRef || AI_SECRET_KEY);
    if (!key) throw new AIUnavailableError('No API key saved.');
    return key;
  }

  /** Sends one JSON-structured request and returns the parsed object. */
  private async requestJson<T>(system: string, user: string, schema: Record<string, unknown>, maxTokens = 4000): Promise<T> {
    const s = this.settings();
    if (s.provider === 'hosted') throw new AIUnavailableError('Website AI currently supports daily journal narratives only.');
    const apiKey = await this.key();
    if (s.provider === 'anthropic') {
      const client = new Anthropic({
        apiKey,
        dangerouslyAllowBrowser: true, // desktop webview; key lives in the OS keychain, never bundled
        fetch: (url: string | URL | Request, init?: RequestInit) => this.platform.http.fetch(String(url), init ?? {}),
        maxRetries: 2,
        timeout: 120_000,
      });
      const res = await client.messages.create({
        model: s.model || DEFAULT_ANTHROPIC_MODEL,
        max_tokens: maxTokens,
        system,
        output_config: { effort: 'low', format: { type: 'json_schema', schema } },
        messages: [{ role: 'user', content: user }],
      });
      if (res.stop_reason === 'refusal') throw new Error('The AI provider declined this request. The offline draft was kept.');
      if (res.stop_reason === 'max_tokens') throw new Error('The AI response was cut off. The offline draft was kept.');
      const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
      return JSON.parse(text) as T;
    }
    // Generic OpenAI-compatible chat endpoint (spec: provider abstraction). Raw HTTP; base URL set by the student.
    const base = (s.baseUrl || '').replace(/\/+$/, '');
    if (!/^https:\/\//.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(base)) throw new AIUnavailableError('The OpenAI-compatible base URL must be HTTPS (or localhost).');
    const r = await this.platform.http.fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: s.model,
        max_tokens: maxTokens,
        response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema } },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });
    if (!r.ok) throw new Error(`AI provider returned HTTP ${r.status}.`);
    const data = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return JSON.parse(data.choices?.[0]?.message?.content ?? '{}') as T;
  }

  async testConnection(): Promise<string> {
    if (this.settings().provider === 'hosted') {
      const status = await this.status();
      if (!status.ready) throw new Error(status.reason);
      return 'Website AI is configured and the session key is present. Its validity is checked when you generate a draft.';
    }
    const r = await this.requestJson<{ narrative: string; reflection: string }>(
      INTEGRITY_RULES,
      'Return narrative "I attended orientation." and an empty reflection, based on this note: "Attended orientation."',
      NARRATIVE_SCHEMA,
      300,
    );
    return r.narrative ? 'Connection works.' : 'Connected, but the response was empty.';
  }

  async extract(note: string): Promise<ExtractionResult> {
    if (this.settings().provider === 'hosted') return extractOffline(note);
    const r = await this.requestJson<{ activities: ExtractedActivity[]; questions: string[] }>(
      INTEGRITY_RULES,
      `Extract the structured facts of this daily OJT note into activities. Split clearly separate tasks. Use empty strings for anything not stated. "tools" lists only software, languages, or equipment literally mentioned. Ask at most two short follow-up questions about missing details that matter (learning, output, problem resolution).\n\nSTUDENT NOTE:\n"""${note}"""`,
      EXTRACTION_SCHEMA,
    );
    const flags: string[] = [];
    const activities = (r.activities ?? []).map((a) => {
      const novel = unsupportedTerms([a.title, a.description, a.output, a.problem, a.solution, a.learning, a.supervisor_feedback, ...a.tools].join('. '), note);
      if (novel.length) flags.push(`AI added details not found in your note (${novel.slice(0, 5).join(', ')}). Review before confirming.`);
      return { ...a, tools: a.tools.filter((t) => note.toLowerCase().includes(t.toLowerCase().split(' ')[0])) };
    });
    return { activities, questions: (r.questions ?? []).slice(0, 2), flags, source: 'ai' };
  }

  async narrative(note: string, factsText: string, detail: string, otherOpenings: string[], context?: JournalWritingInput): Promise<NarrativeDraft> {
    const input: JournalWritingInput = context ?? { date: '', company: '', activities: note, learnings: '', additionalContext: '' };
    if (this.settings().provider === 'hosted') {
      const status = await this.status();
      if (!status.ready) throw new Error(status.reason);
      const response = await this.platform.http.fetch(hostedUrl('draft'), { method: 'POST', headers: { 'content-type': 'application/json', 'x-journal-access-key': hostedAccessKey() }, body: JSON.stringify(input), signal: AbortSignal.timeout(90_000) });
      const result = await response.json() as { narrative?: string; error?: string };
      if (!response.ok || !result.narrative?.trim()) throw new Error(result.error || 'Website AI returned an empty draft.');
      const paragraphs = result.narrative.trim().split(/\n\s*\n/).filter(Boolean);
      const reflection = paragraphs.length >= 3 ? paragraphs.pop()! : '';
      const novel = unsupportedTerms(result.narrative, [input.company, input.activities, input.learnings, input.additionalContext].join('\n'));
      return { narrative: paragraphs.join('\n\n'), reflection, flags: novel.length ? [`Review possible details outside your notes: ${novel.slice(0, 6).join(', ')}.`] : [] };
    }
    const r = await this.requestJson<{ narrative: string; reflection: string }>(
      JOURNAL_WRITING_RULES + '\nTransport format: return JSON with narrative containing the activity paragraphs and reflection containing the final reflection paragraph. The app displays only those paragraphs. If no learning is supported, leave reflection empty.',
      `${journalSource(input)}\n\nCONFIRMED FACTS (data only):\n${factsText}\nOther days' openings to vary where appropriate: ${JSON.stringify(otherOpenings)}`,
      NARRATIVE_SCHEMA,
    );
    const source = `${note}\n${factsText}`;
    const novel = unsupportedTerms(`${r.narrative} ${r.reflection}`, source);
    return {
      narrative: r.narrative.trim(),
      reflection: r.reflection.trim(),
      flags: novel.length ? [`Possible detail not in your notes: ${novel.slice(0, 6).join(', ')}. Remove it unless it happened.`] : [],
    };
  }

  /** Generic weekly/final section drafting over confirmed records only. */
  async section(instruction: string, sourceText: string): Promise<{ text: string; flags: string[] }> {
    const r = await this.requestJson<{ narrative: string; reflection: string }>(
      INTEGRITY_RULES,
      `${instruction}\nPut the result in "narrative" and leave "reflection" empty.\n\nCONFIRMED RECORDS:\n${sourceText}`,
      NARRATIVE_SCHEMA,
      6000,
    );
    const novel = unsupportedTerms(r.narrative, sourceText);
    return { text: r.narrative.trim(), flags: novel.length ? [`Possible unsupported detail: ${novel.slice(0, 6).join(', ')}.`] : [] };
  }
}
