import { useState } from 'react';
import { CalendarDays, Clock, FileText, Images, PenLine, AlertTriangle } from 'lucide-react';
import { useServices, act } from '@/state/store';
import { navigate } from '@/state/router';
import { appNow, buildContext } from '@/services/app/context';
import { dayInfo, hoursSummary, projectCompletion, DAY_STATUS_LABEL, EXCEPTION_LABELS, weekBounds } from '@/services/schedule/engine';
import { addDays, eachDate, formatLong, formatWithWeekday, weekdayName } from '@/services/time/dates';
import { formatHours } from '@/services/time/hours';
import type { ChecklistItem } from '@/services/checklist/checklist';
import { Card, ChecklistRows, PageHead, Pill, Progress, Notice, ReasonModal, Field } from '@/components/ui';
import { safe } from '@/components/Shell';

export function Today() {
  const s = useServices();
  const now = appNow(s.repo);
  const t = now.date;
  const ctx = buildContext(s.repo, now);
  const h = hoursSummary(ctx);
  const daily = s.checklist.daily(t);
  const info = daily.info;
  const week = info.weekNumber;
  const weekly = week ? safe(() => s.checklist.weekly(week)) : null;
  const impacted = safe(() => s.weekly.impactedWeeks()) ?? [];
  const proj = projectCompletion(ctx);
  const first = (s.repo.profile()?.full_name ?? '').split(' ')[0];
  const greet = now.minutes < 12 * 60 ? 'Good morning' : now.minutes < 18 * 60 ? 'Good afternoon' : 'Good evening';
  const [override, setOverride] = useState<ChecklistItem | null>(null);
  const [quick, setQuick] = useState(s.repo.dailyLog(t)?.original_note ?? '');
  const [focused, setFocused] = useState(() => localStorage.getItem('ojt-focus') !== 'off');

  // past workdays that still need attention (one list, never a flood)
  const overdue = ctx.placement?.start_date ? eachDate(addDays(t, -21) < ctx.placement.start_date ? ctx.placement.start_date : addDays(t, -21), addDays(t, -1)).filter((d) => dayInfo(ctx, d).overdue) : [];
  const upcoming = [
    ...ctx.exceptions.filter((e) => e.end_date >= t && e.start_date <= addDays(t, 30)).map((e) => ({ date: e.start_date, title: e.title, kind: EXCEPTION_LABELS[e.exception_type], tone: e.approval_status === 'confirmed' || e.approval_status === 'approved' ? 'amber' : 'blue' })),
    ...s.repo.events().filter((e) => e.end_date >= t && e.start_date <= addDays(t, 30)).map((e) => ({ date: e.start_date, title: e.title, kind: 'Event', tone: 'purple' })),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
  const wb = week && ctx.placement?.start_date ? weekBounds(week, ctx.placement.start_date) : null;
  const weekDays = wb ? eachDate(wb.start, wb.end).map((d) => dayInfo(ctx, d)).filter((d) => d.scheduledByPattern || d.attendance || d.blocking) : [];
  const confirmedThisWeek = weekDays.filter((d) => d.status === 'complete').length;
  const expectedThisWeek = weekDays.filter((d) => d.expectedWorkday || d.attendance).length;
  const evidenceCount = wb ? s.repo.evidence({ start: wb.start, end: wb.end }).length : 0;
  const inbox = s.reminders.inbox().slice(0, 4);

  return (
    <div className={focused ? 'daily-focus' : ''}>
      <PageHead eyebrow="Your OJT workspace" title={`${greet}${first ? `, ${first}` : ''}.`} sub={<>{formatWithWeekday(t)} · <b>{daily.dayTypeLabel}</b>. {daily.summary}</>}>
        <button className="btn" onClick={() => navigate('/calendar')}><CalendarDays size={14} /> Open calendar</button>
        <button className="btn primary" onClick={() => navigate(`/journal/daily?date=${t}`)}><PenLine size={14} /> {info.expectedWorkday || info.attendance ? "Complete today's log" : 'Record today anyway'}</button>
      </PageHead>

      <section className="routine" aria-label="Your daily routine">
        <div className="spread"><div><span className="eyebrow">A simple daily routine</span><h2>Your day, documented.</h2><p>Plan for 30 minutes. Start with a few notes, review the draft, then confirm.</p></div><button className="btn small" aria-pressed={focused} onClick={() => { setFocused(!focused); localStorage.setItem('ojt-focus', focused ? 'off' : 'on'); }}>{focused ? 'Show full dashboard' : 'Focus on today'}</button></div>
        <div className="routine-steps">
          <button onClick={() => navigate(`/journal/daily?date=${t}`)}><b>1 · Check your time</b><span>5 min · Review attendance</span></button>
          <button onClick={() => document.getElementById('quick-notes')?.focus()}><b>2 · Capture the work</b><span>10 min · Tasks, tools and results</span></button>
          <button onClick={() => navigate(`/journal/daily?date=${t}`)}><b>3 · Review & finish</b><span>15 min · Edit, add a photo, confirm</span></button>
        </div>
      </section>

      {impacted.length > 0 && (
        <Notice tone="amber">
          <AlertTriangle size={14} /> Records changed after export for Week {impacted.join(', ')}. <button className="linkbtn" onClick={() => navigate(`/reports?week=${impacted[0]}`)}>Review and regenerate →</button>
        </Notice>
      )}

      <div className="grid g4 mt dashboard-metrics">
        <Card>
          <div className="spread"><Pill tone={h.percent >= 100 ? 'green' : 'blue'}>{h.percent >= 100 ? 'Completed' : 'In progress'}</Pill><div className="metricicon"><Clock size={16} /></div></div>
          <div className="metric">{formatHours(h.approvedHours)} / {formatHours(h.requiredHours, 0)}</div>
          <div className="metriclabel">Approved OJT hours · {formatHours(h.remainingHours)} remaining</div>
          <div className="mt"><Progress value={h.percent} /></div>
          {h.provisionalHours > 0 && <div className="tiny mt">+{formatHours(h.provisionalHours)} provisional (not yet confirmed)</div>}
        </Card>
        <Card>
          <div className="spread"><Pill>Week {week ?? '—'}</Pill><div className="metricicon"><CalendarDays size={16} /></div></div>
          <div className="metric">{confirmedThisWeek} / {expectedThisWeek}</div>
          <div className="metriclabel">Days confirmed this week</div>
          <div className="tiny mt">{proj.date ? `Projected completion: ${formatLong(proj.date)} (${proj.remainingWorkdays} workdays)` : 'Completion date depends on your schedule.'}</div>
        </Card>
        <Card>
          <div className="spread"><Pill tone={weekly && weekly.completed === weekly.total ? 'green' : 'amber'}>{weekly ? `${weekly.completed}/${weekly.total}` : '—'}</Pill><div className="metricicon"><FileText size={16} /></div></div>
          <div className="metric">{weekly ? Math.round((weekly.completed / Math.max(1, weekly.total)) * 100) : 0}%</div>
          <div className="metriclabel">Weekly documentation</div>
          <button className="linkbtn mt" onClick={() => navigate(`/reports${week ? `?week=${week}` : ''}`)}>Weekly closing →</button>
        </Card>
        <Card>
          <div className="spread"><Pill>This week</Pill><div className="metricicon"><Images size={16} /></div></div>
          <div className="metric">{evidenceCount}</div>
          <div className="metriclabel">Evidence items</div>
          <button className="linkbtn mt" onClick={() => navigate('/evidence')}>Evidence manager →</button>
        </Card>
      </div>

      <div className="grid g21 mt">
        <div className="stack">
          <Card title="Today's checklist" right={<><span className="tiny">{formatWithWeekday(t)}</span><Pill tone={daily.completed === daily.total ? 'green' : ''}>{daily.completed}/{daily.total}</Pill></>}>
            <ChecklistRows items={daily.items} onOverride={setOverride} />
          </Card>
          <Card title="Quick daily entry" right={<button className="linkbtn" onClick={() => navigate(`/journal/daily?date=${t}`)}>Open full journal →</button>}>
            <Field label="What did you do today? Informal notes are fine." hint="Saved locally as you type. The journal narrative is drafted from these notes for your review.">
            <textarea id="quick-notes" rows={6} value={quick} onChange={(e) => { setQuick(e.target.value); s.daily.autosaveNote(t, e.target.value); }} placeholder={'What did you work on?\nWhich tools did you use?\nWhat did you finish or learn?'} />
            </Field>
            <button className="btn primary" disabled={!quick.trim()} onClick={() => navigate(`/journal/daily?date=${t}&prepare=1`)}>Prepare journal narrative →</button>
          </Card>
        </div>
        <div className="stack">
          <div className="bigcallout">
            <h3>Next action</h3>
            <p>{daily.nextAction ? daily.nextAction.label : overdue.length ? `${overdue.length} past workday(s) still need records.` : 'Nothing pending for today.'}</p>
            {daily.nextAction && <button className="btn primary small mt" onClick={() => navigate(daily.nextAction!.route)}>Continue →</button>}
            {!daily.nextAction && overdue.length > 0 && <button className="btn small mt" onClick={() => navigate(`/journal/daily?date=${overdue[0]}`)}>Catch up →</button>}
          </div>
          {overdue.length > 0 && (
            <Card title="Needs attention" right={<Pill tone="red">{overdue.length}</Pill>}>
              {overdue.slice(0, 5).map((d) => (
                <div className="spread small" key={d} style={{ padding: '5px 0' }}>
                  <span>{weekdayName(d).slice(0, 3)}, {formatLong(d)} · <span className="muted">{DAY_STATUS_LABEL[dayInfo(ctx, d).status]}</span></span>
                  <button className="linkbtn" onClick={() => navigate(`/journal/daily?date=${d}`)}>Fix →</button>
                </div>
              ))}
            </Card>
          )}
          <Card title="This week" right={<button className="linkbtn" onClick={() => navigate(`/reports${week ? `?week=${week}` : ''}`)}>Weekly closing →</button>}>
            <div className="minitimeline">
              {weekDays.map((d) => (
                <button key={d.date} className="miniday" onClick={() => navigate(`/journal/daily?date=${d.date}`)}>
                  <strong>{weekdayName(d.date).slice(0, 3)} {+d.date.slice(8)}</strong>
                  <span>{d.status === 'complete' ? '✓ Confirmed' : d.blocking ? d.blocking.title : DAY_STATUS_LABEL[d.status]}</span>
                </button>
              ))}
            </div>
            {weekly && <div className="mt"><Progress value={(weekly.completed / Math.max(1, weekly.total)) * 100} /></div>}
          </Card>
          <Card title="Upcoming" right={<button className="linkbtn" onClick={() => navigate('/calendar?view=agenda')}>Calendar →</button>}>
            {!upcoming.length && <div className="tiny">No holidays, leave, or events in the next 30 days.</div>}
            {upcoming.map((u, i) => (
              <div className="agendaitem" key={i}>
                <div className="agendaDate"><b>{+u.date.slice(8)}</b><span>{weekdayName(u.date).slice(0, 3).toUpperCase()}</span></div>
                <div><div className="small"><b>{u.title}</b></div><Pill tone={u.tone}>{u.kind}</Pill></div>
              </div>
            ))}
          </Card>
          <Card title="Recent notifications" right={<button className="linkbtn" onClick={() => navigate('/settings?tab=reminders')}>Settings →</button>}>
            {!inbox.length && <div className="tiny">No new reminders.</div>}
            {inbox.map((n) => (
              <div key={n.id} className="small" style={{ padding: '5px 0' }}>
                <b>{n.title}</b> <button className="linkbtn" onClick={() => navigate(n.target_route || '/today')}>Open</button>
              </div>
            ))}
          </Card>
        </div>
      </div>

      {override && (
        <ReasonModal
          title={`Mark "${override.label}" manually`}
          label="Reason (kept in your audit history)"
          confirmLabel="Mark as not applicable"
          onCancel={() => setOverride(null)}
          onConfirm={(reason) => act(() => { s.checklist.setOverride('daily', t, override.key, 'not_applicable', reason); setOverride(null); }, 'Checklist item marked.')}
        >
          <Notice>Only optional, school-specific items can be marked manually. Attendance, notes, and confirmation always come from your actual records.</Notice>
          {override.overridden && <button className="btn small mt" onClick={() => act(() => { s.checklist.clearOverride('daily', t, override.key); setOverride(null); })}>Remove existing override</button>}
        </ReasonModal>
      )}
    </div>
  );
}
