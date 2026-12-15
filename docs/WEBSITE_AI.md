# Website narrative drafting

The journal writing standard is defined in `src/services/ai/journalPrompt.ts`: first-person student voice, 3–4 paragraphs, 250–400 words when supported, no invented events or learning, and plain paragraphs only. The site can send the current day's activities, learnings and additional context to a model through its own Worker endpoint. Images, personal profile fields and the complete database are not sent.

## Activation is separate from publishing

The endpoint ships **disabled**, without an AI binding or access key. Deployment alone does not perform model inference. Do not activate without the site owner's approval of Cloudflare Workers AI usage and pricing.

After that approval, in the Cloudflare account that owns the production Worker:

1. Add `"ai": { "binding": "AI" }` to `wrangler.jsonc` so the Workers AI binding is retained by subsequent Git deployments.
2. Set a secret named `JOURNAL_AI_ACCESS_KEY` to a private, randomly generated value of at least 24 characters. Do not commit the secret to Git.
3. Change `JOURNAL_AI_ENABLED` to `true` in the Wrangler configuration and deploy. The repository configuration is authoritative on later deployments.
4. In the app, choose Website AI under Settings → AI drafting, give consent, enable drafting, and enter the owner's access key. This key is kept in session storage only.

The protected endpoint uses `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, a 16 KB input limit, and a 1,600-token output limit. It does not log request bodies or provider exceptions. Requests need a matching Origin and access key. Account-level quotas and usage alerts should be reviewed by the owner before activation. Do not expose the access key in public client code.

If setup, consent or the key is missing, the app labels its output as offline cleanup. That fallback corrects and organizes the supplied wording; it does not paste generic paragraphs to simulate model-generated prose. A failed AI request leaves the student's local notes intact and displays an error/fallback notice.

References:

- https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/
- https://developers.cloudflare.com/workers-ai/platform/pricing/
