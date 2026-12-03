'use client';

import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Bell, Calendar, CheckCircle2, ExternalLink, Play } from 'lucide-react';
import { apiFetch, getStoredAccessToken } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface EnrollmentRow {
  enrollmentId: string;
  status: string;
  progressPercent: number;
  courseId: string;
  courseSlug: string;
  courseTitle: string;
  courseSubtitle: string;
  courseCategory: string;
  certificate: { verificationCode: string; finalScorePercent: number; status: string } | null;
}

interface NotificationRow {
  id: string;
  channel: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export default function LearnerDashboardPage() {
  const { user, loading } = useAuth();
  const queryClient = useQueryClient();

  const { data: enrollments = [], isLoading: loadingEnr } = useQuery({
    queryKey: ['my-enrollments', user?.id],
    queryFn: () => apiFetch<EnrollmentRow[]>('/enrollments/me'),
    enabled: Boolean(user),
  });

  const { data: notifications = [] } = useQuery({
    queryKey: ['my-notifications', user?.id],
    queryFn: () => apiFetch<NotificationRow[]>('/notifications'),
    enabled: Boolean(user),
  });

  const downloadCalendar = async () => {
    const token = getStoredAccessToken();
    const res = await fetch('/api/v1/notifications/calendar.ics', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'edusphere-deadlines.ics';
    a.click();
    URL.revokeObjectURL(url);
  };

  const markRead = async (id: string) => {
    await apiFetch(`/notifications/${id}/read`, { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: ['my-notifications'] });
  };

  if (loading) return <div className="h-40 animate-pulse rounded-2xl bg-white p-8" />;
  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
        <h1 className="text-xl font-bold text-slate-900">Sign in to view your learning dashboard</h1>
        <Link href="/login" className="mt-4 inline-block rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white">
          Go to Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Welcome back, {user.fullName}</h1>
          <p className="mt-1 text-sm text-slate-600">Track active enrollments, deadlines, grades, and verified certificates.</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void downloadCalendar()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Calendar className="h-4 w-4 text-indigo-600" />
            Export Deadlines (.ics)
          </button>
          <Link
            href="/courses"
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Browse Catalog
          </Link>
        </div>
      </div>

      {/* Enrolled Courses */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-900">My Enrolled Courses</h2>
        {loadingEnr ? (
          <div className="h-36 animate-pulse rounded-2xl bg-white" />
        ) : enrollments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-600">
            You have not enrolled in any courses yet. Visit the catalog to start learning.
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {enrollments.map((enr) => (
              <div key={enr.enrollmentId} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-indigo-700">{enr.courseCategory}</span>
                  <span className="uppercase text-emerald-700">{enr.status}</span>
                </div>
                <h3 className="mt-3 text-lg font-bold text-slate-900">{enr.courseTitle}</h3>
                <p className="mt-1 text-sm text-slate-600">{enr.courseSubtitle}</p>

                <div className="mt-4">
                  <div className="flex justify-between text-xs font-medium text-slate-600">
                    <span>Lesson Progress</span>
                    <span>{enr.progressPercent}%</span>
                  </div>
                  <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-indigo-600 transition-all"
                      style={{ width: `${enr.progressPercent}%` }}
                    />
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/learn/${enr.courseId}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                  >
                    <Play className="h-4 w-4" />
                    Open Workspace
                  </Link>
                  {enr.certificate && (
                    <Link
                      href={`/certificates/${enr.certificate.verificationCode}`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700"
                    >
                      <Award className="h-4 w-4" />
                      Certificate ({enr.certificate.finalScorePercent}%)
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Notifications & Sandbox Email Feed */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <Bell className="h-5 w-5 text-indigo-600" />
          Notifications &amp; Email Sandbox Feed
        </h2>
        <div className="mt-4 divide-y divide-slate-100">
          {notifications.length === 0 ? (
            <p className="py-4 text-sm text-slate-500">No notifications yet.</p>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className="flex items-start justify-between gap-4 py-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                      {n.channel}
                    </span>
                    <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{n.body}</p>
                </div>
                {!n.isRead ? (
                  <button
                    type="button"
                    onClick={() => void markRead(n.id)}
                    className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Mark read
                  </button>
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-emerald-600">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Read
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
