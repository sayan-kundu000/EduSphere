'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CreditCard, FileText, History, Lock, PlayCircle } from 'lucide-react';
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface CourseDetail {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  category: string;
  level: string;
  priceCents: number;
  passingScorePercent: number;
  currentVersion: number;
  sequentialLock: boolean;
  topics: Array<{
    id: string;
    title: string;
    summary: string;
    lessons: Array<{ id: string; title: string; lessonType: string; durationSeconds: number; isPreview: boolean }>;
  }>;
  assessments: Array<{ id: string; title: string; maxAttempts: number; passingScorePercent: number }>;
  assignments: Array<{ id: string; title: string; maxPoints: number; passingScorePercent: number }>;
  versions: Array<{ id: string; versionNumber: number; changeSummary: string; createdAt: string }>;
}

interface MyEnrollment {
  courseId: string;
  status: string;
  progressPercent: number;
}

export default function CourseDetailPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: course, isLoading } = useQuery({
    queryKey: ['course-detail', params.slug],
    queryFn: () => apiFetch<CourseDetail>(`/courses/${params.slug}`),
  });

  const { data: myEnrollments = [] } = useQuery({
    queryKey: ['my-enrollments', user?.id],
    queryFn: () => apiFetch<MyEnrollment[]>('/enrollments/me'),
    enabled: Boolean(user),
  });

  const enrollment = course ? myEnrollments.find((e) => e.courseId === course.id) : undefined;

  const handleFreeEnroll = async () => {
    if (!course) return;
    if (!user) {
      router.push('/login');
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await apiFetch('/enrollments', {
        method: 'POST',
        body: JSON.stringify({ courseId: course.id }),
      });
      await queryClient.invalidateQueries({ queryKey: ['my-enrollments'] });
      setStatusMessage('Enrolled successfully! Opening learning workspace...');
      router.push(`/learn/${course.id}`);
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Enrollment failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSandboxCheckout = async () => {
    if (!course) return;
    if (!user) {
      router.push('/login');
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const checkout = await apiFetch<{
        providerSessionId: string;
        sandboxWebhookDemo: { samplePayload: unknown; signatureHeader: string };
      }>('/enrollments/checkout', {
        method: 'POST',
        body: JSON.stringify({
          courseId: course.id,
          idempotencyKey: `web-pay-${user.id}-${course.id}-${Date.now()}`,
        }),
      });

      // Simulate signed webhook callback from Sandbox Payment Provider
      await apiFetch('/enrollments/webhooks/payment', {
        method: 'POST',
        headers: {
          'X-Payment-Signature': checkout.sandboxWebhookDemo.signatureHeader,
        },
        body: JSON.stringify(checkout.sandboxWebhookDemo.samplePayload),
      });

      await queryClient.invalidateQueries({ queryKey: ['my-enrollments'] });
      setStatusMessage(`Payment sandbox verified (${checkout.providerSessionId})! Enrollment activated.`);
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Checkout failed');
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) {
    return <div className="h-64 animate-pulse rounded-2xl bg-white p-8" />;
  }

  if (!course) {
    return <div className="rounded-2xl bg-white p-8 text-slate-600">Course not found.</div>;
  }

  return (
    <div className="space-y-8">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-start">
          <div className="max-w-3xl space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="rounded-full bg-indigo-50 px-3 py-1 text-indigo-700">{course.category}</span>
              <span className="rounded-full bg-slate-100 px-3 py-1 uppercase text-slate-700">{course.level}</span>
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">
                Pass threshold: {course.passingScorePercent}%
              </span>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">v{course.currentVersion}</span>
            </div>
            <h1 className="text-3xl font-extrabold text-slate-900">{course.title}</h1>
            <p className="text-base text-slate-600">{course.subtitle}</p>
            <p className="pt-2 text-sm leading-relaxed text-slate-700">{course.description}</p>
          </div>

          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-slate-50 p-6">
            <div className="text-2xl font-extrabold text-slate-900">
              {course.priceCents === 0 ? 'Free Enrollment' : `$${(course.priceCents / 100).toFixed(2)} (Sandbox)`}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Includes lessons, versioned assessments, rubric grading, and HMAC-signed certificate.
            </p>

            {errorMessage && (
              <div role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-xs text-red-700">
                {errorMessage}
              </div>
            )}
            {statusMessage && (
              <div className="mt-3 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-700">{statusMessage}</div>
            )}

            <div className="mt-5 space-y-2">
              {enrollment ? (
                <Link
                  href={`/learn/${course.id}`}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Continue Learning ({enrollment.progressPercent}%)
                </Link>
              ) : course.priceCents === 0 ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleFreeEnroll()}
                  className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busy ? 'Enrolling...' : 'Enroll Now (Free)'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSandboxCheckout()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <CreditCard className="h-4 w-4" />
                  {busy ? 'Verifying Sandbox Webhook...' : 'Pay & Enroll (Payment Sandbox)'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Syllabus & Versions */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <h2 className="text-xl font-bold text-slate-900">Curriculum Hierarchy</h2>
          {course.topics.map((topic) => (
            <div key={topic.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-base font-bold text-slate-900">{topic.title}</h3>
              <p className="mt-1 text-sm text-slate-600">{topic.summary}</p>
              <ul className="mt-4 divide-y divide-slate-100">
                {topic.lessons.map((lesson) => (
                  <li key={lesson.id} className="flex items-center justify-between py-2.5 text-sm">
                    <span className="flex items-center gap-2 font-medium text-slate-800">
                      {lesson.lessonType === 'video' ? (
                        <PlayCircle className="h-4 w-4 text-indigo-600" />
                      ) : (
                        <FileText className="h-4 w-4 text-slate-500" />
                      )}
                      {lesson.title}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-slate-500">
                      {lesson.isPreview && (
                        <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">Preview</span>
                      )}
                      {!enrollment && !lesson.isPreview && <Lock className="h-3.5 w-3.5 text-slate-400" />}
                      {Math.ceil(lesson.durationSeconds / 60)} min
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <History className="h-4 w-4 text-indigo-600" />
              Course Change History
            </h2>
            <ul className="mt-3 space-y-3">
              {course.versions.map((v) => (
                <li key={v.id} className="rounded-xl bg-slate-50 p-3 text-xs">
                  <div className="font-bold text-slate-900">Version {v.versionNumber}</div>
                  <div className="mt-0.5 text-slate-600">{v.changeSummary}</div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
