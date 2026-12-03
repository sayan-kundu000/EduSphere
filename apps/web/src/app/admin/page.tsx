'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, AlertTriangle, RefreshCw, ShieldAlert, Users } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface AnalyticsOverview {
  liveEnrollmentsCount: number;
  liveCohort: {
    total_enrollments: number;
    mean_score_percent?: number;
    mean_progress_percent?: number;
  };
  syntheticBenchmark: {
    cohort_summary: {
      total_enrollments: number;
      mean_score_percent: number;
      mean_progress_percent: number;
      score_distribution: Record<string, number>;
    };
    at_risk: {
      at_risk_count: number;
      high_risk_count: number;
      learners: Array<{
        learner_name: string;
        course_title: string;
        risk_score: number;
        risk_tier: string;
        reasons: string[];
      }>;
    };
  };
}

interface BackgroundJobRow {
  id: string;
  jobName: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
}

interface IncidentItem {
  id: string;
  title: string;
  symptom: string;
  rootCause: string;
  fixImplemented: string;
}

export default function AdminAnalyticsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'administrator';

  const { data: analytics } = useQuery({
    queryKey: ['admin-analytics', user?.id],
    queryFn: () => apiFetch<AnalyticsOverview>('/admin/analytics/overview'),
    enabled: Boolean(user && ['administrator', 'instructor', 'course_author', 'assessor'].includes(user.role)),
  });

  const { data: usersList = [] } = useQuery({
    queryKey: ['admin-users', user?.id],
    queryFn: () => apiFetch<Array<{ id: string; fullName: string; email: string; role: string }>>('/admin/users'),
    enabled: isAdmin,
  });

  const { data: jobs = [] } = useQuery({
    queryKey: ['admin-jobs', user?.id],
    queryFn: () => apiFetch<BackgroundJobRow[]>('/admin/jobs'),
    enabled: isAdmin,
  });

  const { data: playbook = [] } = useQuery({
    queryKey: ['incident-playbook', user?.id],
    queryFn: () => apiFetch<IncidentItem[]>('/incidents/playbook'),
    enabled: Boolean(user && ['administrator', 'instructor', 'assessor'].includes(user.role)),
  });

  const simulateJobFailure = async () => {
    await apiFetch('/admin/jobs/simulate-failure', { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: ['admin-jobs'] });
  };

  const retryJob = async (id: string) => {
    await apiFetch(`/admin/jobs/${id}/retry`, { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: ['admin-jobs'] });
  };

  if (!user || !['administrator', 'instructor', 'course_author', 'assessor'].includes(user.role)) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center text-sm text-amber-900">
        Sign in with a staff or administrator account to access cohort analytics.
      </div>
    );
  }

  const cohort = analytics?.syntheticBenchmark.cohort_summary;
  const atRisk = analytics?.syntheticBenchmark.at_risk;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Learning Analytics &amp; Operations Console</h1>
        <p className="mt-1 text-sm text-slate-600">
          Powered by Python FastAPI transparent rule-based cohort analytics, dead-letter job recovery, and incident RCA.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase text-slate-500">Live DB Enrollments</div>
          <div className="mt-2 text-3xl font-extrabold text-slate-900">{analytics?.liveEnrollmentsCount ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase text-slate-500">Benchmark Cohort Size</div>
          <div className="mt-2 text-3xl font-extrabold text-indigo-600">{cohort?.total_enrollments ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase text-slate-500">Cohort Mean Score</div>
          <div className="mt-2 text-3xl font-extrabold text-emerald-600">{cohort?.mean_score_percent ?? 0}%</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase text-slate-500">At-Risk Learners Flagged</div>
          <div className="mt-2 text-3xl font-extrabold text-amber-600">{atRisk?.at_risk_count ?? 0}</div>
        </div>
      </div>

      {/* At-Risk Learners */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <AlertTriangle className="h-5 w-5 text-amber-600" />
          Explainable At-Risk Learner Indicators (FastAPI Rule Engine)
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2">Learner</th>
                <th className="py-2">Course</th>
                <th className="py-2">Risk Tier</th>
                <th className="py-2">Rule Factors</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(atRisk?.learners || []).slice(0, 8).map((l, idx) => (
                <tr key={idx}>
                  <td className="py-2.5 font-semibold text-slate-900">{l.learner_name}</td>
                  <td className="py-2.5 text-slate-600">{l.course_title}</td>
                  <td className="py-2.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold uppercase ${
                        l.risk_tier === 'high' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'
                      }`}
                    >
                      {l.risk_tier} ({l.risk_score})
                    </span>
                  </td>
                  <td className="py-2.5 text-xs text-slate-600">{l.reasons.join(' • ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {isAdmin && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Users & RBAC */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Users className="h-5 w-5 text-indigo-600" />
              Platform Users &amp; RBAC Roles
            </h2>
            <div className="mt-4 divide-y divide-slate-100 text-sm">
              {usersList.map((u) => (
                <div key={u.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-semibold text-slate-900">{u.fullName}</div>
                    <div className="text-xs text-slate-500">{u.email}</div>
                  </div>
                  <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-semibold uppercase text-indigo-700">
                    {u.role}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Background Jobs & Dead-Letter Recovery */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                <Activity className="h-5 w-5 text-emerald-600" />
                Background Jobs &amp; Recovery
              </h2>
              <button
                type="button"
                onClick={() => void simulateJobFailure()}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                Simulate Failed Job
              </button>
            </div>
            <div className="mt-4 space-y-2.5">
              {jobs.length === 0 ? (
                <p className="text-sm text-slate-500">No background jobs logged yet.</p>
              ) : (
                jobs.slice(0, 6).map((job) => (
                  <div key={job.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
                    <div>
                      <div className="font-bold text-slate-900">{job.jobName}</div>
                      <div className="text-slate-500">
                        Status: <strong>{job.status}</strong> (attempts {job.attempts}/{job.maxAttempts})
                      </div>
                      {job.lastError && <div className="text-red-600">{job.lastError}</div>}
                    </div>
                    {job.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => void retryJob(job.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Recover
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* Incident Playbook (Assessment 15) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <ShieldAlert className="h-5 w-5 text-indigo-600" />
          Incident RCA Playbook &amp; Safeguards (Assessment 15)
        </h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {playbook.map((inc) => (
            <div key={inc.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <div className="font-bold text-indigo-700">{inc.id}: {inc.title}</div>
              <p className="mt-1 text-slate-700"><strong>Root Cause:</strong> {inc.rootCause}</p>
              <p className="mt-1 text-emerald-800"><strong>Fix:</strong> {inc.fixImplemented}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
