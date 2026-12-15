export const HOSTED_ACCESS_SESSION_KEY = 'ojt-journal-ai-access';
export function hostedAccessKey(): string { try { return sessionStorage.getItem(HOSTED_ACCESS_SESSION_KEY) ?? ''; } catch { return ''; } }
export function setHostedAccessKey(value: string): void { if (value.trim()) sessionStorage.setItem(HOSTED_ACCESS_SESSION_KEY, value.trim()); else sessionStorage.removeItem(HOSTED_ACCESS_SESSION_KEY); }
export const hostedUrl = (path: 'status' | 'draft') => new URL(`/api/journal/${path}`, window.location.origin).href;
