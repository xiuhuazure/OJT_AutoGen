import { useEffect, type ReactNode } from 'react';
import { useApp } from '@/state/store';
import { useRoute } from '@/state/router';
import { Shell } from '@/components/Shell';
import { PathPromptHost } from '@/components/ui';
import { Onboarding } from '@/pages/Onboarding';
import { Today } from '@/pages/Today';
import { CalendarPage } from '@/pages/Calendar';
import { DailyJournal } from '@/pages/DailyJournal';
import { Reports } from '@/pages/Reports';
import { EvidencePage } from '@/pages/Evidence';
import { FinalPage } from '@/pages/Final';
import { DefensePage } from '@/pages/Defense';
import { FilesPage } from '@/pages/Files';
import { SettingsPage } from '@/pages/Settings';
import { PartAPage } from '@/pages/PartA';

const ROUTES: Array<[string, () => ReactNode]> = [
  ['/today', () => <Today />],
  ['/calendar', () => <CalendarPage />],
  ['/journal/daily', () => <DailyJournal />],
  ['/reports', () => <Reports />],
  ['/evidence', () => <EvidencePage />],
  ['/final', () => <FinalPage />],
  ['/defense', () => <DefensePage />],
  ['/files', () => <FilesPage />],
  ['/settings', () => <SettingsPage />],
  ['/part-a', () => <PartAPage />],
];

export function App() {
  const phase = useApp((st) => st.phase);
  const error = useApp((st) => st.error);
  const mode = useApp((st) => st.s?.mode);
  const toasts = useApp((st) => st.toasts);
  const route = useRoute();
  useEffect(() => {
    void useApp.getState().boot();
  }, []);

  let body: ReactNode;
  if (phase === 'booting') body = <div className="onboard"><div className="empty">Opening your local workspace…</div></div>;
  else if (phase === 'error')
    body = (
      <div className="onboard">
        <div className="card onboardcard">
          <h2>OJT AutoGen could not start</h2>
          <p className="notice red">{error}</p>
        </div>
      </div>
    );
  else if (phase === 'onboarding') body = <Onboarding key={mode} />;
  else {
    const page = ROUTES.find(([p]) => route.path === p || route.path.startsWith(`${p}/`))?.[1] ?? ROUTES[0][1];
    body = <Shell>{page()}</Shell>;
  }
  return (
    <>
      {body}
      <PathPromptHost />
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>{t.text}</div>
        ))}
      </div>
    </>
  );
}
