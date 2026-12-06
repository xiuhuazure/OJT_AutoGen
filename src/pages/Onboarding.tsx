/**
 * First run: choose real records or the separate DEMO DATA workspace, then
 * profile → placement & schedule → workspace folder. The initial profile
 * values from the specification are prefilled and fully editable.
 */
import { useState } from 'react';
import { FolderOpen, Sparkles, UserRound } from 'lucide-react';
import { useApp, act } from '@/state/store';
import { navigate } from '@/state/router';
import { seedDemo } from '@/services/demo/seed';
import { Card, Field, Notice } from '@/components/ui';
import { PlacementFields, ProfileFields, ScheduleFields, placementDraft, profileDraft, saveSchedule, scheduleDraft } from '@/components/forms';

type Step = 'welcome' | 'profile' | 'placement' | 'workspace';

export function Onboarding() {
  const s = useApp((st) => st.s)!;
  const platform = useApp((st) => st.platform)!;
  const demo = s.mode === 'demo';
  const [step, setStep] = useState<Step>(demo || s.repo.placement()?.start_date ? 'workspace' : s.repo.profile() ? 'placement' : 'welcome');
  const [profile, setProfile] = useState(profileDraft(s.repo));
  const [placement, setPlacement] = useState(placementDraft(s.repo));
  const [schedule, setSchedule] = useState(scheduleDraft(s.repo));
  const [parent, setParent] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const folderName = name || `OJT_AutoGen_${(placement.company_name || 'Workspace').replace(/[^\w]+/g, '_').replace(/_+$/, '').slice(0, 40)}_${(placement.start_date ?? '').slice(0, 4)}${demo ? '_DEMO' : ''}`;

  const pick = async () => {
    const p = await platform.dialog.pickFolder('Choose where to create your OJT workspace folder');
    if (p) setParent(p);
  };

  const startDemo = async () => {
    await act(() => useApp.getState().openMode('demo'));
  };

  const createWorkspace = async () => {
    setBusy(true);
    await act(async () => {
      await s.ws.create(parent, folderName);
      if (demo && !s.repo.allAttendance().length) await seedDemo(s);
      await s.backup.backupDatabase('automatic');
      useApp.getState().finishOnboarding();
      navigate('/today');
    }, demo ? 'DEMO DATA workspace created with the Week 1 sample.' : 'Workspace created. Your records are saved locally.');
    setBusy(false);
  };

  return (
    <div className="onboard">
      <div className="onboardcard">
        <div className="brand" style={{ justifyContent: 'center' }}>
          <div className="brandmark">O</div>
          <div>
            <div className="brandname" style={{ color: 'var(--navy)' }}>OJT <span style={{ color: 'var(--green)' }}>AutoGen</span></div>
            <div className="tiny">Local-first OJT documentation</div>
          </div>
        </div>
        {demo && <div className="demobanner" style={{ borderRadius: 10, marginBottom: 12 }}>DEMO DATA MODE — separate database and workspace</div>}

        {step === 'welcome' && (
          <Card>
            <h2 style={{ marginBottom: 6 }}>Welcome</h2>
            <p className="small muted">OJT AutoGen keeps your attendance, daily journal, weekly documents, and evidence in a folder on this computer. Nothing is uploaded unless you turn on optional AI drafting or email reminders.</p>
            <div className="grid g2 mt">
              <button className="choice" onClick={() => setStep('profile')}>
                <h3><UserRound size={16} /> Set up my OJT records</h3>
                <div className="small muted">Enter your profile, placement, and schedule, then choose your workspace folder.</div>
              </button>
              <button className="choice" onClick={startDemo}>
                <h3><Sparkles size={16} /> Explore with DEMO DATA</h3>
                <div className="small muted">Opens a separate, clearly labelled sample (Week 1, December 14–18, 2026). It never mixes with your real records.</div>
              </button>
            </div>
          </Card>
        )}

        {step === 'profile' && (
          <Card title="1 · Student profile" right={<span className="tiny">Prefilled from your configuration — edit anything</span>}>
            <ProfileFields value={profile} onChange={setProfile} />
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <button className="btn" onClick={() => setStep('welcome')}>Back</button>
              <button className="btn primary" disabled={!profile.full_name.trim()} onClick={() => act(() => { s.repo.saveProfile(profile); setStep('placement'); })}>Continue</button>
            </div>
          </Card>
        )}

        {step === 'placement' && (
          <Card title="2 · Placement and schedule">
            <PlacementFields value={placement} onChange={setPlacement} />
            <div className="divider" />
            <ScheduleFields value={{ ...schedule, effective_from: placement.start_date ?? schedule.effective_from }} onChange={setSchedule} />
            <Notice>Holidays, leave, and closures are added later in the calendar. They change your expected workdays but never add hours.</Notice>
            <div className="row mt" style={{ justifyContent: 'space-between' }}>
              <button className="btn" onClick={() => setStep('profile')}>Back</button>
              <button
                className="btn primary"
                disabled={!placement.company_name.trim() || !placement.start_date}
                onClick={() => act(() => {
                  s.repo.savePlacement(placement);
                  saveSchedule(s.repo, { ...schedule, effective_from: placement.start_date! });
                  setStep('workspace');
                })}
              >
                Continue
              </button>
            </div>
          </Card>
        )}

        {step === 'workspace' && (
          <Card title={demo ? 'DEMO workspace folder' : '3 · Workspace folder'}>
            <p className="small muted">A folder with the standard OJT structure (00–12, 99) is created inside the location you choose. Generated files are versioned (<span className="kbd">_v001</span>, <span className="kbd">_v002</span>…) and never overwritten.</p>
            <Field label="Location">
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input className="input" value={parent} onChange={(e) => setParent(e.target.value)} placeholder="Choose a folder…" />
                <button className="btn" onClick={pick}><FolderOpen size={14} /> Browse</button>
              </div>
            </Field>
            <Field label="Workspace folder name"><input value={folderName} onChange={(e) => setName(e.target.value)} /></Field>
            {parent && <div className="tiny">Will be created at <span className="path">{platform.ws.joinAbs(parent, folderName)}</span></div>}
            <div className="row mt" style={{ justifyContent: 'space-between' }}>
              {demo ? <button className="btn" onClick={() => act(() => useApp.getState().openMode('real'))}>Leave demo</button> : <button className="btn" onClick={() => setStep('placement')}>Back</button>}
              <button className="btn primary" disabled={!parent.trim() || busy} onClick={createWorkspace}>{busy ? 'Creating…' : 'Create workspace'}</button>
            </div>
          </Card>
        )}
        <div className="tiny mt" style={{ textAlign: 'center' }}>{platform.description}</div>
      </div>
    </div>
  );
}
