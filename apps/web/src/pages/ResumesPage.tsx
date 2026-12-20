import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { MAX_RESUME_SIZE_BYTES, type ResumePublic } from '@applymate/shared-types';
import { ApiClientError, api } from '../lib/api';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ResumesPage() {
  const [resumes, setResumes] = useState<ResumePublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadResumes = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listResumes();
      setResumes(res.resumes);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load resumes right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadResumes();
  }, []);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setMessage(null);
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith('.pdf') || file.type !== 'application/pdf') {
      setSelectedFile(null);
      setError('Only PDF files (.pdf) are allowed.');
      return;
    }
    if (file.size === 0 || file.size > MAX_RESUME_SIZE_BYTES) {
      setSelectedFile(null);
      setError('Resume file must be between 1 byte and 5 MB.');
      return;
    }
    setSelectedFile(file);
    if (!label.trim()) {
      setLabel(file.name.replace(/\.pdf$/i, '').slice(0, 120));
    }
  };

  const handleUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setMessage(null);

    if (!selectedFile) {
      setError('Choose a PDF file first.');
      return;
    }
    const trimmedLabel = label.trim() || selectedFile.name.replace(/\.pdf$/i, '');

    setUploading(true);
    try {
      const intent = await api.createResumeUploadIntent({
        name: trimmedLabel.slice(0, 120),
        originalFilename: selectedFile.name,
        mimeType: 'application/pdf',
        size: selectedFile.size,
      });

      const uploadResponse = await fetch(intent.uploadUrl, {
        method: 'PUT',
        headers: intent.requiredHeaders,
        body: selectedFile,
      });
      if (!uploadResponse.ok) {
        throw new Error(
          `Direct upload to private storage failed (HTTP ${uploadResponse.status}). Check B2 bucket CORS, endpoint, and key permissions.`,
        );
      }

      const completed = await api.completeResumeUpload(intent.resume.id);
      setResumes((prev) => [completed.resume, ...prev.filter((r) => r.id !== completed.resume.id)]);
      setSelectedFile(null);
      setLabel('');
      setMessage('Resume uploaded and verified.');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Unable to upload resume right now.');
      }
      await loadResumes();
    } finally {
      setUploading(false);
    }
  };

  const handleSetDefault = async (resumeId: string) => {
    setBusyId(resumeId);
    setError(null);
    setMessage(null);
    try {
      const res = await api.updateResume(resumeId, { isDefault: true });
      setResumes((prev) =>
        prev.map((item) =>
          item.id === res.resume.id ? res.resume : { ...item, isDefault: false },
        ),
      );
      setMessage('Default resume updated.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update default resume.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRenameSubmit = async (resumeId: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    setBusyId(resumeId);
    setError(null);
    setMessage(null);
    try {
      const res = await api.updateResume(resumeId, { name: trimmed });
      setResumes((prev) => prev.map((item) => (item.id === res.resume.id ? res.resume : item)));
      setEditingId(null);
      setEditingName('');
      setMessage('Resume renamed.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to rename resume.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownload = async (resumeId: string) => {
    setBusyId(resumeId);
    setError(null);
    try {
      const res = await api.getResumeDownloadUrl(resumeId);
      window.open(res.downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to generate download link.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (resumeId: string) => {
    setBusyId(resumeId);
    setError(null);
    setMessage(null);
    try {
      await api.deleteResume(resumeId);
      setResumes((prev) => prev.filter((item) => item.id !== resumeId));
      setMessage('Resume deleted from storage and database.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to delete resume right now.');
      await loadResumes();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 pb-20 pt-10 sm:px-6">
      <header className="border-b border-slate-800 pb-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
          Phase 2 Private Resume Storage
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">Resumes</h1>
        <p className="mt-1.5 text-sm text-slate-400">
          PDF only (max 5 MB). Files are stored privately in Backblaze B2 with random object keys
          and short-lived links—never parsed or sent to AI.
        </p>
      </header>

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {message && (
        <div
          role="status"
          className="mt-5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
        >
          {message}
        </div>
      )}

      <section className="mt-6 rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium text-white">Upload PDF resume</h2>
        <form onSubmit={handleUpload} className="mt-4 grid gap-4 sm:grid-cols-3 sm:items-end">
          <div>
            <label htmlFor="resume-label" className="block text-xs font-medium text-slate-300">
              Display label
            </label>
            <input
              id="resume-label"
              type="text"
              maxLength={120}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Software Engineer 2026"
              className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="resume-file" className="block text-xs font-medium text-slate-300">
              PDF file (max 5 MB)
            </label>
            <input
              id="resume-file"
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleFileChange}
              className="mt-1 block w-full text-xs text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-xs file:font-medium file:text-slate-100 hover:file:bg-slate-700"
            />
          </div>
          <div>
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {uploading ? 'Uploading…' : 'Upload resume'}
            </button>
          </div>
        </form>
      </section>

      <section className="mt-8">
        <h2 className="text-base font-medium text-white">Your resumes</h2>
        {loading ? (
          <p className="mt-4 text-sm text-slate-400">Loading resumes…</p>
        ) : resumes.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
            No resumes uploaded yet.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {resumes.map((resume) => {
              const isBusy = busyId === resume.id;
              const isEditing = editingId === resume.id;
              return (
                <li
                  key={resume.id}
                  className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/50 p-5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingName}
                          maxLength={120}
                          onChange={(e) => setEditingName(e.target.value)}
                          className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-sm text-white"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRenameSubmit(resume.id)}
                          className="rounded-md bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-slate-950"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="text-xs text-slate-400 hover:text-white"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-medium text-white">{resume.name}</span>
                        {resume.isDefault && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-300">
                            Default
                          </span>
                        )}
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                          {resume.status}
                        </span>
                      </div>
                    )}
                    <p className="mt-1 truncate text-xs text-slate-400">
                      {resume.originalFilename} · {formatBytes(resume.size)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {resume.status === 'READY' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDownload(resume.id)}
                          className="rounded-md border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-50"
                        >
                          Download
                        </button>
                        {!resume.isDefault && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetDefault(resume.id)}
                            className="rounded-md border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-50"
                          >
                            Set default
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingId(resume.id);
                            setEditingName(resume.name);
                          }}
                          className="rounded-md border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-50"
                        >
                          Rename
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(resume.id)}
                      className="rounded-md border border-rose-500/40 px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/10 disabled:opacity-50"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
