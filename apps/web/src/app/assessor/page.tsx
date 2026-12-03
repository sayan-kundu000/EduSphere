'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ClipboardCheck } from 'lucide-react';
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface SubmissionQueueItem {
  id: string;
  assignmentTitle: string;
  courseTitle: string;
  learnerName: string;
  learnerEmail: string;
  status: string;
  scorePercent: number | null;
  contentText: string;
  submissionUrl: string | null;
  rubricJson: Array<{ criterion_id: string; title: string; max_points: number; weight: number }>;
}

interface PendingAttemptItem {
  id: string;
  assessmentTitle: string;
  learnerName: string;
  status: string;
  maxPoints: number;
  answersJson: Record<string, unknown>;
}

export default function AssessorWorkbenchPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [activeSubId, setActiveSubId] = useState<string | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['grading-queue', user?.id],
    queryFn: () =>
      apiFetch<{ submissions: SubmissionQueueItem[]; pendingAttempts: PendingAttemptItem[] }>('/grading/queue'),
    enabled: Boolean(user && ['assessor', 'instructor', 'administrator'].includes(user.role)),
  });

  if (!user || !['assessor', 'instructor', 'administrator'].includes(user.role)) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center text-sm text-amber-900">
        Grading Workbench requires Assessor, Instructor, or Administrator role.
      </div>
    );
  }

  const activeSub = data?.submissions.find((s) => s.id === activeSubId) || data?.submissions[0] || null;

  const submitGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSub) return;
    setMsg(null);
    setErr(null);
    try {
      const payload = {
        scores: activeSub.rubricJson.map((c) => ({
          criterion_id: c.criterion_id,
          awarded_points: scores[c.criterion_id] ?? Math.round(c.max_points * 0.85),
          comment: 'Reviewed via EduSphere Assessor Workbench',
        })),
        feedback: feedback || 'Strong technical architecture and clear database design.',
      };
      const graded = await apiFetch<{ scorePercent: number; passed: boolean }>(
        `/grading/submissions/${activeSub.id}/grade`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      setMsg(`Submission graded via FastAPI rubric aggregator: ${graded.scorePercent}% (${graded.passed ? 'Passed' : 'Failed'}).`);
      setFeedback('');
      await queryClient.invalidateQueries({ queryKey: ['grading-queue'] });
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : 'Grading failed');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-3xl font-bold text-slate-900">
          <ClipboardCheck className="h-7 w-7 text-indigo-600" />
          Assessor Rubric Grading Workbench
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Review learner assignment submissions, apply weighted rubric scores via FastAPI, and record audited feedback.
        </p>
      </div>

      {err && <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{msg}</div>}

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-2xl bg-white" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
              Assignment Submissions ({data?.submissions.length ?? 0})
            </h2>
            {data?.submissions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                No assignment submissions waiting in queue yet.
              </div>
            ) : (
              data?.submissions.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setActiveSubId(sub.id)}
                  className={`w-full rounded-2xl border p-4 text-left transition ${
                    activeSub?.id === sub.id
                      ? 'border-indigo-400 bg-indigo-50/50'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-indigo-700">{sub.courseTitle}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 uppercase text-slate-700">
                      {sub.status} {sub.scorePercent !== null ? `(${sub.scorePercent}%)` : ''}
                    </span>
                  </div>
                  <div className="mt-1 font-bold text-slate-900">{sub.assignmentTitle}</div>
                  <div className="text-xs text-slate-500">
                    {sub.learnerName} ({sub.learnerEmail})
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="lg:col-span-7">
            {activeSub ? (
              <form onSubmit={submitGrade} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">{activeSub.assignmentTitle}</h2>
                  <p className="text-xs text-slate-500">
                    Learner: {activeSub.learnerName} &bull; Status: {activeSub.status}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-800 whitespace-pre-wrap">
                  {activeSub.contentText || 'No text content provided.'}
                </div>
                {activeSub.submissionUrl && (
                  <div className="text-xs text-indigo-600">External URL: {activeSub.submissionUrl}</div>
                )}

                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Rubric Criteria</h3>
                  {activeSub.rubricJson.map((crit) => {
                    const val = scores[crit.criterion_id] ?? Math.round(crit.max_points * 0.85);
                    return (
                      <div key={crit.criterion_id} className="rounded-xl border border-slate-200 p-3">
                        <div className="flex justify-between text-sm font-semibold">
                          <span>
                            {crit.title} (weight {crit.weight})
                          </span>
                          <span>
                            {val} / {crit.max_points}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={crit.max_points}
                          value={val}
                          onChange={(e) =>
                            setScores((prev) => ({ ...prev, [crit.criterion_id]: Number(e.target.value) }))
                          }
                          className="mt-2 w-full"
                        />
                      </div>
                    );
                  })}
                </div>

                <div>
                  <label htmlFor="assessor-feedback" className="block text-sm font-medium text-slate-700">
                    Assessor Feedback
                  </label>
                  <textarea
                    id="assessor-feedback"
                    rows={3}
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    placeholder="Provide actionable rubric feedback..."
                    className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Save Grade &amp; Notify Learner
                </button>
              </form>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                Select a submission from the left to begin rubric evaluation.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
