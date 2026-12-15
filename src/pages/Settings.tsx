/**
 * Settings: profile & placement, schedule, document format, reminders
 * (channels, quiet hours, history), email (consent + OS keychain password),
 * AI drafting (consent + keychain key), evidence cadence, checklists, and data
 * mode (real vs DEMO DATA). Secrets never touch SQLite, workspace files, or logs.
 */
import { useEffect, useState } from 'react';
import { KeyRound, Send, Bell } from 'lucide-react';
import { useServices, act, useApp } from '@/state/store';
import { setQuery, useRoute } from '@/state/router';
import { AI_SECRET_KEY, DEFAULT_ANTHROPIC_MODEL } from '@/services/ai/provider';
import { hostedAccessKey, setHostedAccessKey } from '@/services/ai/hosted';
import { DEFAULT_DOCUMENT_FORMAT } from '@/services/db/repo';
import { nowIso } from '@/services/db/sqlite';
import { imageSize } from '@/services/documents/render/image';
import type { ReminderSetting } from '@/services/reminders/engine';
import type { EmailSettings } from '@/services/reminders/scheduler';
import type { AISettings, DocumentFormatSettings, EvidenceCadenceSettings, QuietHours, WritingPreferences } from '@/types/domain';
import { PlacementFields, ProfileFields, ScheduleFields, placementDraft, profileDraft, saveSchedule, scheduleDraft } from '@/components/forms';
import { Card, Field, FileButton, Notice, PageHead, Pill, Switch, Tabs, useAsync, Modal } from '@/components/ui';

type Tab = 'profile' | 'schedule' | 'documents' | 'reminders' | 'email' | 'ai' | 'evidence' | 'checklists' | 'data';

export function SettingsPage() {
  useApp((st) => st.rev);
  const route = useRoute();
  const tab = (route.query.tab as Tab) || 'profile';
  return (
    <div>
      <PageHead eyebrow="Workspace" title="Settings" sub="Everything is stored on this computer. Passwords and API keys go to your operating system's credential store, never into the database or workspace." />
      <Tabs<Tab>
        tabs={[['profile', 'Profile & placement'], ['schedule', 'Schedule'], ['documents', 'Documents'], ['reminders', 'Reminders'], ['email', 'Email'], ['ai', 'AI drafting'], ['evidence', 'Evidence'], ['checklists', 'Checklists'], ['data', 'Account & data']]}
        value={tab}
        onChange={(t) => setQuery({ tab: t })}
      />
      <div className="mt">
        {tab === 'profile' ? <ProfileTab /> : tab === 'schedule' ? <ScheduleTab /> : tab === 'documents' ? <DocumentsTab /> : tab === 'reminders' ? <RemindersTab /> : tab === 'email' ? <EmailTab /> : tab === 'ai' ? <AITab /> : tab === 'evidence' ? <EvidenceTab /> : tab === 'checklists' ? <ChecklistsTab /> : <DataTab />}
      </div>
    </div>
  );
}

function ProfileTab() {
  const s = useServices();
  const [p, setP] = useState(profileDraft(s.repo));
  const [pl, setPl] = useState(placementDraft(s.repo));
  return (
    <div className="grid g2">
      <Card title="Student profile"><ProfileFields value={p} onChange={setP} /><button className="btn primary" disabled={!p.full_name.trim()} onClick={() => act(() => s.repo.saveProfile(p), 'Profile saved.')}>Save profile</button></Card>
      <Card title="OJT placement"><PlacementFields value={pl} onChange={setPl} /><button className="btn primary" disabled={!pl.company_name.trim() || !pl.start_date} onClick={() => act(() => s.repo.savePlacement(pl), 'Placement saved.')}>Save placement</button>
        <Notice>Changes apply to documents you export from now on. Earlier exported versions are kept as they were.</Notice>
      </Card>
    </div>
  );
}

function ScheduleTab() {
  const s = useServices();
  const [v, setV] = useState(scheduleDraft(s.repo));
  const versions = s.repo.schedules();
  return (
    <div className="grid g21">
      <Card title="Recurring schedule">
        <ScheduleFields value={v} onChange={setV} />
        <Notice>Changing the schedule creates a new version effective from the date you set. Past days keep the schedule that applied to them. Holidays and leave are added in the calendar.</Notice>
        <button className="btn primary" onClick={() => act(() => { const changed = saveSchedule(s.repo, v); if (!changed) useApp.getState().toast('No changes to save.', 'info'); }, undefined)}>Save schedule</button>
      </Card>
      <Card title="Schedule versions">
        {versions.map((x) => <div key={x.id} className="small" style={{ padding: '4px 0' }}>v{x.version} · from {x.effective_from}{x.effective_to ? ` to ${x.effective_to}` : ' (current)'} · {x.timezone}</div>)}
      </Card>
    </div>
  );
}

function DocumentsTab() {
  const s = useServices();
  const [f, setF] = useState<DocumentFormatSettings>(s.repo.documentFormat());
  const [w, setW] = useState<WritingPreferences>(s.repo.writingPreferences());
  const uploadAsset = (kind: 'logo' | 'font', key: string, name: string, bytes: Uint8Array) => act(async () => {
    if (kind === 'logo' && !imageSize(bytes)) throw new Error('Choose a valid PNG or JPEG logo.');
    if (kind === 'font' && !(bytes.length > 12 && ((bytes[0] === 0 && bytes[1] === 1) || String.fromCharCode(...bytes.slice(0, 4)) === 'OTTO' || String.fromCharCode(...bytes.slice(0, 4)) === 'true'))) throw new Error('Choose a valid TTF or OTF font file.');
    const { file } = await s.ws.storeOriginal('00_Profile_and_Settings/Document_Assets', name, bytes);
    const next = kind === 'logo' ? { ...f, headerLogoIds: { ...f.headerLogoIds, [key]: file.id } } : { ...f, tahomaFontIds: { ...f.tahomaFontIds, [key]: file.id } };
    setF(next); s.repo.setSetting('document_format', next); await s.db.flush();
  }, 'Document asset saved. Export again to use it.');
  return (
    <div className="grid g2">
      <Card title="Academic document format" right={<button className="linkbtn" onClick={() => setF(DEFAULT_DOCUMENT_FORMAT)}>Reset to standard</button>}>
        <div className="formgrid">
          <Field label="Paper"><select value={f.paper} onChange={(e) => setF({ ...f, paper: e.target.value as DocumentFormatSettings['paper'] })}><option>A4</option><option>LETTER</option><option>LEGAL</option></select></Field>
          <Field label="Margins (inches)"><input type="number" step={0.25} min={0.5} max={2} value={f.marginInches} onChange={(e) => setF({ ...f, marginInches: Number(e.target.value) })} /></Field>
          <Field label="Body font"><select value={f.bodyFont} onChange={(e) => setF({ ...f, bodyFont: e.target.value as DocumentFormatSettings['bodyFont'] })}><option>Tahoma</option><option>Times New Roman</option><option>Arial</option><option>Calibri</option></select></Field>
          <Field label="Font size"><input type="number" min={10} max={14} value={f.bodySize} onChange={(e) => setF({ ...f, bodySize: Number(e.target.value) })} /></Field>
          <Field label="Line spacing"><select value={f.lineSpacing} onChange={(e) => setF({ ...f, lineSpacing: Number(e.target.value) })}>{[1, 1.15, 1.5, 2].map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
          <Field label="Journal variant"><select value={f.journalVariant} onChange={(e) => setF({ ...f, journalVariant: e.target.value as DocumentFormatSettings['journalVariant'] })}><option value="detailed">Detailed</option><option value="compact">Compact</option></select></Field>
          <Field label="Header on every page" className="full" hint="School and department; use a new line for each."><textarea rows={3} value={f.institutionHeader} onChange={(e) => setF({ ...f, institutionHeader: e.target.value })} /></Field>
        </div>
        <label className="small row"><input type="checkbox" checked={f.justify} onChange={(e) => setF({ ...f, justify: e.target.checked })} /> Justify body text</label>
        <label className="small row"><input type="checkbox" checked={f.firstLineIndent} onChange={(e) => setF({ ...f, firstLineIndent: e.target.checked })} /> Indent first line of paragraphs</label>
        <button className="btn primary mt" onClick={() => act(() => s.repo.setSetting('document_format', f), 'Document format saved.')}>Save format</button>
        <div className="divider" /><h3>Page header logos</h3>
        <p className="small">UPang Urdaneta is on the left; PHINMA and CITE are on the right. The school and PHINMA logos are included from the official school portal. Upload the official CITE logo to complete the header, or replace either supplied logo.</p>
        <div className="stack">{(['upang', 'phinma', 'cite'] as const).map((key) => <div className="row" key={key}><FileButton label={`Upload ${key === 'upang' ? 'UPang Urdaneta' : key.toUpperCase()} logo`} accept="image/png,image/jpeg" onFile={(name, bytes) => uploadAsset('logo', key, name, bytes)} />{f.headerLogoIds?.[key] && <Pill tone="green">Uploaded</Pill>}</div>)}</div>
        <div className="divider" /><h3>Tahoma for downloaded PDFs</h3>
        <p className="small">Word and the editor use Tahoma directly. Downloaded PDFs need embedded font files: upload the four Tahoma styles you are allowed to use. Until all four are supplied, PDF uses Helvetica; Word keeps Tahoma. Uploads stay in your own workspace.</p>
        <div className="stack">{(['normal', 'bold', 'italics', 'bolditalics'] as const).map((style) => <div className="row" key={style}><FileButton label={`Tahoma ${style === 'normal' ? 'regular' : style}`} accept=".ttf,.otf" onFile={(name, bytes) => uploadAsset('font', style, name, bytes)} />{f.tahomaFontIds?.[style] && <Pill tone="green">Uploaded</Pill>}</div>)}</div>
      </Card>
      <Card title="Writing preferences">
        <Field label="Narrative detail"><select value={w.detail_level} onChange={(e) => setW({ ...w, detail_level: e.target.value as WritingPreferences['detail_level'] })}><option value="concise">Concise</option><option value="standard">Standard</option><option value="detailed">Detailed</option></select></Field>
        <div className="tiny">The journal standard is a natural first-person student voice, 3–4 paragraphs and 250–400 words when supported by the notes. AI drafting follows that standard; offline cleanup uses the recorded wording without filler.</div>
        <button className="btn primary mt" onClick={() => act(() => s.repo.saveWritingPreferences(w), 'Writing preferences saved.')}>Save</button>
      </Card>
    </div>
  );
}

const REMINDER_LABEL: Record<string, [string, string]> = {
  daily_log: ['Daily log', 'After your scheduled time-out on workdays, if today is not complete.'],
  daily_followup: ['Daily follow-up', 'A gentle second reminder later in the evening.'],
  weekly_closing: ['Weekly closing', 'At the end of each OJT week, if weekly documents are not exported.'],
  workplace_evidence: ['Workplace evidence', 'On your evidence cadence, if no confirmed workplace event exists.'],
  supervisor_followup: ['Supervisor sign-off', 'When submitted weekly documents are still unsigned.'],
  final_compilation: ['Final compilation', 'Near the end of your OJT, for the final requirements.'],
  pending_leave: ['Pending leave', 'When a planned leave still needs approval.'],
};

function RemindersTab() {
  const s = useServices();
  const platform = useApp((st) => st.platform)!;
  const settings = s.reminders.settings();
  const [q, setQ] = useState<QuietHours>(s.repo.quietHours());
  const caps = platform.background.capabilities();
  const notif = useAsync(() => platform.notify.available(), []);
  const hist = s.reminders.history(40);
  const save = (r: ReminderSetting) => act(() => s.reminders.saveSetting(r));
  return (
    <div className="grid g21">
      <div className="stack">
        <Card title="Reminders" right={<span className="tiny">Times are in your schedule timezone</span>}>
          {settings.map((r) => (
            <div key={r.category} className="checkrow">
              <div className="checktext"><div className="checktitle">{REMINDER_LABEL[r.category]?.[0] ?? r.category}</div><div className="checkdesc">{REMINDER_LABEL[r.category]?.[1]}</div></div>
              {r.local_time !== null && <input type="time" className="input" style={{ width: 110 }} value={r.local_time ?? ''} onChange={(e) => save({ ...r, local_time: e.target.value })} aria-label="Time" />}
              {r.category === 'daily_log' && <input type="number" className="input" style={{ width: 80 }} value={r.offset_minutes} onChange={(e) => save({ ...r, offset_minutes: Number(e.target.value) })} title="Minutes after time-out" aria-label="Minutes after time-out" />}
              <label className="tiny row"><input type="checkbox" checked={r.desktop} onChange={(e) => save({ ...r, desktop: e.target.checked })} /> Desktop</label>
              <label className="tiny row"><input type="checkbox" checked={r.email} disabled={!s.reminders.emailConfigured()} onChange={(e) => save({ ...r, email: e.target.checked })} /> Email</label>
              <Switch on={r.enabled} onChange={(v) => save({ ...r, enabled: v })} label={`Enable ${r.category}`} />
            </div>
          ))}
          <div className="tiny mt">Reminders are never sent on holidays, leave, closures, or after your OJT ends. After the app was closed, you get one catch-up summary — not a flood.</div>
        </Card>
        <Card title="Quiet hours">
          <div className="row">
            <Switch on={q.enabled} onChange={(v) => setQ({ ...q, enabled: v })} label="Quiet hours" />
            <input type="time" className="input" style={{ width: 120 }} value={q.start} onChange={(e) => setQ({ ...q, start: e.target.value })} />
            <span>to</span>
            <input type="time" className="input" style={{ width: 120 }} value={q.end} onChange={(e) => setQ({ ...q, end: e.target.value })} />
            <button className="btn small primary" onClick={() => act(() => s.repo.setSetting('quiet_hours', q), 'Quiet hours saved.')}>Save</button>
          </div>
        </Card>
      </div>
      <div className="stack">
        <Card title="Desktop notifications">
          <div className="small">{notif.data ? <Pill tone="green">Allowed</Pill> : <Pill tone="amber">Not allowed</Pill>}</div>
          {!notif.data && <button className="btn small mt" onClick={() => act(() => platform.notify.requestPermission())}><Bell size={13} /> Allow notifications</button>}
          <button className="btn small mt" onClick={() => act(() => platform.notify.send('OJT AutoGen', 'Test notification — reminders are working.'))}>Send test</button>
          <div className="tiny mt">{caps.note}</div>
          {caps.autostart && platform.background.setAutostart && <AutostartRow />}
        </Card>
        <Card title="Notification history">
          {!hist.length && <div className="tiny">Nothing yet.</div>}
          {hist.map((h) => <div key={h.id} className="tiny" style={{ padding: '2px 0' }}>{new Date(h.created_at).toLocaleString()} · {h.channel} · <b>{h.state}</b> · {h.title || h.dedup_key}{h.reason ? ` (${h.reason})` : ''}</div>)}
        </Card>
      </div>
    </div>
  );
}

function AutostartRow() {
  const platform = useApp((st) => st.platform)!;
  const cur = useAsync(() => platform.background.isAutostart?.() ?? Promise.resolve(false), []);
  const [v, setV] = useState<boolean | null>(null);
  const on = v ?? !!cur.data;
  return <div className="row mt"><Switch on={on} onChange={async (x) => { setV(x); await act(() => platform.background.setAutostart!(x)); }} label="Start at login" /><span className="small">Start OJT AutoGen at login (minimized to tray)</span></div>;
}

function EmailTab() {
  const s = useServices();
  const platform = useApp((st) => st.platform)!;
  const [e, setE] = useState<EmailSettings>(s.reminders.email());
  const [pw, setPw] = useState('');
  const hasPw = useAsync(async () => (await platform.secrets.available()) && !!(await platform.secrets.get(e.secret_ref)), [e.secret_ref, useApp((st) => st.rev)]);
  const available = platform.email.available();
  return (
    <div className="grid g2">
      <Card title="Email reminders (optional)" right={e.enabled ? <Pill tone="green">On</Pill> : <Pill>Off</Pill>}>
        {!available && <Notice tone="amber">Sending email works in the desktop app. You can still review these settings here.</Notice>}
        <Notice>Reminder emails are short and generic (for example, “Your OJT daily record for December 15 is not yet complete”). They never include journal text, attachments, or company information, and go only to your own address.</Notice>
        <label className="small row"><input type="checkbox" checked={!!e.consent_at} onChange={(ev) => setE({ ...e, consent_at: ev.target.checked ? nowIso() : null, enabled: ev.target.checked ? e.enabled : false })} /> I agree to send reminder emails through the SMTP account below.</label>
        <div className="formgrid mt">
          <Field label="Send reminders to (your email)" className="full"><input type="email" value={e.recipient} onChange={(ev) => setE({ ...e, recipient: ev.target.value })} /></Field>
          <Field label="SMTP server"><input value={e.host} onChange={(ev) => setE({ ...e, host: ev.target.value })} placeholder="smtp.gmail.com" /></Field>
          <Field label="Port"><input type="number" value={e.port} onChange={(ev) => setE({ ...e, port: Number(ev.target.value) })} /></Field>
          <Field label="Security"><select value={e.security} onChange={(ev) => setE({ ...e, security: ev.target.value as EmailSettings['security'] })}><option value="starttls">STARTTLS</option><option value="tls">TLS</option></select></Field>
          <Field label="Username"><input value={e.username} onChange={(ev) => setE({ ...e, username: ev.target.value })} /></Field>
          <Field label="From address (optional)" className="full"><input value={e.from_address} onChange={(ev) => setE({ ...e, from_address: ev.target.value })} /></Field>
        </div>
        <div className="row">
          <Switch on={e.enabled} onChange={(v) => setE({ ...e, enabled: v })} label="Enable email reminders" /><span className="small">Enable email reminders</span>
        </div>
        <div className="row mt">
          <button className="btn primary" onClick={() => act(() => s.reminders.saveEmail(e), 'Email settings saved.')}>Save</button>
          <button className="btn" disabled={!available || !e.consent_at} onClick={() => act(async () => { s.reminders.saveEmail(e); await s.reminders.sendTestEmail(); }, 'Test email sent.')}><Send size={13} /> Send test email</button>
        </div>
        {e.last_error_code && <div className="tiny mt">Last error: {e.last_error_code}</div>}
        {e.verified_at && <div className="tiny">Verified {new Date(e.verified_at).toLocaleString()}</div>}
      </Card>
      <Card title="SMTP password" right={hasPw.data ? <Pill tone="green">Saved in keychain</Pill> : <Pill>Not saved</Pill>}>
        <p className="small muted" style={{ marginTop: 0 }}>Stored in your operating system's credential store. Use an app password where your provider supports it.</p>
        <Field label="Password"><input type="password" autoComplete="new-password" value={pw} onChange={(ev) => setPw(ev.target.value)} /></Field>
        <div className="row">
          <button className="btn primary" disabled={!pw} onClick={() => act(async () => { if (!(await platform.secrets.available())) throw new Error('The OS credential store is not available in this mode.'); await platform.secrets.set(e.secret_ref, pw); setPw(''); }, 'Password saved to the credential store.')}><KeyRound size={13} /> Save password</button>
          {hasPw.data && <button className="btn danger" onClick={() => act(() => platform.secrets.remove(e.secret_ref), 'Password removed.')}>Remove</button>}
        </div>
      </Card>
    </div>
  );
}

function AITab() {
  const s = useServices();
  const platform = useApp((st) => st.platform)!;
  const [a, setA] = useState<AISettings>(s.repo.aiSettings());
  const [key, setKey] = useState('');
  const rev = useApp((st) => st.rev);
  const status = useAsync(() => s.ai.status(), [rev]);
  const [test, setTest] = useState<string | null>(null);
  const ref = a.secretRef || AI_SECRET_KEY;
  useEffect(() => setTest(null), [a.provider]);
  return (
    <div className="grid g2">
      <Card title="AI drafting (optional)" right={<Pill tone={status.data?.ready ? 'green' : ''}>{status.data?.ready ? 'Ready' : 'Off'}</Pill>}>
        <p className="small muted" style={{ marginTop: 0 }}>Without AI, the built-in offline assistant organizes your notes. With AI enabled, your note text for the day is sent to the provider you choose to draft a narrative. Every AI output is a draft you review; hours and dates are never produced by AI.</p>
        {status.data && <div className="tiny">{status.data.reason}</div>}
        <label className="small row mt"><input type="checkbox" checked={!!a.consentAt} onChange={(e) => setA({ ...a, consentAt: e.target.checked ? nowIso() : null, enabled: e.target.checked ? a.enabled : false })} /> I understand my notes are sent to the selected provider when I use AI drafting.</label>
        <div className="formgrid mt">
          <Field label="Provider"><select value={a.provider} onChange={(e) => setA({ ...a, provider: e.target.value as AISettings['provider'] })}><option value="none">None (offline only)</option><option value="hosted">Website AI (owner setup required)</option><option value="anthropic">Anthropic (Claude)</option><option value="openai_compatible">OpenAI-compatible endpoint</option></select></Field>
          {a.provider !== 'hosted' && <Field label="Model"><input value={a.model} placeholder={a.provider === 'anthropic' ? DEFAULT_ANTHROPIC_MODEL : ''} onChange={(e) => setA({ ...a, model: e.target.value })} /></Field>}
          {a.provider === 'openai_compatible' && <Field label="Base URL (HTTPS)" className="full"><input value={a.baseUrl} onChange={(e) => setA({ ...a, baseUrl: e.target.value })} placeholder="https://…/v1" /></Field>}
        </div>
        {a.provider === 'hosted' && <Notice>The site owner must activate the AI endpoint before this option can generate prose. When enabled, only the selected day's date, company, activities, learnings and extra context are sent to Cloudflare's model. Photos and your complete journal database stay local.</Notice>}
        <div className="row"><Switch on={a.enabled} onChange={(v) => setA({ ...a, enabled: v })} label="Enable AI drafting" /><span className="small">Enable AI drafting</span></div>
        <div className="row mt">
          <button className="btn primary" disabled={a.enabled && (!a.consentAt || a.provider === 'none')} onClick={() => act(() => s.repo.setSetting('ai', { ...a, secretRef: ref }), 'AI settings saved.')}>Save</button>
          <button className="btn" disabled={!status.data?.ready} onClick={async () => setTest((await act(() => s.ai.testConnection())) ?? null)}>Test connection</button>
        </div>
        {test && <Notice tone="green">{test}</Notice>}
      </Card>
      <Card title={a.provider === 'hosted' ? 'Website AI access key' : 'API key'}>
        <p className="small muted" style={{ marginTop: 0 }}>{a.provider === 'hosted' ? 'Use the access key provided by the site owner. It is kept only for this browser tab session, outside backups and exported documents.' : 'Saved in your operating system’s credential store only.'}</p>
        <Field label="API key"><input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></Field>
        <div className="row">
          <button className="btn primary" disabled={!key} onClick={() => act(async () => { if (a.provider === 'hosted') setHostedAccessKey(key); else { if (!(await platform.secrets.available())) throw new Error('The OS credential store is not available in this mode.'); await platform.secrets.set(ref, key.trim()); } setKey(''); }, a.provider === 'hosted' ? 'Access key saved for this tab session.' : 'API key saved to the credential store.')}><KeyRound size={13} /> Save key</button>
          <button className="btn danger" onClick={() => act(() => a.provider === 'hosted' ? setHostedAccessKey('') : platform.secrets.remove(ref), 'Key removed.')}>Remove key</button>
        </div>
      </Card>
    </div>
  );
}

function EvidenceTab() {
  const s = useServices();
  const [c, setC] = useState<EvidenceCadenceSettings>(s.repo.evidenceCadence());
  return (
    <Card title="Evidence cadence">
      <div className="formgrid">
        <Field label="Workplace evidence"><select value={c.cadence} onChange={(e) => setC({ ...c, cadence: e.target.value as EvidenceCadenceSettings['cadence'] })}><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="custom">Custom interval</option></select></Field>
        {c.cadence === 'custom' && <Field label="Every (days)"><input type="number" min={1} value={c.customEveryDays} onChange={(e) => setC({ ...c, customEveryDays: Number(e.target.value) || 1 })} /></Field>}
      </div>
      <label className="small row"><input type="checkbox" checked={c.dailyEvidenceRequired} onChange={(e) => setC({ ...c, dailyEvidenceRequired: e.target.checked })} /> My school requires task evidence every workday</label>
      <button className="btn primary mt" onClick={() => act(() => s.repo.setSetting('evidence_cadence', c), 'Evidence cadence saved.')}>Save</button>
    </Card>
  );
}

function ChecklistsTab() {
  const s = useServices();
  return (
    <div className="grid g2">
      {(['daily', 'weekly'] as const).map((scope) => (
        <Card key={scope} title={scope === 'daily' ? 'Daily checklist' : 'Weekly checklist'}>
          {s.checklist.templates(scope).map((t) => (
            <div key={t.item_key} className="checkrow">
              <div className="checktext"><div className="checktitle">{t.label}</div><div className="checkdesc">{t.school_required ? 'Always required' : t.required ? 'Required' : 'Optional'}</div></div>
              {!t.school_required && <label className="tiny row"><input type="checkbox" checked={t.required} onChange={(e) => act(() => s.checklist.saveTemplate(scope, t.item_key, { required: e.target.checked }))} /> Required</label>}
              {!t.school_required && <Switch on={t.enabled} onChange={(v) => act(() => s.checklist.saveTemplate(scope, t.item_key, { enabled: v }))} label={`Show ${t.label}`} />}
            </div>
          ))}
          <div className="tiny mt">Checklist items are derived from your actual records. Core items (attendance, notes, confirmation, DTR) cannot be turned off.</div>
        </Card>
      ))}
    </div>
  );
}

function DataTab() {
  const s = useServices();
  const demo = s.mode === 'demo';
  const [action, setAction] = useState<'reset' | 'delete' | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid g2">
      <Card title="Data mode" right={<Pill tone={demo ? 'amber' : 'green'}>{demo ? 'DEMO DATA' : 'My records'}</Pill>}>
        <p className="small muted" style={{ marginTop: 0 }}>DEMO DATA uses a separate database and workspace with a clearly labelled sample (Week 1, December 14–18, 2026). Your real records are never mixed with it.</p>
        {demo ? <button className="btn primary" onClick={() => act(() => useApp.getState().openMode('real'))}>Return to my records</button> : <button className="btn" onClick={() => act(() => useApp.getState().openMode('demo'))}>Open DEMO DATA</button>}
      </Card>
      <Card title="Workspace">
        <div className="small path">{s.ws.root() ?? 'Not set'}</div>
        <button className="btn small mt" onClick={() => act(() => s.ws.openRoot())}>Open folder</button>
      </Card>
      <Card title="Reset or delete local account">
        <p className="small">This app uses a local profile on this device. Actions apply only to {demo ? 'DEMO DATA' : 'your real records'}; the other mode is kept.</p>
        <p className="small"><b>Reset:</b> clears journals, attendance, evidence links and app settings, while keeping your profile, placement and schedule.</p>
        <p className="small"><b>Delete:</b> also removes your local profile, placement and schedule{demo ? '. Real-mode integration credentials are kept' : ', plus saved integration credentials'}. Exported files, photos and backups in your workspace remain on disk.</p>
        <p className="tiny">A verified recovery backup is saved before either action. You will choose a workspace again afterward. This does not delete a Google, GitHub or Cloudflare account.</p>
        <div className="row mt"><button className="btn warn" onClick={() => { setAction('reset'); setConfirmation(''); }}>Reset account records</button><button className="btn danger" onClick={() => { setAction('delete'); setConfirmation(''); }}>Delete local account</button></div>
      </Card>
      {action && <Modal title={action === 'reset' ? 'Reset account records?' : 'Delete local account?'} onClose={() => { if (!busy) setAction(null); }}>
        <Notice tone="amber">{action === 'reset' ? 'Your daily records and settings will be cleared. Your profile, placement and schedule will be kept.' : 'Your local profile and all app records will be cleared.'} Workspace files and a recovery backup remain on this device.</Notice>
        <Field label={`Type ${action === 'reset' ? 'RESET' : 'DELETE'} to confirm`}><input autoComplete="off" value={confirmation} disabled={busy} onChange={(e) => setConfirmation(e.target.value)} /></Field>
        <div className="row mt"><button className="btn" disabled={busy} onClick={() => setAction(null)}>Cancel</button><button className="btn danger" disabled={busy || confirmation !== (action === 'reset' ? 'RESET' : 'DELETE')} onClick={async () => {
          setBusy(true);
          await act(() => useApp.getState().resetAccount(action, confirmation));
          setBusy(false);
        }}>{busy ? 'Saving backup and clearing…' : action === 'reset' ? 'Confirm reset' : 'Confirm delete'}</button></div>
      </Modal>}
    </div>
  );
}
