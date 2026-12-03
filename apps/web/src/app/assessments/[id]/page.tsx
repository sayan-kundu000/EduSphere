'use client';

import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Play, ShieldAlert } from 'lucide-react';
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface QuestionView {
  id: string;
  prompt: string;
  question_type: 'single_choice' | 'multi_choice' | 'short_answer';
  options: string[];
  points: number;
  partial_credit: boolean;
}

interface AttemptView {
  id: string;
  attemptNumber: number;
  status: string;
  scorePoints: number;
  maxPoints: number;
  scorePercent: number;
  passed: boolean;
  gradingBreakdownJson: Array<{
    question_id: string;
    awarded_points: number;
    max_points: number;
    feedback: string;
  }>;
}

interface AssessmentPayload {
  assessment: {
    id: string;
    title: string;
    description: string;
    maxAttempts: number;
    timeLimitMinutes: number;
    passingScorePercent: number;
    activeVersionNumber: number;
  };
  activeVersion: {
    id: string;
    versionNumber: number;
    totalPoints: number;
    questionsSnapshot: QuestionView[];
  } | null;
  attempts: AttemptView[];
}

export default function AssessmentPage() {
  const params = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['assessment', params.id, user?.id],
    queryFn: () => apiFetch<AssessmentPayload>(`/assessments/${params.id}`),
    enabled: Boolean(user),
  });

  const activeAttempt = data?.attempts.find((a) => a.status === 'in_progress');
  const latestGraded = data?.attempts.find((a) => a.status !== 'in_progress');

  const startAttempt = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/assessments/${params.id}/attempts/start`, {
        method: 'POST',
        body: JSON.stringify({ idempotencyKey: `start-${params.id}-${Date.now()}` }),
      });
      await queryClient.invalidateQueries({ queryKey: ['assessment', params.id] });
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Unable to start attempt');
    } finally {
      setBusy(false);
    }
  };

  const submitAttempt = async () => {
    if (!activeAttempt) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/assessments/attempts/${activeAttempt.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: `submit-${activeAttempt.id}`,
          answers,
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ['assessment', params.id] });
      await queryClient.invalidateQueries({ queryKey: ['cert-eligibility'] });
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Submission failed');
    } finally {
      setBusy(false);
    }
  };

  const toggleMultiOption = (qId: string, opt: string) => {
    setAnswers((prev) => {
      const current = Array.isArray(prev[qId]) ? (prev[qId] as string[]) : [];
      const next = current.includes(opt) ? current.filter((x) => x !== opt) : [...current, opt];
      return { ...prev, [qId]: next };
    });
  };

  if (isLoading || !data) return <div className="h-56 animate-pulse rounded-2xl bg-white p-8" />;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase text-indigo-600">
              Version v{data.assessment.activeVersionNumber} &bull; Deterministic FastAPI Grading
            </div>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">{data.assessment.title}</h1>
            <p className="mt-1 text-sm text-slate-600">{data.assessment.description}</p>
          </div>
          <div className="flex gap-3 text-xs font-semibold">
            <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-2 text-slate-700">
              <Clock className="h-4 w-4" /> {data.assessment.timeLimitMinutes} min
            </span>
            <span className="rounded-xl bg-indigo-50 px-3 py-2 text-indigo-700">
              Attempts: {data.attempts.length} / {data.assessment.maxAttempts}
            </span>
            <span className="rounded-xl bg-emerald-50 px-3 py-2 text-emerald-700">
              Pass: {data.assessment.passingScorePercent}%
            </span>
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="mt-4 flex items-center gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            {errorMsg}
          </div>
        )}

        {!activeAttempt && (
          <div className="mt-5">
            <button
              type="button"
              disabled={busy || data.attempts.length >= data.assessment.maxAttempts}
              onClick={() => void startAttempt()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {data.attempts.length >= data.assessment.maxAttempts ? 'Attempt Limit Reached' : 'Start Attempt'}
            </button>
          </div>
        )}
      </div>

      {/* Active Attempt Questions */}
      {activeAttempt && data.activeVersion && (
        <div className="space-y-4 rounded-2xl border border-indigo-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">Attempt #{activeAttempt.attemptNumber} In Progress</h2>
          {data.activeVersion.questionsSnapshot.map((q, idx) => (
            <div key={q.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex justify-between gap-2">
                <p className="font-semibold text-slate-900">
                  {idx + 1}. {q.prompt}
                </p>
                <span className="shrink-0 text-xs font-semibold text-slate-500">{q.points} pts</span>
              </div>

              {q.question_type === 'single_choice' && (
                <div className="mt-3 space-y-2">
                  {q.options.map((opt) => (
                    <label key={opt} className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
                      <input
                        type="radio"
                        name={q.id}
                        checked={answers[q.id] === opt}
                        onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                      />
                      {opt}
                    </label>
                  ))}
                </div>
              )}

              {q.question_type === 'multi_choice' && (
                <div className="mt-3 space-y-2">
                  {q.options.map((opt) => {
                    const selected = Array.isArray(answers[q.id]) && (answers[q.id] as string[]).includes(opt);
                    return (
                      <label key={opt} className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleMultiOption(q.id, opt)}
                        />
                        {opt}
                      </label>
                    );
                  })}
                </div>
              )}

              {q.question_type === 'short_answer' && (
                <textarea
                  rows={3}
                  value={typeof answers[q.id] === 'string' ? (answers[q.id] as string) : ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder="Write your detailed answer..."
                  className="mt-3 w-full rounded-xl border border-slate-300 p-3 text-sm"
                />
              )}
            </div>
          ))}

          <button
            type="button"
            disabled={busy}
            onClick={() => void submitAttempt()}
            className="rounded-xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy ? 'Grading via FastAPI...' : 'Submit Attempt'}
          </button>
        </div>
      )}

      {/* Latest Attempt Result & History */}
      {latestGraded && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <CheckCircle2 className={`h-5 w-5 ${latestGraded.passed ? 'text-emerald-600' : 'text-amber-600'}`} />
              Attempt #{latestGraded.attemptNumber} Result: {latestGraded.scorePercent}% (
              {latestGraded.passed ? 'PASSED' : latestGraded.status.toUpperCase()})
            </h2>
            <span className="text-sm font-semibold text-slate-600">
              {latestGraded.scorePoints} / {latestGraded.maxPoints} pts
            </span>
          </div>

          <div className="mt-4 space-y-2">
            {latestGraded.gradingBreakdownJson.map((b, i) => (
              <div key={b.question_id || i} className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5 text-xs">
                <span className="font-medium text-slate-800">{b.feedback}</span>
                <span className="font-bold text-slate-900">
                  {b.awarded_points} / {b.max_points} pts
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
