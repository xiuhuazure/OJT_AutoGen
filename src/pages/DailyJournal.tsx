/**
 * Daily Journal (V4 §daily workflow): attendance → quick note → organize →
 * review the narrative → confirm. Narrative-first: the student writes freely;
 * structured facts are extracted and stay editable; hours come only from the
 * deterministic calculator.
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Wand2, CheckCircle2, RotateCcw, Plus, Trash2, Upload, Lock } from 'lucide-react';
import { useServices, act, useApp } from '@/state/store';
import { navigate, setQuery, useRoute } from '@/state/router';
import { appNow } from '@/services/app/context';
import { DAY_STATUS_LABEL } from '@/services/schedule/engine';
import { addDays, formatWithWeekday, type ISODate } from '@/services/time/dates';
import { formatHours } from '@/services/time/hours';
import { REDACTION_REMINDER } from '@/services/evidence/evidence';
import { dailyStory } from '@/services/narrative/dailyStory';
import { RichNarrative } from '@/components/RichNarrative';
import { plainRichText, richHtml } from '@/services/documents/richText';
import type { AttendanceInput, ActivityInput } from '@/services/daily/daily';
import type { RewriteAction } from '@/services/narrative/compose';
import type { ActivityStatus, DailyActivity } from '@/types/domain';
import { Card, Field, FileButton, Notice, PageHead, Pill, ReasonModal } from '@/components/ui';

const STATE_LABEL: Record<string, [string, string]> = {
  draft: ['Draft', ''], ai_draft: ['AI draft — review', 'amber'], student_review: ['In review', 'blue'], confirmed: ['Confirmed', 'green'], included: ['In weekly report', 'green'], approved: ['Approved', 'green'],
};

export function DailyJournal() {
  const s = useServices();
  const route = useRoute();
  const today = appNow(s.repo).date;
  const date = (route.query.date as ISODate) || today;
  return <DayEditor key={date} date={date} today={today} prepare={route.query.prepare === '1'} />;
}

function DayEditor({ date, today, prepare }: { date: ISODate; today: ISODate; prepare: boolean }) {
  const s = useServices();
  useApp((st) => st.rev);
  const info = s.daily.info(date);
  const att = s.repo.attendance(date);
  const log = s.repo.dailyLog(date);
  const acts = log ? s.repo.activities(log.id) : [];
  const def = att ? s.repo.statusDef(att.status) : null;
  const confirmed = att?.record_state === 'confirmed' && (!log || log.state === 'confirmed' || log.state === 'included' || log.state === 'approved');
  const issues = s.daily.confirmIssues(date);
  const [busy, setBusy] = useState(false);
  const [draftDirty, setDraftDirty] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const prepared = useRef(false);

  const organize = async (useAI = true) => {
    setBusy(true);
    const r = await act(async () => {
      const draft = await s.daily.process(date, { useAI });
      const saved = await s.db.flush();
      if (!saved.lastWriteOk) throw new Error(saved.lastError || 'Could not save the generated narrative.');
      return draft;
    }, 'Journal narrative drafted. Review and edit it before confirming.');
    if (r) setAiNote('Drafted on your device using writing rules, without AI. Review the wording and make any changes before confirming.');
    setBusy(false);
  };

  useEffect(() => {
    if (prepare && !prepared.current && log?.original_note.trim() && !log.narrative_draft) {
      prepared.current = true;
      void organize();
      setQuery({ prepare: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepare]);

  const confirm = async () => {
    setBusy(true);
    const r = await act(() => s.daily.confirm(date));
    if (r?.ok) useApp.getState().toast(r.snapshotPath ? `Day confirmed. Snapshot saved to ${r.snapshotPath}.` : 'Day confirmed.', 'success');
    setBusy(false);
  };

  const refreshDrafts = async () => {
    setBusy(true);
    const result = await act(async () => {
      const refreshed = s.daily.refreshJournalDrafts();
      const saved = await s.db.flush();
      if (!saved.lastWriteOk) throw new Error(saved.lastError || 'Could not save the refreshed journal drafts.');
      return refreshed;
    });
    if (result) {
      const kept = result.protected ? ` ${result.protected} edited or confirmed entries were left for individual review.` : '';
      useApp.getState().toast(`Refreshed ${result.updated} journal draft(s).${kept}`, 'success');
    }
    setBusy(false);
  };

  const next = s.daily.nextWorkday(date);
  return (
    <div>
      <PageHead
        eyebrow={info.weekNumber ? `Week ${info.weekNumber}${info.dayNumber ? ` · Day ${info.dayNumber}` : ''}` : 'Daily journal'}
        title={formatWithWeekday(date)}
        sub={<>{DAY_STATUS_LABEL[info.status]}{info.blocking ? ` · ${info.blocking.title}` : ''}{date === today ? ' · Today' : ''}</>}
      >
        <button className="btn small" aria-label="Previous day" onClick={() => setQuery({ date: addDays(date, -1) })}><ChevronLeft size={15} /></button>
        <input type="date" className="input" style={{ width: 150 }} value={date} onChange={(e) => e.target.value && setQuery({ date: e.target.value })} />
        <button className="btn small" aria-label="Next day" onClick={() => setQuery({ date: addDays(date, 1) })}><ChevronRight size={15} /></button>
        {date !== today && <button className="btn small" onClick={() => setQuery({ date: today })}>Today</button>}
      </PageHead>

      <Notice>Start with attendance, write a few notes, then review your draft and confirm. You can reopen a confirmed day to revise it. Your changes feed the weekly journal.</Notice>

      {info.conflict && <Notice tone="amber">{info.conflict}</Notice>}

      <div className="grid g21">
        <div className="stack">
          <AttendanceCard date={date} locked={confirmed} />
          {(!def || def.requiresJournal) && (
            <NotesCard date={date} locked={confirmed} busy={busy} onOrganize={() => organize(true)} onOrganizeOffline={() => organize(false)} hasDraft={!!log?.narrative_draft} />
          )}
          {log && (log.narrative_draft || log.edited_narrative) && <NarrativeCard key={log.generated_at ?? log.id} date={date} locked={confirmed} aiNote={aiNote} onDirtyChange={setDraftDirty} />}
          {log && acts.length > 0 && <ActivitiesCard date={date} acts={acts} locked={confirmed} />}
        </div>

        <div className="stack">
          <Card title="Confirm this day" right={confirmed ? <Pill tone="green">Confirmed</Pill> : log ? <Pill tone={STATE_LABEL[log.state]?.[1]}>{STATE_LABEL[log.state]?.[0]}</Pill> : <Pill>Not started</Pill>}>
            {confirmed ? (
              <>
                <p className="small" style={{ marginTop: 0 }}><CheckCircle2 size={14} color="var(--green)" /> This day is confirmed{att ? ` · ${formatHours(att.rendered_minutes / 60)} h` : ''}. It will be included in the weekly journal, DTR, and accomplishment report.</p>
                <button className="btn small" onClick={() => setReopenOpen(true)}><RotateCcw size={13} /> Reopen to edit</button>
              </>
            ) : (
              <>
                {issues.length > 0 ? (
                  <ul className="small" style={{ paddingLeft: 18, margin: '0 0 10px' }}>{issues.map((i) => <li key={i.field}>{i.message}</li>)}</ul>
                ) : (
                  <p className="small muted" style={{ marginTop: 0 }}>Everything needed is in place. Confirming saves a snapshot to your workspace.</p>
                )}
                <button className="btn primary" disabled={!!issues.length || busy} onClick={confirm}><CheckCircle2 size={14} /> Confirm day</button>
              </>
            )}
            {confirmed && next && <button className="linkbtn mt" style={{ display: 'block' }} onClick={() => setQuery({ date: next })}>Next workday: {formatWithWeekday(next)} →</button>}
          </Card>
          <EvidenceCard date={date} acts={acts} />
          <Card title="Refresh journal drafts">
            <p className="small muted">Apply the current writer to unedited drafts across your journal. Saved edits and confirmed entries stay available for individual review.</p>
            <button className="btn small" disabled={busy || draftDirty} onClick={refreshDrafts}>Refresh unedited drafts</button>
            {draftDirty && <p className="tiny">Save your changes to this draft before refreshing.</p>}
          </Card>
          {info.weekNumber && (
            <Card title={`Week ${info.weekNumber}`}>
              <p className="small muted" style={{ marginTop: 0 }}>Weekly documents are generated from confirmed days only.</p>
              <button className="btn small" onClick={() => navigate(`/reports?week=${info.weekNumber}`)}>Open weekly closing →</button>
            </Card>
          )}
        </div>
      </div>

      {reopenOpen && (
        <ReasonModal title="Reopen this day" label="Why are you reopening it?" confirmLabel="Reopen" onCancel={() => setReopenOpen(false)} onConfirm={(r) => act(() => { s.daily.reopen(date, r); setReopenOpen(false); }, 'Day reopened. Confirm again after editing.')}>
          <Notice>Reopening keeps your history. Weekly documents already exported for this week will be marked as needing regeneration.</Notice>
        </ReasonModal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ attendance
function AttendanceCard({ date, locked }: { date: ISODate; locked: boolean }) {
  const s = useServices();
  const att = s.repo.attendance(date);
  const statuses = s.repo.attendanceStatuses();
  const [v, setV] = useState<AttendanceInput>(() =>
    att ? { status: att.status, sessions: att.sessions, time_in: att.time_in, time_out: att.time_out, breaks: att.breaks, break_minutes: att.break_minutes, work_arrangement: att.work_arrangement, overtime_approved: att.overtime_approved, remarks: att.remarks, blocked_override_reason: att.blocked_override_reason } : s.daily.defaultAttendance(date),
  );
  const [override, setOverride] = useState<string | null>(null);
  const def = s.repo.statusDef(v.status);
  const calc = s.daily.previewHours(v);
  const effectiveIn = v.sessions?.length ? v.sessions[0].time_in : v.time_in;
  const effectiveOut = v.sessions?.length ? v.sessions[v.sessions.length - 1].time_out : v.time_out;
  const dirty = !att || JSON.stringify(att.sessions ?? []) !== JSON.stringify(v.sessions ?? []) || att.status !== v.status || att.time_in !== (def.countsHours ? effectiveIn : null) || att.time_out !== (def.countsHours ? effectiveOut : null) || (att.break_minutes ?? 0) !== (def.countsHours ? v.break_minutes ?? 0 : 0) || att.remarks !== (v.remarks ?? '') || att.work_arrangement !== (v.work_arrangement ?? 'office');
  const save = (input: AttendanceInput) =>
    act(async () => {
      const r = s.daily.saveAttendance(date, input);
      if (r.needsOverride) { setOverride(r.needsOverride); return; }
      if (!r.ok) throw new Error(r.issues.map((i) => i.message).join(' '));
      const persisted = await s.db.flush();
      if (!persisted.lastWriteOk) throw new Error(persisted.lastError || 'Attendance could not be saved. Please try again.');
      useApp.getState().toast(`Attendance saved · ${formatHours(r.hours)} h`, 'success');
    });
  return (
    <Card title="Attendance" right={att ? <Pill tone={att.record_state === 'confirmed' ? 'green' : ''}>{att.record_state === 'confirmed' ? 'Confirmed' : 'Saved'}</Pill> : <Pill tone="amber">Not recorded</Pill>}>
      <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="formgrid">
          <Field label="Status">
            <select value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>
              {statuses.map((st) => <option key={st.key} value={st.key}>{st.label}</option>)}
            </select>
          </Field>
          <Field label="Work arrangement">
            <select value={v.work_arrangement ?? 'office'} onChange={(e) => setV({ ...v, work_arrangement: e.target.value })} disabled={!def.countsHours}>
              <option value="office">On-site</option><option value="wfh">Work from home</option><option value="hybrid">Hybrid</option><option value="field">Field work</option>
            </select>
          </Field>
          {def.countsHours && (
            <>
              {v.sessions?.length ? <div className="full">
                <p className="small">Add one pair for each work session, in time order. Gaps between sessions are already unpaid.</p>
                {v.sessions.map((session, index) => <div key={index} className="formgrid">
                  <Field label={`Session ${index + 1} · Time in`}><input type="time" value={session.time_in ?? ''} onChange={(e) => setV({ ...v, sessions: v.sessions!.map((x, i) => i === index ? { ...x, time_in: e.target.value || null } : x) })} /></Field>
                  <Field label={`Session ${index + 1} · Time out`}><input type="time" value={session.time_out ?? ''} onChange={(e) => setV({ ...v, sessions: v.sessions!.map((x, i) => i === index ? { ...x, time_out: e.target.value || null } : x) })} /></Field>
                  {v.sessions!.length > 1 && <button className="btn small" onClick={() => setV({ ...v, sessions: v.sessions!.filter((_, i) => i !== index) })}>Remove session {index + 1}</button>}
                </div>)}
                <button className="btn small mt" onClick={() => setV({ ...v, sessions: [...v.sessions!, { time_in: null, time_out: null }] })}><Plus size={13} /> Add another in / out</button>
              </div> : <>
                <Field label="Time in"><input type="time" value={v.time_in ?? ''} onChange={(e) => setV({ ...v, time_in: e.target.value || null })} /></Field>
                <Field label="Time out"><input type="time" value={v.time_out ?? ''} onChange={(e) => setV({ ...v, time_out: e.target.value || null })} /></Field>
                <div className="full"><button className="btn small" onClick={() => setV({ ...v, sessions: [{ time_in: v.time_in, time_out: v.time_out }, { time_in: null, time_out: null }], breaks: [], break_minutes: 0 })}><Plus size={13} /> Use multiple in / out sessions</button><p className="tiny">Break deduction resets to zero when you switch. Adjust the pairs to exclude lunch or other time away.</p></div>
              </>}
              <Field label={v.sessions?.length ? 'Additional unpaid break (minutes)' : 'Unpaid break (minutes)'} hint={v.sessions?.length ? 'Only breaks inside a session. Do not deduct gaps again.' : v.breaks?.length ? 'Your schedule defines break times; edit them in Settings.' : undefined}>
                <input type="number" min={0} max={600} value={v.break_minutes ?? 0} onChange={(e) => setV({ ...v, break_minutes: Number(e.target.value) || 0, breaks: [] })} />
              </Field>
              <Field label="Rendered hours"><div className="metric" style={{ fontSize: 22 }}>{formatHours(calc.hours)} h</div></Field>
            </>
          )}
          <Field label="Remarks (optional)" className="full"><input value={v.remarks ?? ''} onChange={(e) => setV({ ...v, remarks: e.target.value })} placeholder="e.g. Half day — attended school orientation" /></Field>
        </div>
        {calc.issues.map((i) => <Notice key={i.code} tone={i.severity === 'error' ? 'red' : 'amber'}>{i.message}</Notice>)}
        {!def.countsHours && <Notice>{def.label} records zero hours. It still appears in your DTR.</Notice>}
        <div className="row mt">
          <button className="btn primary" disabled={!dirty} onClick={() => save(v)}>{att ? 'Update attendance' : 'Save attendance'}</button>
          {!att && <span className="tiny">Prefilled from your schedule — adjust if your actual times differ.</span>}
        </div>
      </fieldset>
      {override && (
        <ReasonModal title="Record work on a blocked date" label="Reason (kept in your audit history)" confirmLabel="Record attendance" onCancel={() => setOverride(null)} onConfirm={(reason) => { setOverride(null); void save({ ...v, blocked_override_reason: reason }); }}>
          <Notice tone="amber">{override}</Notice>
        </ReasonModal>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ notes
function NotesCard({ date, locked, busy, onOrganize, onOrganizeOffline, hasDraft }: { date: ISODate; locked: boolean; busy: boolean; onOrganize: () => void; onOrganizeOffline: () => void; hasDraft: boolean }) {
  const s = useServices();
  const [note, setNote] = useState(s.repo.dailyLog(date)?.original_note ?? '');
  const [writing, setWriting] = useState(() => s.repo.getSetting(`daily_writing_input:${date}`, { learnings: '', additionalContext: '' }));
  const updateWriting = (patch: Partial<typeof writing>) => { const next = { ...writing, ...patch }; setWriting(next); s.repo.setSetting(`daily_writing_input:${date}`, next); };
  const carry = s.daily.ongoingFromPrevious(date);
  return (
    <Card title="What did you work on?" right={<span className="tiny">Autosaved locally</span>}>
      {carry.length > 0 && !note && !locked && (
        <div className="row" style={{ marginBottom: 8 }}>
          <span className="tiny">Continue from your last workday:</span>
          {carry.map((c) => (
            <button key={c.id} className="btn small" onClick={() => { const t = `Continued working on ${c.title}. `; setNote(t); s.daily.autosaveNote(date, t); }}>{c.title}</button>
          ))}
        </div>
      )}
      <textarea
        rows={7}
        disabled={locked}
        value={note}
        onChange={(e) => { setNote(e.target.value); s.daily.autosaveNote(date, e.target.value); }}
        placeholder={'Write naturally — bullet points or sentences. For example:\n- fixed the navbar on mobile using React and Tailwind\n- the dropdown overlapped the hero; fixed with z-index\n- supervisor said to also test on Safari'}
      />
      <div className="tiny">One line per activity is enough to start. For a fuller draft, add your part, a specific decision or result, and what was still in progress.</div>
      <Field label="Learnings and discoveries (optional)" className="mt"><textarea rows={2} disabled={locked} value={writing.learnings} onChange={(e) => updateWriting({ learnings: e.target.value })} placeholder="e.g. I learned how a Gantt chart helps organize a project timeline." /></Field>
      <Field label="Additional context, challenges or next steps (optional)"><textarea rows={2} disabled={locked} value={writing.additionalContext} onChange={(e) => updateWriting({ additionalContext: e.target.value })} placeholder="e.g. What Sir David said, how you felt, a difficulty, or what you will work on next." /></Field>
      {!locked && (
        <div className="row mt">
          <button className="btn primary" disabled={!note.trim() || busy} onClick={onOrganize}><Wand2 size={14} /> {busy ? 'Drafting…' : hasDraft ? 'Regenerate narrative' : 'Generate narrative'}</button>
          {hasDraft && <span className="tiny">Re-organizing replaces the draft; your previous versions stay in history.</span>}
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ narrative
function NarrativeCard({ date, locked, aiNote, onDirtyChange }: { date: ISODate; locked: boolean; aiNote: string | null; onDirtyChange: (dirty: boolean) => void }) {
  const s = useServices();
  const log = s.repo.dailyLog(date)!;
  const [text, setText] = useState(log.approved_narrative && locked ? log.approved_narrative : log.edited_narrative || log.narrative_draft);
  const [refl, setRefl] = useState(log.reflection_draft);
  const [hint, setHint] = useState<string | null>(null);
  const flags = s.daily.quality(date);
  const suggestedReflection = s.repo.getSetting(`reflection_suggested:${date}`, false);
  const saved = text === (log.edited_narrative || log.narrative_draft) && refl === log.reflection_draft && !suggestedReflection;
  useEffect(() => {
    onDirtyChange(!locked && !saved);
    return () => onDirtyChange(false);
  }, [locked, saved, onDirtyChange]);
  const save = () => act(async () => { s.daily.editNarrative(date, text, refl); const persisted = await s.db.flush(); if (!persisted.lastWriteOk) throw new Error(persisted.lastError || 'Could not save the narrative.'); }, 'Narrative saved.');
  const rewrite = (a: RewriteAction) => {
    if (!saved) s.daily.editNarrative(date, text, refl);
    const r = s.daily.rewrite(date, a);
    setText(r.text);
    setHint(r.note);
  };
  const words = [text, refl].join(' ').trim() ? [text, refl].join(' ').trim().split(/\s+/).length : 0;
  return (
    <Card title="Journal narrative" right={<><Pill tone={log.draft_source === 'ai' ? 'amber' : ''}>{log.draft_source === 'ai' ? 'Earlier draft' : 'Local draft'}</Pill><span className="tiny">{words} words</span></>}>
      {aiNote && <Notice tone="amber">{aiNote}</Notice>}
      {suggestedReflection && <Notice>The closing reflection is suggested from the activities you entered. Review it, then use Save narrative to accept it or save your changes.</Notice>}
      <p className="small">The writer aims for 3–4 first-person paragraphs when your notes have enough detail. Add the steps you took, the result, and what you learned. Your reflection appears last.</p>
      <RichNarrative value={text} onChange={setText} disabled={locked} label="Journal narrative" />
      {!locked && (
        <div className="row" style={{ marginTop: 6 }}>
          <span className="tiny">Rewrite:</span>
          {([['concise', 'More concise'], ['natural', 'More natural'], ['detail', 'Rebuild from my notes'], ['transitions', 'Group related sentences'], ['restore', 'Restore generated draft']] as Array<[RewriteAction, string]>).map(([k, l]) => (
            <button key={k} className="btn small" onClick={() => rewrite(k)}>{l}</button>
          ))}
        </div>
      )}
      {hint && <div className="tiny mt">{hint}</div>}
      <Field label="Closing reflection — what you learned today" className="mt" hint="End with what you learned or how you felt about the day.">
        <RichNarrative value={refl} onChange={setRefl} disabled={locked} label="Closing reflection" />
      </Field>
      <details className="mt"><summary>Read the complete story · {dailyStory(text, refl).length} paragraphs</summary><div className="prosebox mt" dangerouslySetInnerHTML={{ __html: richHtml(dailyStory(text, refl).join('\n\n')) }} /></details>
      {log.follow_up_questions.length > 0 && !locked && (
        <Notice>
          <b>To make this entry stronger, consider adding:</b>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{log.follow_up_questions.map((q) => <li key={q}>{q}</li>)}</ul>
        </Notice>
      )}
      {flags.map((f) => <Notice key={f.code + f.message} tone={f.severity === 'warning' ? 'amber' : ''}>{f.message}</Notice>)}
      {!locked && <div className="row mt"><button className="btn primary" disabled={saved} onClick={save}>{saved ? 'Saved' : 'Save narrative'}</button></div>}
    </Card>
  );
}

// ------------------------------------------------------------------ activities
const STATUS_OPTS: Array<[ActivityStatus, string]> = [['completed', 'Completed'], ['ongoing', 'Ongoing'], ['for_revision', 'For revision'], ['pending', 'Pending'], ['planned', 'Planned']];

function ActivitiesCard({ date, acts, locked }: { date: ISODate; acts: DailyActivity[]; locked: boolean }) {
  const s = useServices();
  const [items, setItems] = useState<ActivityInput[]>(acts.map(({ daily_log_id: _l, sort: _s, ...rest }) => rest));
  const [open, setOpen] = useState<number | null>(null);
  const set = (i: number, patch: Partial<ActivityInput>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const dirty = JSON.stringify(items) !== JSON.stringify(acts.map(({ daily_log_id: _l, sort: _s, ...rest }) => rest));
  const blank: ActivityInput = { title: '', description: '', tools: '', output: '', problem: '', solution: '', learning: '', supervisor_feedback: '', status: 'completed', category: '', continued_from_id: null, no_problem_confirmed: false };
  return (
    <Card title="Structured facts" right={<span className="tiny">Used for the accomplishment report and final narrative</span>}>
      {items.map((a, i) => (
        <div key={a.id ?? `new${i}`} className="checkrow" style={{ display: 'block' }}>
          <div className="spread">
            <button className="linkbtn" style={{ textAlign: 'left', fontWeight: 700 }} onClick={() => setOpen(open === i ? null : i)}>{a.title || 'Untitled activity'}</button>
            <span className="row"><Pill tone={a.status === 'completed' ? 'green' : a.status === 'ongoing' ? 'blue' : 'amber'}>{STATUS_OPTS.find(([k]) => k === a.status)?.[1]}</Pill>{a.tools && <span className="tiny">{a.tools}</span>}</span>
          </div>
          {open === i && (
            <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: '8px 0 0' }}>
              <div className="formgrid">
                <Field label="Task / activity" className="full"><input value={a.title} onChange={(e) => set(i, { title: e.target.value })} /></Field>
                <Field label="Description" className="full"><textarea rows={2} value={a.description} onChange={(e) => set(i, { description: e.target.value })} /></Field>
                <Field label="Tools / technologies (comma-separated)"><input value={a.tools} onChange={(e) => set(i, { tools: e.target.value })} /></Field>
                <Field label="Status"><select value={a.status} onChange={(e) => set(i, { status: e.target.value as ActivityStatus })}>{STATUS_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                <Field label="Output / result" className="full"><input value={a.output} onChange={(e) => set(i, { output: e.target.value })} /></Field>
                <Field label="Problem encountered"><textarea rows={2} value={a.problem} onChange={(e) => set(i, { problem: e.target.value, no_problem_confirmed: false })} /></Field>
                <Field label="Solution / action taken"><textarea rows={2} value={a.solution} onChange={(e) => set(i, { solution: e.target.value })} /></Field>
                <Field label="What you learned"><textarea rows={2} value={a.learning} onChange={(e) => set(i, { learning: e.target.value })} /></Field>
                <Field label="Supervisor feedback (only if given)"><textarea rows={2} value={a.supervisor_feedback} onChange={(e) => set(i, { supervisor_feedback: e.target.value })} /></Field>
              </div>
              <label className="small row"><input type="checkbox" checked={a.no_problem_confirmed} onChange={(e) => set(i, { no_problem_confirmed: e.target.checked })} /> No problem encountered for this task</label>
              {!locked && <button className="btn small danger mt" onClick={() => { setItems(items.filter((_, j) => j !== i)); setOpen(null); }}><Trash2 size={13} /> Remove activity</button>}
            </fieldset>
          )}
        </div>
      ))}
      {!locked && (
        <div className="row mt">
          <button className="btn small" onClick={() => { setItems([...items, blank]); setOpen(items.length); }}><Plus size={13} /> Add activity</button>
          <button className="btn primary small" disabled={!dirty || items.some((x) => !x.title.trim())} onClick={() => act(() => s.daily.saveActivities(date, items), 'Facts saved.')}>Save facts</button>
        </div>
      )}
      {locked && <div className="tiny"><Lock size={11} /> Reopen the day to edit facts.</div>}
    </Card>
  );
}

// ------------------------------------------------------------------ evidence
function EvidenceCard({ date, acts }: { date: ISODate; acts: DailyActivity[] }) {
  const s = useServices();
  const items = s.repo.evidence({ scope: 'task', start: date, end: date });
  const [activity, setActivity] = useState<string>('');
  const [caption, setCaption] = useState('');
  return (
    <Card title="Today's task photo" right={<Pill>{items.filter((e) => e.include_in_journal && e.caption.trim() && /^image\/(png|jpe?g|gif)$/.test(e.mime ?? '')).length} ready</Pill>}>
      <div className="tiny" style={{ marginBottom: 8 }}>{REDACTION_REMINDER}</div>
      <p className="small">Attach at least one real photo or screenshot of today's work. It will appear below this day's story in the weekly journal.</p>
      <Field label="Photo caption" hint="Describe what the photo shows; use your own words."><input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="e.g. The contact form I tested today" /></Field>
      <FileButton label="Attach daily photo" className="btn primary small" accept="image/png,image/jpeg,image/gif" onFile={(name, bytes) => act(async () => {
        if (!caption.trim()) throw new Error('Write a caption before attaching the photo.');
        const r = await s.evidence.add(name, bytes, { scope: 'task', related_date: date, title: caption.trim(), caption: caption.trim(), activityIds: activity ? [activity] : [] });
        s.evidence.update(r.item.id, { include_in_journal: true });
        await s.db.flush();
        setCaption('');
      }, 'Photo attached to this day’s journal.')} />
      {acts.length > 0 && (
        <Field label="Link to activity">
          <select value={activity} onChange={(e) => setActivity(e.target.value)}>
            <option value="">— None —</option>
            {acts.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </select>
        </Field>
      )}
      <FileButton
        label="Add screenshot or file"
        className="btn small"
        accept="image/*,.pdf,.docx,.xlsx,.pptx,.txt"
        onFile={(name, bytes) =>
          act(async () => {
            const r = await s.evidence.add(name, bytes, { scope: 'task', related_date: date, title: name.replace(/\.[^.]+$/, ''), activityIds: activity ? [activity] : [] });
            if (r.duplicateOf) useApp.getState().toast('This file was already stored; the existing copy is linked instead.', 'info');
          }, 'Evidence stored in your workspace.')
        }
      />
      {items.map((e) => {
        const linked = acts.filter((a) => s.repo.evidenceLinks(a.id).includes(e.id));
        return (
          <div key={e.id} className="checkrow mt">
            <div className="checktext">
              <div className="checktitle">{e.title || e.original_name}</div>
              <div className="checkdesc">{e.original_name}{linked.length ? ` · ${linked.map((a) => a.title).join(', ')}` : ' · not linked'} · {e.confidentiality}</div>
              {e.include_in_journal && <Pill tone="green">Included in daily story</Pill>}
            </div>
            <button className="btn small" onClick={() => act(() => s.ws.open(e.rel_path!))}>Open</button>
          </div>
        );
      })}
      <button className="linkbtn mt" onClick={() => navigate('/evidence')}>Evidence manager →</button>
    </Card>
  );
}
