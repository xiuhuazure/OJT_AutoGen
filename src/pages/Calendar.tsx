/**
 * OJT Calendar (V4 §V4.1): month / week / agenda. Blocks (holidays, leave,
 * closures) are schedule exceptions — they change expected workdays and
 * suppress reminders but NEVER create rendered hours.
 */
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Ban, PenLine, Trash2 } from 'lucide-react';
import { useServices, act } from '@/state/store';
import { navigate, setQuery, useRoute } from '@/state/router';
import { buildContext } from '@/services/app/context';
import { blockConflicts, dayInfo, DAY_STATUS_LABEL, EXCEPTION_LABELS, overlappingExceptions, type DayInfo, type ScheduleContext } from '@/services/schedule/engine';
import { addDays, addMonths, eachDate, endOfMonth, formatLong, formatMonthYear, formatRange, formatWithWeekday, startOfMonth, startOfWeek, weekdayName, type ISODate } from '@/services/time/dates';
import { formatHours, formatTime12 } from '@/services/time/hours';
import type { ApprovalStatus, CalendarEventType, ExceptionType, ScheduleException } from '@/types/domain';
import { Card, Field, Modal, Notice, PageHead, Pill, Tabs } from '@/components/ui';

type View = 'month' | 'week' | 'agenda';

const LEGEND: Array<[string, string]> = [
  ['complete', 'Completed'], ['pending', 'Scheduled / pending'], ['missing', 'Missing log / absent'], ['holiday', 'Holiday / closure'], ['leave', 'Leave'], ['event', 'Event'],
];
const LEGEND_COLOR: Record<string, string> = { complete: '#087749', pending: '#3266bb', missing: '#b54848', holiday: '#d4a800', leave: '#7855ad', event: '#375a75' };

function dayTags(ctx: ScheduleContext, d: DayInfo, events: Array<{ start_date: string; end_date: string; title: string }>): Array<{ cls: string; text: string }> {
  const tags: Array<{ cls: string; text: string }> = [];
  for (const e of d.exceptions) {
    const leave = e.exception_type === 'approved_leave' || e.exception_type === 'planned_leave';
    tags.push({ cls: leave ? 'leave' : 'holiday', text: `${e.title}${e.approval_status === 'planned' || e.approval_status === 'requested' ? ' (pending)' : ''}` });
  }
  if (d.attendance) {
    const def = ctx.statusDefs.find((x) => x.key === d.attendance!.status);
    if (d.status === 'complete') tags.push({ cls: 'complete', text: `✓ ${formatHours(d.attendance.rendered_minutes / 60)} h` });
    else if (def && !def.countsHours) tags.push({ cls: d.attendance.status === 'absent' ? 'missing' : 'holiday', text: def.label });
    else tags.push({ cls: 'pending', text: DAY_STATUS_LABEL[d.status] });
  } else if (d.overdue) tags.push({ cls: 'missing', text: 'Missing log' });
  else if (d.expectedWorkday) tags.push({ cls: 'pending', text: d.status === 'today_pending' ? 'Today' : 'Workday' });
  for (const e of events) if (e.start_date <= d.date && e.end_date >= d.date) tags.push({ cls: 'event', text: e.title });
  return tags;
}

export function CalendarPage() {
  const s = useServices();
  const route = useRoute();
  const ctx = buildContext(s.repo);
  const view = (route.query.view as View) || 'month';
  const selected = (route.query.date as ISODate) || ctx.today;
  const anchor = (route.query.month as ISODate) || startOfMonth(selected);
  const [blockOpen, setBlockOpen] = useState<null | { start: ISODate; end: ISODate; edit?: ScheduleException }>(null);
  const [eventOpen, setEventOpen] = useState<ISODate | null>(null);
  const events = s.repo.events();

  const monthDays = useMemo(() => {
    const first = startOfWeek(startOfMonth(anchor), 0);
    return eachDate(first, addDays(first, 41));
  }, [anchor]);
  const weekStart = startOfWeek(selected, 0);
  const sel = dayInfo(ctx, selected);
  const sched = ctx.schedules[ctx.schedules.length - 1];

  const shift = (dir: number) => {
    if (view === 'month') setQuery({ month: addMonths(startOfMonth(anchor), dir) });
    else if (view === 'week') setQuery({ date: addDays(selected, dir * 7) });
    else setQuery({ date: addDays(selected, dir * 30) });
  };

  return (
    <div>
      <PageHead eyebrow="Schedule and attendance" title="OJT Calendar" sub="Your workdays, daily records, holidays, leave, and documentation tasks in one place. Select a date to inspect or update it.">
        <button className="btn" onClick={() => navigate(`/journal/daily?date=${selected}`)}><PenLine size={14} /> Daily entry</button>
        <button className="btn" onClick={() => setEventOpen(selected)}><Plus size={14} /> Event</button>
        <button className="btn navy" onClick={() => setBlockOpen({ start: selected, end: selected })}><Ban size={14} /> Block dates</button>
      </PageHead>

      <div className="grid g21">
        <Card>
          <div className="calendarhead">
            <div className="row">
              <button className="btn small" aria-label="Previous" onClick={() => shift(-1)}><ChevronLeft size={15} /></button>
              <div className="monthlabel">{view === 'month' ? formatMonthYear(anchor) : view === 'week' ? formatRange(weekStart, addDays(weekStart, 6)) : `From ${formatLong(selected)}`}</div>
              <button className="btn small" aria-label="Next" onClick={() => shift(1)}><ChevronRight size={15} /></button>
              <button className="btn small" onClick={() => setQuery({ date: ctx.today, month: startOfMonth(ctx.today) })}>Today</button>
            </div>
            <Tabs<View> tabs={[['month', 'Month'], ['week', 'Week'], ['agenda', 'Agenda']]} value={view} onChange={(v) => setQuery({ view: v })} />
          </div>

          {view === 'month' && (
            <>
              <div className="weekdays">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="weekday">{d}</div>)}</div>
              <div className="monthgrid">
                {monthDays.map((d) => {
                  const info = dayInfo(ctx, d);
                  const tags = dayTags(ctx, info, events);
                  return (
                    <button key={d} className={`calday ${d.slice(0, 7) !== anchor.slice(0, 7) ? 'out' : ''} ${d === selected ? 'selected' : ''} ${d === ctx.today ? 'today' : ''}`} onClick={() => setQuery({ date: d })} aria-label={`${formatWithWeekday(d)}: ${DAY_STATUS_LABEL[info.status]}`}>
                      <span className="calnum">{+d.slice(8)}</span>
                      <span className="caldots">{tags.slice(0, 3).map((t, i) => <span key={i} className={`calevent ${t.cls}`}>{t.text}</span>)}{tags.length > 3 && <span className="tiny">+{tags.length - 3} more</span>}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {view === 'week' && (
            <div className="weekcols">
              {eachDate(weekStart, addDays(weekStart, 6)).map((d) => {
                const info = dayInfo(ctx, d);
                return (
                  <button key={d} className={`weekcol calday ${d === selected ? 'selected' : ''} ${d === ctx.today ? 'today' : ''}`} onClick={() => setQuery({ date: d })}>
                    <span className="calnum">{weekdayName(d).slice(0, 3)} {+d.slice(8)}</span>
                    {info.shift && info.expectedWorkday && <span className="tiny">{formatTime12(info.shift.timeIn)} – {formatTime12(info.shift.timeOut)}</span>}
                    {info.attendance?.time_in && <span className="tiny">Actual: {formatTime12(info.attendance.time_in)} – {formatTime12(info.attendance.time_out)}</span>}
                    <span className="caldots">{dayTags(ctx, info, events).map((t, i) => <span key={i} className={`calevent ${t.cls}`} style={{ whiteSpace: 'normal' }}>{t.text}</span>)}</span>
                  </button>
                );
              })}
            </div>
          )}

          {view === 'agenda' && <Agenda ctx={ctx} from={selected} />}

          <div className="legendrow">{LEGEND.map(([k, l]) => <span key={k} className="legend"><i style={{ background: LEGEND_COLOR[k] }} />{l}</span>)}</div>
        </Card>

        <div className="stack">
          <Card title="Selected date" right={<Pill tone={sel.status === 'complete' ? 'green' : sel.overdue ? 'red' : sel.blocking ? 'amber' : ''}>{DAY_STATUS_LABEL[sel.status]}</Pill>}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>{formatWithWeekday(selected)}</div>
            <div className="tiny">{sel.weekNumber ? `Week ${sel.weekNumber}${sel.dayNumber ? ` · Day ${sel.dayNumber}` : ''}` : 'Outside the OJT period'}</div>
            <div className="divider" />
            <div className="small">
              {sel.expectedWorkday && sel.shift && <div>Scheduled: {formatTime12(sel.shift.timeIn)} – {formatTime12(sel.shift.timeOut)} ({sel.shift.breakMinutes}-minute break)</div>}
              {!sel.expectedWorkday && !sel.blocking && <div className="muted">Not a scheduled workday.</div>}
              {sel.attendance && <div>Recorded: {ctx.statusDefs.find((x) => x.key === sel.attendance!.status)?.label} · {formatHours(sel.attendance.rendered_minutes / 60)} h · {sel.attendance.record_state}</div>}
              {sel.conflict && <Notice tone="amber">{sel.conflict}</Notice>}
            </div>
            {sel.exceptions.map((e) => (
              <div key={e.id} className="checkrow mt">
                <div className="checktext">
                  <div className="checktitle">{e.title}</div>
                  <div className="checkdesc">{EXCEPTION_LABELS[e.exception_type]} · {formatRange(e.start_date, e.end_date)} · {e.approval_status}{e.reason ? ` · ${e.reason}` : ''}</div>
                </div>
                <button className="btn small" onClick={() => setBlockOpen({ start: e.start_date, end: e.end_date, edit: e })}>Edit</button>
              </div>
            ))}
            {events.filter((e) => e.start_date <= selected && e.end_date >= selected).map((e) => (
              <div key={e.id} className="checkrow mt">
                <div className="checktext"><div className="checktitle">{e.title}</div><div className="checkdesc">{e.event_type.replace(/_/g, ' ')}{e.start_time ? ` · ${formatTime12(e.start_time)}` : ''}</div></div>
                <button className="btn small danger" aria-label="Remove event" onClick={() => act(() => s.repo.archiveEvent(e.id), 'Event removed.')}><Trash2 size={13} /></button>
              </div>
            ))}
            <div className="row mt">
              <button className="btn primary small" onClick={() => navigate(`/journal/daily?date=${selected}`)}>{sel.attendance ? 'Open daily record' : 'Record this day'}</button>
              <button className="btn small" onClick={() => setBlockOpen({ start: selected, end: selected })}>Block this date</button>
            </div>
          </Card>
          <Card title="Calendar rules" right={<Pill tone="green">Automatic</Pill>}>
            <p className="small muted" style={{ marginTop: 0 }}>Calendar blocks are schedule exceptions, not attendance records. They suppress workday reminders and change the expected-day checklist, but never add rendered OJT hours. Recording work on a blocked date needs an explicit reason.</p>
            <div className="small">Recurring schedule: {sched ? Object.keys(sched.pattern).map((k) => weekdayName(`2026-12-${String(13 + +k).padStart(2, '0')}`).slice(0, 3)).join(', ') : '—'}{sched && Object.values(sched.pattern)[0] ? `, ${formatTime12(Object.values(sched.pattern)[0]!.timeIn)} – ${formatTime12(Object.values(sched.pattern)[0]!.timeOut)}` : ''}</div>
            <div className="small">Required hours: {ctx.placement?.required_hours ?? '—'} · Timezone: {sched?.timezone}</div>
            <button className="linkbtn mt" onClick={() => navigate('/settings?tab=schedule')}>Edit schedule settings →</button>
          </Card>
        </div>
      </div>

      {blockOpen && <BlockModal ctx={ctx} init={blockOpen} onClose={() => setBlockOpen(null)} />}
      {eventOpen && <EventModal date={eventOpen} onClose={() => setEventOpen(null)} />}
    </div>
  );
}

function Agenda({ ctx, from }: { ctx: ScheduleContext; from: ISODate }) {
  const s = useServices();
  const to = addDays(from, 30);
  const items = eachDate(from, to)
    .map((d) => ({ d, info: dayInfo(ctx, d), ev: s.repo.events().filter((e) => e.start_date <= d && e.end_date >= d) }))
    .filter((x) => x.info.expectedWorkday || x.info.exceptions.length || x.info.attendance || x.ev.length);
  return (
    <div>
      {!items.length && <div className="empty">Nothing scheduled in the next 30 days.</div>}
      {items.map(({ d, info, ev }) => (
        <div className="agendaitem" key={d}>
          <div className="agendaDate"><b>{+d.slice(8)}</b><span>{weekdayName(d).slice(0, 3).toUpperCase()}</span></div>
          <div style={{ flex: 1 }}>
            <div className="small"><b>{formatWithWeekday(d)}</b></div>
            <div className="row" style={{ marginTop: 4 }}>
              <Pill tone={info.status === 'complete' ? 'green' : info.overdue ? 'red' : info.blocking ? 'amber' : ''}>{DAY_STATUS_LABEL[info.status]}</Pill>
              {info.exceptions.map((e) => <Pill key={e.id} tone="amber">{e.title}</Pill>)}
              {ev.map((e) => <Pill key={e.id} tone="purple">{e.title}</Pill>)}
            </div>
          </div>
          {(info.expectedWorkday || info.attendance) && <button className="linkbtn" onClick={() => navigate(`/journal/daily?date=${d}`)}>Open →</button>}
        </div>
      ))}
    </div>
  );
}

function BlockModal({ ctx, init, onClose }: { ctx: ScheduleContext; init: { start: ISODate; end: ISODate; edit?: ScheduleException }; onClose: () => void }) {
  const s = useServices();
  const e = init.edit;
  const [type, setType] = useState<ExceptionType>(e?.exception_type ?? 'public_holiday');
  const [title, setTitle] = useState(e?.title ?? '');
  const [start, setStart] = useState(init.start);
  const [end, setEnd] = useState(init.end);
  const [reason, setReason] = useState(e?.reason ?? '');
  const [approval, setApproval] = useState<ApprovalStatus>(e?.approval_status ?? 'confirmed');
  const [recurrence, setRecurrence] = useState<ScheduleException['recurrence']>(e?.recurrence ?? 'none');
  const valid = !!title.trim() && !!start && !!end && end >= start;
  const conflicts = valid ? blockConflicts(ctx, start, end) : [];
  const overlaps = valid ? overlappingExceptions(ctx, start, end).filter((x) => x.id !== e?.id) : [];
  const leave = type === 'approved_leave' || type === 'planned_leave';
  const save = () =>
    act(() => {
      const rec = { exception_type: type, title: title.trim(), start_date: start, end_date: end, reason: reason.trim(), approval_status: approval, recurrence, source_type: 'student' as const, linked_file_id: e?.linked_file_id ?? null, affects_expected_workday: approval !== 'rejected' };
      if (e) s.repo.updateException(e.id, rec);
      else s.repo.insertException(rec);
      onClose();
    }, e ? 'Calendar block updated.' : 'Dates blocked. Reminders and checklists now treat them as non-working.');
  return (
    <Modal
      title={e ? 'Edit calendar block' : 'Block calendar dates'}
      onClose={onClose}
      footer={
        <>
          {e && <button className="btn danger" onClick={() => act(() => { s.repo.archiveException(e.id); onClose(); }, 'Block removed.')}>Remove block</button>}
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!valid} onClick={save}>Save</button>
        </>
      }
    >
      <div className="formgrid">
        <Field label="Type">
          <select value={type} onChange={(ev) => { const t = ev.target.value as ExceptionType; setType(t); if (t === 'planned_leave') setApproval('planned'); }}>
            {Object.entries(EXCEPTION_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Title"><input value={title} onChange={(ev) => setTitle(ev.target.value)} placeholder="e.g. Christmas Day" /></Field>
        <Field label="Start date"><input type="date" value={start} onChange={(ev) => setStart(ev.target.value)} /></Field>
        <Field label="End date"><input type="date" value={end} onChange={(ev) => setEnd(ev.target.value)} /></Field>
        <Field label="Status">
          <select value={approval} onChange={(ev) => setApproval(ev.target.value as ApprovalStatus)}>
            <option value="confirmed">Confirmed</option>
            {leave && <option value="planned">Planned</option>}
            {leave && <option value="requested">Requested</option>}
            {leave && <option value="approved">Approved</option>}
            {leave && <option value="rejected">Rejected</option>}
          </select>
        </Field>
        <Field label="Repeats"><select value={recurrence} onChange={(ev) => setRecurrence(ev.target.value as ScheduleException['recurrence'])}><option value="none">Does not repeat</option><option value="weekly">Weekly</option><option value="annual">Every year</option></select></Field>
        <Field label="Reason / source" className="full"><input value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="e.g. Company announcement, Proclamation No. …" /></Field>
      </div>
      <Notice>Blocked dates never add OJT hours. They are shown as zero-hour rows in the DTR and suppress daily reminders.</Notice>
      {(approval === 'planned' || approval === 'requested') && <Notice tone="amber">Pending leave still counts as an expected workday until it is approved. You will get a gentle reminder to update it.</Notice>}
      {conflicts.length > 0 && <Notice tone="red">Confirmed work is already recorded on {conflicts.map((c) => formatLong(c.date)).join(', ')}. Those records are kept; the dates will be flagged for review.</Notice>}
      {overlaps.length > 0 && <Notice tone="amber">Overlaps with: {overlaps.map((o) => o.title).join(', ')}.</Notice>}
    </Modal>
  );
}

function EventModal({ date, onClose }: { date: ISODate; onClose: () => void }) {
  const s = useServices();
  const [title, setTitle] = useState('');
  const [type, setType] = useState<CalendarEventType>('training_seminar');
  const [start, setStart] = useState(date);
  const [end, setEnd] = useState(date);
  const [time, setTime] = useState('');
  const [desc, setDesc] = useState('');
  return (
    <Modal
      title="Add calendar event"
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!title.trim()} onClick={() => act(() => { s.repo.insertEvent({ title, event_type: type, start_date: start, end_date: end || start, start_time: time || null, end_time: null, all_day: !time, description: desc, source_type: 'student', source_record_id: null }); onClose(); }, 'Event added.')}>Add event</button></>}
    >
      <div className="formgrid">
        <Field label="Title" className="full"><input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Type"><select value={type} onChange={(e) => setType(e.target.value as CalendarEventType)}><option value="training_seminar">Training / seminar</option><option value="workplace_visit">Workplace visit</option><option value="deadline">Deadline</option><option value="supervisor_signoff">Supervisor sign-off</option><option value="custom">Other</option></select></Field>
        <Field label="Time (optional)"><input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field label="Start date"><input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="End date"><input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        <Field label="Notes" className="full"><input value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
      </div>
      <Notice>Events are reminders only; they do not record attendance or hours.</Notice>
    </Modal>
  );
}
