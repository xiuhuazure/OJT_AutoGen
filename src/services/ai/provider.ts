/**
 * Compatibility adapter for older records and services.
 * Narrative drafting is entirely local; no AI provider is contacted.
 */
import type { AISettings } from '@/types/domain';
import type { Platform } from '@/platform/types';
export class AIUnavailableError extends Error {}
export interface AIStatus { enabled: boolean; ready: boolean; reason: string }
export class AIService {
  constructor(_platform: Platform, _settings: () => AISettings) {}
  async status(): Promise<AIStatus> {
    return { enabled: false, ready: false, reason: 'Writing uses local rules only. No AI service is used.' };
  }
  async section(_instruction: string, _source: string): Promise<{ text: string; flags: string[] }> {
    throw new AIUnavailableError('AI drafting has been removed. Use the built-in writing tools.');
  }
}
