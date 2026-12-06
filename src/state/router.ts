/** Minimal hash router: `#/journal/daily?date=2026-12-14`. Routes match reminder targets. */
import { useSyncExternalStore } from 'react';

export interface Route {
  path: string;
  query: Record<string, string>;
}

function parse(): Route {
  const raw = window.location.hash.replace(/^#/, '') || '/today';
  const [path, qs = ''] = raw.split('?');
  return { path: path || '/today', query: Object.fromEntries(new URLSearchParams(qs)) };
}

let current = parse();
const listeners = new Set<() => void>();
window.addEventListener('hashchange', () => {
  current = parse();
  listeners.forEach((l) => l());
  document.querySelector('.main')?.scrollTo?.(0, 0);
  window.scrollTo(0, 0);
});

export function useRoute(): Route {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

export function navigate(to: string): void {
  window.location.hash = to.startsWith('#') ? to : `#${to}`;
}

/** Replace a query value on the current route. */
export function setQuery(patch: Record<string, string | null>): void {
  const q = { ...current.query };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete q[k];
    else q[k] = v;
  }
  const qs = new URLSearchParams(q).toString();
  navigate(`${current.path}${qs ? `?${qs}` : ''}`);
}
