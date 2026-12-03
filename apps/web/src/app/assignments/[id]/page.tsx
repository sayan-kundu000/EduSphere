'use client';

import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileText, Upload } from 'lucide-react';
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface AssignmentPayload {
  assignment: {
    id: string;
    title: string;
    instructions: string;
    maxPoints: number;
    passingScorePercent: number;
    rubricJson: Array<{ criterion_id: string; title: string; description: string; max_points: number; weight: number }>;
  };
  mySubmissions: Array<{
    id: string;
    submissionNumber: number;
    status: string;
    scorePercent: number | null;
    passed: boolean;
    feedback: string;
    metadataJson: { word_count?: number; content_sha256?: string; is_late?: boolean };
    rubricScoresJson: Array<{ title: string; awarded_points: number; max_points: number; comment: string }>;
  }>;
}

export default function AssignmentPage() {
  const params = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [contentText, setContentText] = useState('');
  const [submissionUrl, setSubmissionUrl] = useState('');
  const [attachmentAssetId, setAttachmentAssetId] = useState<string | null>(null);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['assignment', params.id, user?.id],
    queryFn: () => apiFetch<AssignmentPayload>(`/assignments/${params.id}`),
    enabled: Boolean(user),
  });

  const handleUpload = async (file: File) => {
    setErrorMsg(null);
    const form = new FormData();
    form.append('file', file);
    form.append('assetKind', 'submission');
    try {
      const uploaded = await apiFetch<{ id: string; originalName: string }>('/integrations/storage/upload', {
        method: 'POST',
        body: form,
      });
      setAttachmentAssetId(uploaded.id);
      setUploadedName(uploaded.originalName);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'File upload failed');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/assignments/${params.id}/submissions`, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: `sub-${params.id}-${Date.now()}`,
          contentText,
          submissionUrl: submissionUrl.trim() || null,
          attachmentAssetId,
        }),
      });
      setContentText('');
      setSubmissionUrl('');
      await queryClient.invalidateQueries({ queryKey: ['assignment', params.id] });
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Submission failed');
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || !data) return <div className="h-56 animate-pulse rounded-2xl bg-white p-8" />;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <span className="text-xs font-semibold uppercase text-emerald-700">
          Assignment &bull; Pass: {data.assignment.passingScorePercent}%
        </span>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">{data.assignment.title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">{data.assignment.instructions}</p>

        <h2 className="mt-5 text-sm font-bold text-slate-900">Grading Rubric</h2>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {data.assignment.rubricJson.map((c) => (
            <div key={c.criterion_id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="flex justify-between font-bold text-slate-900">
                <span>{c.title}</span>
                <span>
                  {c.max_points} pts (w={c.weight})
                </span>
              </div>
              <p className="mt-1 text-slate-600">{c.description}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Submission Form */}
      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">Submit Work</h2>
        {errorMsg && (
          <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
            {errorMsg}
          </div>
        )}
        <div>
          <label htmlFor="sub-text" className="block text-sm font-medium text-slate-700">
            Written Solution
          </label>
          <textarea
            id="sub-text"
            rows={5}
            value={contentText}
            onChange={(e) => setContentText(e.target.value)}
            placeholder="Describe your architecture, transaction boundaries, and security decisions..."
            className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="sub-url" className="block text-sm font-medium text-slate-700">
            Repository or Demo URL (optional)
          </label>
          <input
            id="sub-url"
            type="url"
            value={submissionUrl}
            onChange={(e) => setSubmissionUrl(e.target.value)}
            placeholder="https://github.com/..."
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Upload className="h-4 w-4" />
            {uploadedName ? `Uploaded: ${uploadedName}` : 'Attach PDF / Text / Image'}
            <input
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUpload(file);
              }}
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {busy ? 'Submitting...' : 'Submit Assignment'}
        </button>
      </form>

      {/* Submission History */}
      {data.mySubmissions.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">Your Submissions</h2>
          {data.mySubmissions.map((s) => (
            <div key={s.id} className="rounded-xl border border-slate-200 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-bold text-slate-900">
                  {s.status === 'graded' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <FileText className="h-4 w-4 text-indigo-600" />
                  )}
                  Submission #{s.submissionNumber} &bull; {s.status.toUpperCase()}
                </span>
                {s.scorePercent !== null && (
                  <span className="rounded-full bg-emerald-50 px-3 py-0.5 text-xs font-bold text-emerald-700">
                    {s.scorePercent}% ({s.passed ? 'Passed' : 'Needs Revision'})
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Words: {s.metadataJson?.word_count ?? 0} &bull; SHA-256:{' '}
                {s.metadataJson?.content_sha256?.slice(0, 14) || 'n/a'}...
              </div>
              {s.feedback && <p className="mt-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{s.feedback}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
