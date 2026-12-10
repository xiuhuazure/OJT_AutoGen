import { useEffect, useState, type ReactNode } from 'react';
import {
  LayoutDashboard, CalendarDays, PenLine, FileText, Images, Layers, Presentation, FolderOpen, Settings, ShieldCheck, Bell, Plus, BellOff, Clock,
} from 'lucide-react';
import { useApp, useServices, act } from '@/state/store';
import { navigate, useRoute } from '@/state/router';
import { today } from '@/services/app/context';
import type { WorkspaceStatus } from '@/services/filesystem/workspace';
import { Pill } from './ui';

interface NavItem {
  path: string;
  label: string;
  icon: ReactNode;
  badge?: number | string | null;
  warn?: boolean;
}

export function Shell({ children }: { children: ReactNode }) {
  const s = useServices();
  const route = useRoute();
  const [ws, setWs] = useState<WorkspaceStatus | null>(null);
  const [bellOpen, setBellOpen] = useState(false);
  const rev = useApp((st) => st.rev);
  useEffect(() => {
    let live = true;
    s.ws.status().then((x) => live && setWs(x));
    return () => {
      live = false;
    };
  }, [s, rev]);

  const t = today(s.repo);
  const daily = safe(() => s.checklist.daily(t));
  const pending = daily ? daily.items.filter((i) => i.required && i.state !== 'completed' && i.state !== 'not_applicable').length : 0;
  const pa = s.partA.status();
  const inbox = s.reminders.inbox();
  const profile = s.repo.profile();
  const demo = s.mode === 'demo';

  const groups: Array<[string, NavItem[]]> = [
    ['DURING DEPLOYMENT', [
      { path: '/today', label: 'Today', icon: <LayoutDashboard size={17} />, badge: pending || null },
      { path: '/calendar', label: 'OJT Calendar', icon: <CalendarDays size={17} /> },
      { path: '/journal/daily', label: 'Daily Journal', icon: <PenLine size={17} /> },
      { path: '/reports', label: 'Weekly Journal & DTR', icon: <FileText size={17} /> },
      { path: '/evidence', label: 'Evidence & Visits', icon: <Images size={17} /> },
    ]],
    ['AFTER DEPLOYMENT', [
      { path: '/final', label: 'Final Compilation', icon: <Layers size={17} /> },
      { path: '/defense', label: 'Defense Preparation', icon: <Presentation size={17} /> },
    ]],
    ['WORKSPACE', [
      { path: '/files', label: 'Local Files & Backups', icon: <FolderOpen size={17} /> },
      { path: '/settings', label: 'Settings & Reminders', icon: <Settings size={17} /> },
      { path: '/part-a', label: 'Part A Clearance', icon: <ShieldCheck size={17} />, badge: pa.cleared ? null : `${pa.verified}/${pa.total}`, warn: !pa.cleared },
    ]],
  ];
  const active = (p: string) => route.path === p || (p !== '/today' && route.path.startsWith(p));
  const crumb = groups.flatMap(([g, items]) => items.map((i) => [g, i] as const)).find(([, i]) => active(i.path));

  return (
    <div>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="brand">
          <div className="brandmark">O</div>
          <div>
            <div className="brandname">OJT <span>AutoGen</span></div>
            <div className="brandsub">PRACTICUM DOCUMENTATION</div>
          </div>
        </div>
        {groups.map(([label, items]) => (
          <div key={label}>
            <div className="navlabel">{label}</div>
            {items.map((i) => (
              <button key={i.path} className={`navbtn ${active(i.path) ? 'active' : ''}`} onClick={() => navigate(i.path)} aria-current={active(i.path) ? 'page' : undefined}>
                {i.icon}
                {i.label}
                {i.badge ? <span className={`navbadge ${i.warn ? 'warn' : ''}`}>{i.badge}</span> : null}
              </button>
            ))}
          </div>
        ))}
        <div className="navspacer" />
        <div className="sidefoot">
          <div className="profilemini">
            <div className="avatar">{initials(profile?.full_name ?? '')}</div>
            <div style={{ minWidth: 0 }}>
              <div className="profilename">{profile?.full_name || 'Student'}</div>
              <div className="profilecourse">{demo ? 'DEMO DATA mode' : s.repo.placement()?.company_name}</div>
            </div>
          </div>
        </div>
      </aside>
      <div className="main">
        {demo && (
          <div className="demobanner" role="status">
            DEMO DATA — sample records only, kept in a separate database and workspace ·{' '}
            <button className="linkbtn" style={{ color: '#172744', textDecoration: 'underline' }} onClick={() => act(() => useApp.getState().openMode('real'))}>
              Return to my records
            </button>
          </div>
        )}
        <header className="topbar">
          <div className="crumb">{crumb ? `${crumb[0]} / ${crumb[1].label}` : ''}</div>
          <div className="topright">
            {ws && (
              <button className={`chip ${ws.configured && ws.accessible && ws.writable && ws.lastWriteOk ? 'ok' : 'bad'}`} title={ws.root ?? ''} onClick={() => navigate('/files')}>
                {!ws.configured ? 'No workspace folder' : !ws.accessible ? 'Workspace folder not found' : !ws.writable ? 'Workspace is read-only' : !ws.lastWriteOk ? 'Last save failed' : `Saved locally · ${ws.root?.split(/[\\/]/).pop()}`}
              </button>
            )}
            <button className="iconbtn" aria-label={`Notifications (${inbox.length})`} onClick={() => setBellOpen((v) => !v)}>
              <Bell size={16} />
              {inbox.length > 0 && <span className="dot">{inbox.length}</span>}
            </button>
            <button className="btn primary small" onClick={() => navigate(`/journal/daily?date=${t}`)}>
              <Plus size={14} /> Today's entry
            </button>
            {bellOpen && <NotificationCenter onClose={() => setBellOpen(false)} />}
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}

function NotificationCenter({ onClose }: { onClose: () => void }) {
  const s = useServices();
  const inbox = s.reminders.inbox();
  return (
    <div className="popover" role="dialog" aria-label="Notifications">
      <div className="spread mb">
        <b>Notifications</b>
        <button className="linkbtn" onClick={() => { onClose(); navigate('/settings?tab=reminders'); }}>Reminder settings →</button>
      </div>
      {!inbox.length && <div className="empty">You're all caught up.</div>}
      {inbox.map((n) => (
        <div className="notif" key={n.id}>
          <div className="spread">
            <b style={{ fontSize: 13 }}>{n.title}</b>
            <span className="tiny">{new Date(n.created_at).toLocaleString()}</span>
          </div>
          <div className="small muted" style={{ margin: '4px 0 8px' }}>{n.body}</div>
          <div className="row">
            {n.target_route && <button className="btn small soft" onClick={() => { onClose(); navigate(n.target_route); }}>Open</button>}
            <button className="btn small" onClick={() => act(() => s.reminders.snooze(n, '1h'))}><Clock size={12} /> 1 hour</button>
            <button className="btn small" onClick={() => act(() => s.reminders.snooze(n, 'tomorrow'))}>Tomorrow</button>
            <button className="btn small" onClick={() => act(() => s.reminders.snooze(n, 'next_workday'))}>Next workday</button>
            <button className="btn small ghost" onClick={() => act(() => s.reminders.dismiss(n))}><BellOff size={12} /> Dismiss</button>
          </div>
        </div>
      ))}
      <div className="tiny mt">
        <Pill>{s.platform.background.capabilities().note}</Pill>
      </div>
    </div>
  );
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).filter((w) => /^[A-Z]/.test(w)).slice(0, 1).concat(name.split(/\s+/).filter(Boolean).slice(-1)).map((w) => w[0]).join('').toUpperCase() || 'ST';
}

export function safe<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}
