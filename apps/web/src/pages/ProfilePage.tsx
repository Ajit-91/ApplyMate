import { useEffect, useState, type ReactNode } from 'react';
import type {
  CustomAnswerEntry,
  EducationEntry,
  ExperienceEntry,
  FieldRegistryResponse,
  ProfilePersonal,
  ProjectEntry,
  SkillEntry,
  UserProfile,
} from '@applymate/shared-types';
import { useAuth } from '../context/AuthContext';
import { ApiClientError, api } from '../lib/api';

type TabKey =
  'personal' | 'education' | 'experience' | 'skills' | 'projects' | 'customAnswers' | 'registry';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'personal', label: 'Personal' },
  { key: 'education', label: 'Education' },
  { key: 'experience', label: 'Experience' },
  { key: 'skills', label: 'Skills' },
  { key: 'projects', label: 'Projects' },
  { key: 'customAnswers', label: 'Custom Answers' },
  { key: 'registry', label: 'Field Registry' },
];

const fieldClass =
  'mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/30';

function makeId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${random}`;
}

function cleanPersonal(personal: ProfilePersonal): ProfilePersonal {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(personal)) {
    if (typeof v === 'string') {
      const trimmed = v.trim();
      if (trimmed.length > 0) {
        out[k] = trimmed;
      }
    } else if (typeof v === 'boolean') {
      out[k] = v;
    }
  }
  return out as ProfilePersonal;
}

function cleanEntry<T extends object>(entry: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(entry as Record<string, unknown>)) {
    if (typeof v === 'string') {
      const trimmed = v.trim();
      if (trimmed.length > 0 || k === 'answer' || k === 'id') {
        out[k] = trimmed;
      }
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

export function ProfilePage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<TabKey>('personal');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [registry, setRegistry] = useState<FieldRegistryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [profileRes, registryRes] = await Promise.all([
          api.getProfile(),
          api.getFieldRegistry(),
        ]);
        if (!cancelled) {
          setProfile(profileRes.profile);
          setRegistry(registryRes);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiClientError ? err.message : 'Unable to load your profile right now.',
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSave = async () => {
    if (!profile) return;
    setSaving(true);
    setError(null);
    setSavedMessage(null);
    try {
      const payload = {
        personal: cleanPersonal(profile.personal),
        education: profile.education.map(cleanEntry),
        experience: profile.experience.map(cleanEntry),
        skills: profile.skills.map(cleanEntry),
        projects: profile.projects.map(cleanEntry),
        customAnswers: profile.customAnswers.map(cleanEntry),
      };
      const res = await api.putProfile(payload);
      setProfile(res.profile);
      setSavedMessage('Profile saved.');
    } catch (err) {
      if (err instanceof ApiClientError) {
        const firstDetail = err.details[0];
        setError(firstDetail ? `${firstDetail.path}: ${firstDetail.message}` : err.message);
      } else {
        setError('Unable to save profile right now.');
      }
    } finally {
      setSaving(false);
    }
  };

  const updatePersonal = <K extends keyof ProfilePersonal>(key: K, value: ProfilePersonal[K]) => {
    setSavedMessage(null);
    setProfile((prev) => (prev ? { ...prev, personal: { ...prev.personal, [key]: value } } : prev));
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <p className="text-sm text-slate-400">Loading your profile…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pb-20 pt-10 sm:px-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
            Phase 1 Account &amp; Profile
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">
            {user?.displayName ?? 'Your profile'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">{user?.email}</p>
        </div>

        {activeTab !== 'registry' && profile && (
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save profile'}
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {savedMessage && (
        <div
          role="status"
          className="mt-5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
        >
          {savedMessage}
        </div>
      )}

      <div
        role="tablist"
        aria-label="Profile sections"
        className="mt-6 flex flex-wrap gap-2 border-b border-slate-800 pb-3"
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.key)}
              className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                active
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {profile && activeTab === 'personal' && (
        <section className="mt-6 grid gap-5 rounded-xl border border-slate-800 bg-slate-900/50 p-6 sm:grid-cols-2">
          <div>
            <label htmlFor="p-fullName" className="block text-xs font-medium text-slate-300">
              Full name
            </label>
            <input
              id="p-fullName"
              className={fieldClass}
              value={profile.personal.fullName ?? ''}
              onChange={(e) => updatePersonal('fullName', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-email" className="block text-xs font-medium text-slate-300">
              Contact email
            </label>
            <input
              id="p-email"
              type="email"
              className={fieldClass}
              value={profile.personal.email ?? ''}
              onChange={(e) => updatePersonal('email', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-phone" className="block text-xs font-medium text-slate-300">
              Phone
            </label>
            <input
              id="p-phone"
              className={fieldClass}
              value={profile.personal.phone ?? ''}
              onChange={(e) => updatePersonal('phone', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-location" className="block text-xs font-medium text-slate-300">
              Location
            </label>
            <input
              id="p-location"
              className={fieldClass}
              value={profile.personal.location ?? ''}
              onChange={(e) => updatePersonal('location', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-linkedin" className="block text-xs font-medium text-slate-300">
              LinkedIn URL
            </label>
            <input
              id="p-linkedin"
              type="url"
              placeholder="https://"
              className={fieldClass}
              value={profile.personal.linkedinUrl ?? ''}
              onChange={(e) => updatePersonal('linkedinUrl', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-github" className="block text-xs font-medium text-slate-300">
              GitHub URL
            </label>
            <input
              id="p-github"
              type="url"
              placeholder="https://"
              className={fieldClass}
              value={profile.personal.githubUrl ?? ''}
              onChange={(e) => updatePersonal('githubUrl', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-workAuth" className="block text-xs font-medium text-slate-300">
              Work authorization <span className="text-amber-300">(sensitive)</span>
            </label>
            <input
              id="p-workAuth"
              className={fieldClass}
              value={profile.personal.workAuthorization ?? ''}
              onChange={(e) => updatePersonal('workAuthorization', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-salary" className="block text-xs font-medium text-slate-300">
              Salary expectation <span className="text-amber-300">(sensitive)</span>
            </label>
            <input
              id="p-salary"
              className={fieldClass}
              value={profile.personal.salaryExpectation ?? ''}
              onChange={(e) => updatePersonal('salaryExpectation', e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="p-summary" className="block text-xs font-medium text-slate-300">
              Professional summary
            </label>
            <textarea
              id="p-summary"
              rows={3}
              className={fieldClass}
              value={profile.personal.summary ?? ''}
              onChange={(e) => updatePersonal('summary', e.target.value)}
            />
          </div>
        </section>
      )}

      {profile && activeTab === 'education' && (
        <ArraySection<EducationEntry>
          title="Education"
          items={profile.education}
          onAdd={() => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              education: [...profile.education, { id: makeId('edu'), institution: '', degree: '' }],
            });
          }}
          onRemove={(id) => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              education: profile.education.filter((item) => item.id !== id),
            });
          }}
          renderItem={(item, update) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput
                id={`${item.id}-inst`}
                label="Institution"
                value={item.institution}
                onChange={(institution) => update({ ...item, institution })}
              />
              <TextInput
                id={`${item.id}-deg`}
                label="Degree"
                value={item.degree}
                onChange={(degree) => update({ ...item, degree })}
              />
              <TextInput
                id={`${item.id}-field`}
                label="Field of study"
                value={item.fieldOfStudy ?? ''}
                onChange={(fieldOfStudy) => update({ ...item, fieldOfStudy })}
              />
              <TextInput
                id={`${item.id}-dates`}
                label="Start date (YYYY-MM)"
                value={item.startDate ?? ''}
                onChange={(startDate) => update({ ...item, startDate })}
              />
            </div>
          )}
          onUpdate={(updated) => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              education: profile.education.map((entry) =>
                entry.id === updated.id ? updated : entry,
              ),
            });
          }}
        />
      )}

      {profile && activeTab === 'experience' && (
        <ArraySection<ExperienceEntry>
          title="Experience"
          items={profile.experience}
          onAdd={() => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              experience: [...profile.experience, { id: makeId('exp'), company: '', title: '' }],
            });
          }}
          onRemove={(id) => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              experience: profile.experience.filter((item) => item.id !== id),
            });
          }}
          renderItem={(item, update) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput
                id={`${item.id}-co`}
                label="Company"
                value={item.company}
                onChange={(company) => update({ ...item, company })}
              />
              <TextInput
                id={`${item.id}-title`}
                label="Title"
                value={item.title}
                onChange={(title) => update({ ...item, title })}
              />
              <TextInput
                id={`${item.id}-start`}
                label="Start date (YYYY-MM)"
                value={item.startDate ?? ''}
                onChange={(startDate) => update({ ...item, startDate })}
              />
              <TextInput
                id={`${item.id}-end`}
                label="End date (YYYY-MM)"
                value={item.endDate ?? ''}
                onChange={(endDate) => update({ ...item, endDate })}
              />
            </div>
          )}
          onUpdate={(updated) => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              experience: profile.experience.map((entry) =>
                entry.id === updated.id ? updated : entry,
              ),
            });
          }}
        />
      )}

      {profile && activeTab === 'skills' && (
        <ArraySection<SkillEntry>
          title="Skills"
          items={profile.skills}
          onAdd={() => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              skills: [...profile.skills, { id: makeId('sk'), name: '' }],
            });
          }}
          onRemove={(id) => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              skills: profile.skills.filter((item) => item.id !== id),
            });
          }}
          renderItem={(item, update) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput
                id={`${item.id}-name`}
                label="Skill name"
                value={item.name}
                onChange={(name) => update({ ...item, name })}
              />
              <TextInput
                id={`${item.id}-cat`}
                label="Category"
                value={item.category ?? ''}
                onChange={(category) => update({ ...item, category })}
              />
            </div>
          )}
          onUpdate={(updated) => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              skills: profile.skills.map((entry) => (entry.id === updated.id ? updated : entry)),
            });
          }}
        />
      )}

      {profile && activeTab === 'projects' && (
        <ArraySection<ProjectEntry>
          title="Projects"
          items={profile.projects}
          onAdd={() => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              projects: [...profile.projects, { id: makeId('prj'), name: '' }],
            });
          }}
          onRemove={(id) => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              projects: profile.projects.filter((item) => item.id !== id),
            });
          }}
          renderItem={(item, update) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput
                id={`${item.id}-name`}
                label="Project name"
                value={item.name}
                onChange={(name) => update({ ...item, name })}
              />
              <TextInput
                id={`${item.id}-url`}
                label="URL"
                value={item.url ?? ''}
                onChange={(url) => update({ ...item, url })}
              />
            </div>
          )}
          onUpdate={(updated) => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              projects: profile.projects.map((entry) =>
                entry.id === updated.id ? updated : entry,
              ),
            });
          }}
        />
      )}

      {profile && activeTab === 'customAnswers' && (
        <ArraySection<CustomAnswerEntry>
          title="Custom Answers"
          items={profile.customAnswers}
          onAdd={() => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              customAnswers: [
                ...profile.customAnswers,
                {
                  id: makeId('ans'),
                  key: 'custom_answer',
                  question: '',
                  answer: '',
                  sensitivity: 'sensitive',
                  requiresApproval: true,
                },
              ],
            });
          }}
          onRemove={(id) => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              customAnswers: profile.customAnswers.filter((item) => item.id !== id),
            });
          }}
          renderItem={(item, update) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput
                id={`${item.id}-key`}
                label="Key (snake_case)"
                value={item.key}
                onChange={(key) => update({ ...item, key })}
              />
              <TextInput
                id={`${item.id}-q`}
                label="Question"
                value={item.question}
                onChange={(question) => update({ ...item, question })}
              />
              <div className="sm:col-span-2">
                <label
                  htmlFor={`${item.id}-a`}
                  className="block text-xs font-medium text-slate-300"
                >
                  Answer
                </label>
                <textarea
                  id={`${item.id}-a`}
                  rows={2}
                  className={fieldClass}
                  value={item.answer}
                  onChange={(e) => update({ ...item, answer: e.target.value })}
                />
              </div>
            </div>
          )}
          onUpdate={(updated) => {
            setSavedMessage(null);
            setProfile({
              ...profile,
              customAnswers: profile.customAnswers.map((entry) =>
                entry.id === updated.id ? updated : entry,
              ),
            });
          }}
        />
      )}

      {activeTab === 'registry' && registry && (
        <section className="mt-6 overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/50">
          <div className="border-b border-slate-800 px-5 py-4">
            <h2 className="text-base font-medium text-white">
              Field Registry Policies (v{registry.version})
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              AI sharing refers to key/description metadata only—never your actual profile values.
            </p>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Key</th>
                <th className="px-4 py-3">Sensitivity</th>
                <th className="px-4 py-3">Share key with AI</th>
                <th className="px-4 py-3">Value generation</th>
                <th className="px-4 py-3">Requires approval</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {registry.fields.map((field) => (
                <tr key={field.key} className="hover:bg-slate-900/60">
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs text-slate-100">{field.key}</div>
                    <div className="mt-0.5 text-xs text-slate-400">{field.description}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        field.sensitivity === 'sensitive'
                          ? 'bg-amber-500/15 text-amber-300'
                          : field.sensitivity === 'personal'
                            ? 'bg-sky-500/15 text-sky-300'
                            : 'bg-slate-700/60 text-slate-200'
                      }`}
                    >
                      {field.sensitivity}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-200">
                    {field.aiPolicy.canShareWithAI ? 'Yes (metadata)' : 'No'}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-200">
                    {field.aiPolicy.canUseForAnswerGeneration ? 'Yes' : 'No'}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-200">
                    {field.aiPolicy.requiresUserApproval ? 'Required' : 'No'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </main>
  );
}

function TextInput({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-300">
        {label}
      </label>
      <input
        id={id}
        className={fieldClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function ArraySection<T extends { id: string }>({
  title,
  items,
  onAdd,
  onRemove,
  onUpdate,
  renderItem,
}: {
  title: string;
  items: T[];
  onAdd: () => void;
  onRemove: (id: string) => void;
  onUpdate: (item: T) => void;
  renderItem: (item: T, update: (next: T) => void) => ReactNode;
}) {
  return (
    <section className="mt-6 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-medium text-white">{title}</h2>
        <button
          type="button"
          onClick={onAdd}
          className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white"
        >
          + Add entry
        </button>
      </div>

      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-sm text-slate-400">
          No entries added yet.
        </p>
      ) : (
        items.map((item) => (
          <div key={item.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            {renderItem(item, onUpdate)}
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => onRemove(item.id)}
                className="text-xs font-medium text-rose-300 hover:text-rose-200"
              >
                Remove
              </button>
            </div>
          </div>
        ))
      )}
    </section>
  );
}
