import { useEffect, useState, type ReactNode } from 'react';
import type {
  CustomAnswerEntry,
  EducationEntry,
  ExperienceEntry,
  FieldRegistryResponse,
  ProfileFieldAiPolicy,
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

function computeFullName(personal: ProfilePersonal): string {
  const parts = [personal.firstName, personal.middleName, personal.lastName]
    .map((p) => (p ?? '').trim())
    .filter((p) => p.length > 0);
  return parts.length > 0 ? parts.join(' ').slice(0, 120) : (personal.fullName ?? '');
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
  const computed = computeFullName(out as ProfilePersonal);
  if (computed) {
    out.fullName = computed;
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
        ...(profile.fieldPolicyOverrides
          ? { fieldPolicyOverrides: profile.fieldPolicyOverrides }
          : {}),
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

  const updateFieldPolicy = (
    key: string,
    currentPolicy: ProfileFieldAiPolicy,
    patch: Partial<ProfileFieldAiPolicy>,
  ) => {
    const nextPolicy: ProfileFieldAiPolicy = { ...currentPolicy, ...patch };
    setSavedMessage(null);
    setRegistry((prev) =>
      prev
        ? {
            ...prev,
            fields: prev.fields.map((f) => (f.key === key ? { ...f, aiPolicy: nextPolicy } : f)),
          }
        : prev,
    );
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            fieldPolicyOverrides: {
              ...(prev.fieldPolicyOverrides ?? {}),
              [key]: nextPolicy,
            },
          }
        : prev,
    );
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
            <label htmlFor="p-firstName" className="block text-xs font-medium text-slate-300">
              First name
            </label>
            <input
              id="p-firstName"
              className={fieldClass}
              value={profile.personal.firstName ?? ''}
              onChange={(e) => updatePersonal('firstName', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-middleName" className="block text-xs font-medium text-slate-300">
              Middle name (optional)
            </label>
            <input
              id="p-middleName"
              className={fieldClass}
              value={profile.personal.middleName ?? ''}
              onChange={(e) => updatePersonal('middleName', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-lastName" className="block text-xs font-medium text-slate-300">
              Last name
            </label>
            <input
              id="p-lastName"
              className={fieldClass}
              value={profile.personal.lastName ?? ''}
              onChange={(e) => updatePersonal('lastName', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-fullName" className="block text-xs font-medium text-slate-300">
              Full name <span className="text-slate-500">(auto-calculated)</span>
            </label>
            <input
              id="p-fullName"
              readOnly
              className={`${fieldClass} opacity-75`}
              value={computeFullName(profile.personal)}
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
            <div className="mt-1.5 flex gap-2">
              <div className="w-24 shrink-0">
                <label htmlFor="p-phoneCountryCode" className="sr-only">
                  Country code
                </label>
                <input
                  id="p-phoneCountryCode"
                  aria-label="Country code"
                  placeholder="+91"
                  maxLength={8}
                  className="block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/30"
                  value={profile.personal.phoneCountryCode ?? ''}
                  onChange={(e) => updatePersonal('phoneCountryCode', e.target.value)}
                />
              </div>
              <input
                id="p-phone"
                placeholder="9876543210"
                className="block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/30"
                value={profile.personal.phone ?? ''}
                onChange={(e) => updatePersonal('phone', e.target.value)}
              />
            </div>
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
            <label htmlFor="p-portfolio" className="block text-xs font-medium text-slate-300">
              Portfolio / Website URL
            </label>
            <input
              id="p-portfolio"
              type="url"
              placeholder="https://"
              className={fieldClass}
              value={profile.personal.portfolioUrl ?? ''}
              onChange={(e) => updatePersonal('portfolioUrl', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-city" className="block text-xs font-medium text-slate-300">
              Current city
            </label>
            <input
              id="p-city"
              placeholder="e.g. Gurugram"
              className={fieldClass}
              value={profile.personal.city ?? ''}
              onChange={(e) => updatePersonal('city', e.target.value)}
            />
          </div>
          <div>
            <label
              htmlFor="p-preferredLocations"
              className="block text-xs font-medium text-slate-300"
            >
              Preferred locations
            </label>
            <input
              id="p-preferredLocations"
              placeholder="e.g. Bengaluru, Gurugram, Remote"
              className={fieldClass}
              value={profile.personal.preferredLocations ?? ''}
              onChange={(e) => updatePersonal('preferredLocations', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-expYears" className="block text-xs font-medium text-slate-300">
              Total experience (years)
            </label>
            <input
              id="p-expYears"
              inputMode="decimal"
              placeholder="e.g. 2"
              className={fieldClass}
              value={profile.personal.totalExperienceYears ?? ''}
              onChange={(e) => updatePersonal('totalExperienceYears', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-expMonths" className="block text-xs font-medium text-slate-300">
              Total experience (months, 0–11)
            </label>
            <input
              id="p-expMonths"
              inputMode="numeric"
              placeholder="e.g. 6"
              className={fieldClass}
              value={profile.personal.totalExperienceMonths ?? ''}
              onChange={(e) => updatePersonal('totalExperienceMonths', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-noticePeriod" className="block text-xs font-medium text-slate-300">
              Available to join / Notice period (days)
            </label>
            <input
              id="p-noticePeriod"
              placeholder="e.g. 30"
              className={fieldClass}
              value={profile.personal.noticePeriod ?? ''}
              onChange={(e) => updatePersonal('noticePeriod', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-gender" className="block text-xs font-medium text-slate-300">
              Gender <span className="text-amber-300">(sensitive)</span>
            </label>
            <input
              id="p-gender"
              placeholder="Optional"
              className={fieldClass}
              value={profile.personal.gender ?? ''}
              onChange={(e) => updatePersonal('gender', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-dob" className="block text-xs font-medium text-slate-300">
              Date of birth (YYYY-MM-DD) <span className="text-amber-300">(sensitive)</span>
            </label>
            <input
              id="p-dob"
              placeholder="YYYY-MM-DD"
              className={fieldClass}
              value={profile.personal.dateOfBirth ?? ''}
              onChange={(e) => updatePersonal('dateOfBirth', e.target.value)}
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
            <label htmlFor="p-currentSalary" className="block text-xs font-medium text-slate-300">
              Current salary <span className="text-amber-300">(sensitive)</span>
            </label>
            <input
              id="p-currentSalary"
              className={fieldClass}
              value={profile.personal.currentSalary ?? ''}
              onChange={(e) => updatePersonal('currentSalary', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-salary" className="block text-xs font-medium text-slate-300">
              Expected salary <span className="text-amber-300">(sensitive)</span>
            </label>
            <input
              id="p-salary"
              className={fieldClass}
              value={profile.personal.salaryExpectation ?? ''}
              onChange={(e) => updatePersonal('salaryExpectation', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="p-salaryCurrency" className="block text-xs font-medium text-slate-300">
              Salary currency <span className="text-amber-300">(sensitive)</span>
            </label>
            <input
              id="p-salaryCurrency"
              placeholder="e.g. INR, USD"
              className={fieldClass}
              value={profile.personal.salaryCurrency ?? ''}
              onChange={(e) => updatePersonal('salaryCurrency', e.target.value)}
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
                id={`${item.id}-gpa`}
                label="GPA / Grade (optional)"
                value={item.gpa ?? ''}
                onChange={(gpa) => update({ ...item, gpa })}
              />
              <TextInput
                id={`${item.id}-dates`}
                label="Start date (YYYY-MM)"
                value={item.startDate ?? ''}
                onChange={(startDate) => update({ ...item, startDate })}
              />
              <div className="space-y-2">
                <TextInput
                  id={`${item.id}-end`}
                  label="End date (YYYY-MM or Present)"
                  placeholder={item.currentlyStudying ? 'Present' : 'e.g. 2026-05 or Present'}
                  disabled={Boolean(item.currentlyStudying)}
                  value={item.currentlyStudying ? 'Present' : (item.endDate ?? '')}
                  onChange={(endDate) => {
                    const isPresent = /^(present|current)$/i.test(endDate.trim());
                    update({
                      ...item,
                      endDate,
                      ...(isPresent ? { currentlyStudying: false } : {}),
                    });
                  }}
                />
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={Boolean(item.currentlyStudying)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      const next = { ...item, currentlyStudying: checked };
                      if (checked) {
                        next.endDate = 'Present';
                      } else if (/^(present|current)$/i.test((item.endDate ?? '').trim())) {
                        delete next.endDate;
                      }
                      update(next);
                    }}
                  />
                  <span>Currently studying here</span>
                </label>
              </div>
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
              <div className="space-y-2">
                <TextInput
                  id={`${item.id}-end`}
                  label="End date (YYYY-MM or Present)"
                  placeholder={item.currentlyWorking ? 'Present' : 'e.g. 2026-05 or Present'}
                  disabled={Boolean(item.currentlyWorking)}
                  value={item.currentlyWorking ? 'Present' : (item.endDate ?? '')}
                  onChange={(endDate) => {
                    const isPresent = /^(present|current)$/i.test(endDate.trim());
                    update({
                      ...item,
                      endDate,
                      ...(isPresent ? { currentlyWorking: false } : {}),
                    });
                  }}
                />
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={Boolean(item.currentlyWorking)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      const next = { ...item, currentlyWorking: checked };
                      if (checked) {
                        next.endDate = 'Present';
                      } else if (/^(present|current)$/i.test((item.endDate ?? '').trim())) {
                        delete next.endDate;
                      }
                      update(next);
                    }}
                  />
                  <span>Currently working here</span>
                </label>
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor={`${item.id}-summary`}
                  className="block text-xs font-medium text-slate-300"
                >
                  Summary
                </label>
                <textarea
                  id={`${item.id}-summary`}
                  rows={3}
                  maxLength={4000}
                  placeholder="Key responsibilities, achievements, and impact…"
                  className={fieldClass}
                  value={item.description ?? ''}
                  onChange={(e) => update({ ...item, description: e.target.value })}
                />
              </div>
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
              <TextInput
                id={`${item.id}-start`}
                label="Start date (YYYY-MM)"
                placeholder="e.g. 2024-01"
                value={item.startDate ?? ''}
                onChange={(startDate) => update({ ...item, startDate })}
              />
              <TextInput
                id={`${item.id}-end`}
                label="End date (YYYY-MM or Present)"
                placeholder="e.g. 2025-03 or Present"
                value={item.endDate ?? ''}
                onChange={(endDate) => update({ ...item, endDate })}
              />
              <div className="sm:col-span-2">
                <label
                  htmlFor={`${item.id}-summary`}
                  className="block text-xs font-medium text-slate-300"
                >
                  Summary
                </label>
                <textarea
                  id={`${item.id}-summary`}
                  rows={3}
                  maxLength={3000}
                  placeholder="What it does, your role, tech stack, and key outcomes…"
                  className={fieldClass}
                  value={item.description ?? ''}
                  onChange={(e) => update({ ...item, description: e.target.value })}
                />
              </div>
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
          <div className="flex flex-col gap-3 border-b border-slate-800 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-medium text-white">
                Field Registry Policies (v{registry.version})
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Changes apply to your account only. Actual profile values (your name, email, phone,
                salary, etc.) are never sent to AI.
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="shrink-0 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save policies'}
            </button>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3 align-top">Key</th>
                <th className="px-4 py-3 align-top">Sensitivity</th>
                <PolicyHeader
                  title="Share key with AI"
                  subtitle="Metadata only, never values"
                  tooltip="Controls whether this field's key name and description (e.g. personal.email) are sent to AI to match unknown form labels. Turning it No immediately excludes that key from AI prompts for your account. Your actual stored value is never sent."
                />
                <PolicyHeader
                  title="Value generation"
                  subtitle="Opt-in for recruiter outreach"
                  tooltip="Strict opt-in for AI text generation, including Recruiter Outreach (LinkedIn notes, DMs, and emails) on saved jobs. Defaults to No — only fields set to Yes are sent to AI when generating outreach. The Chrome extension still only fills exact saved values."
                  alignRight
                />
                <PolicyHeader
                  title="Requires approval"
                  subtitle="Extension default checkbox"
                  tooltip="Active in the Chrome extension. Required leaves the field unchecked before filling so you must explicitly tick it (best for salary, gender, DOB, work authorization). No pre-checks it for quick autofill."
                  alignRight
                />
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
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Share key with AI for ${field.key}`}
                      className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-400 focus:outline-none"
                      value={field.aiPolicy.canShareWithAI ? 'true' : 'false'}
                      onChange={(e) =>
                        updateFieldPolicy(field.key, field.aiPolicy, {
                          canShareWithAI: e.target.value === 'true',
                        })
                      }
                    >
                      <option value="true">Yes (metadata)</option>
                      <option value="false">No</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Value generation for ${field.key}`}
                      className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-400 focus:outline-none"
                      value={field.aiPolicy.canUseForAnswerGeneration ? 'true' : 'false'}
                      onChange={(e) =>
                        updateFieldPolicy(field.key, field.aiPolicy, {
                          canUseForAnswerGeneration: e.target.value === 'true',
                        })
                      }
                    >
                      <option value="false">No</option>
                      <option value="true">Yes</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Requires approval for ${field.key}`}
                      className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-400 focus:outline-none"
                      value={field.aiPolicy.requiresUserApproval ? 'true' : 'false'}
                      onChange={(e) =>
                        updateFieldPolicy(field.key, field.aiPolicy, {
                          requiresUserApproval: e.target.value === 'true',
                        })
                      }
                    >
                      <option value="true">Required</option>
                      <option value="false">No</option>
                    </select>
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

function PolicyHeader({
  title,
  subtitle,
  tooltip,
  alignRight = false,
}: {
  title: string;
  subtitle: string;
  tooltip: string;
  alignRight?: boolean;
}) {
  return (
    <th className="px-4 py-3 align-top">
      <div className="flex items-center gap-1.5">
        <span>{title}</span>
        <span className="group relative inline-flex">
          <button
            type="button"
            aria-label={`About ${title}`}
            className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-600 text-[10px] font-semibold normal-case text-slate-400 transition hover:border-emerald-400 hover:text-emerald-300 focus:border-emerald-400 focus:text-emerald-300 focus:outline-none"
          >
            i
          </button>
          <span
            role="tooltip"
            className={`pointer-events-none invisible absolute top-full z-30 mt-2 w-56 rounded-lg border border-slate-700 bg-slate-900 p-3 text-left text-[11px] font-normal normal-case leading-relaxed tracking-normal text-slate-200 opacity-0 shadow-xl transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 ${
              alignRight ? 'right-0' : 'left-0'
            }`}
          >
            {tooltip}
          </span>
        </span>
      </div>
      <div className="mt-0.5 text-[10px] font-normal normal-case tracking-normal text-slate-500">
        {subtitle}
      </div>
    </th>
  );
}

function TextInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-300">
        {label}
      </label>
      <input
        id={id}
        className={`${fieldClass}${disabled ? ' opacity-60' : ''}`}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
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
