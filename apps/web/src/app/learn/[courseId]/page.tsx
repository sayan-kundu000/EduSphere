'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, CheckCircle2, ClipboardList, Download, FileCheck, Lock, PlayCircle } from 'lucide-react';
import { ApiClientError, apiFetch, getStoredAccessToken } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface CourseWorkspaceData {
  id: string;
  title: string;
  passingScorePercent: number;
  topics: Array<{
    id: string;
    title: string;
    lessons: Array<{
      id: string;
      title: string;
      lessonType: string;
      contentMarkdown: string;
      videoAssetId: string | null;
      attachmentAssetId: string | null;
      durationSeconds: number;
    }>;
  }>;
  assessments: Array<{ id: string; title: string; maxAttempts: number; passingScorePercent: number }>;
  assignments: Array<{ id: string; title: string; maxPoints: number; passingScorePercent: number }>;
}

interface ProgressResponse {
  courseId: string;
  enrollment: { progressPercent: number; status: string } | null;
  lessons: Array<{
    lessonId: string;
    title: string;
    status: string;
    watchedSeconds: number;
    unlocked: boolean;
    lockReasons: string[];
  }>;
}

interface EligibilityResponse {
  eligible: boolean;
  reasons: string[];
  completionPercent: number;
  assessmentScorePercent: number;
  assignmentScorePercent: number;
  finalScorePercent: number;
}

export default function LearnCoursePage() {
  const params = useParams<{ courseId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: course } = useQuery({
    queryKey: ['learn-course', params.courseId],
    queryFn: () => apiFetch<CourseWorkspaceData>(`/courses/${params.courseId}`),
    enabled: Boolean(user),
  });

  const { data: progress } = useQuery({
    queryKey: ['course-progress', params.courseId, user?.id],
    queryFn: () => apiFetch<ProgressResponse>(`/progress/courses/${params.courseId}`),
    enabled: Boolean(user),
  });

  const { data: eligibility } = useQuery({
    queryKey: ['cert-eligibility', params.courseId, user?.id],
    queryFn: () => apiFetch<EligibilityResponse>(`/certificates/eligibility/${params.courseId}`),
    enabled: Boolean(user),
  });

  const allLessons = course?.topics.flatMap((t) => t.lessons) ?? [];
  const activeLesson = allLessons.find((l) => l.id === selectedLessonId) || allLessons[0] || null;
  const activeProg = progress?.lessons.find((p) => p.lessonId === activeLesson?.id);

  useEffect(() => {
    let cancelled = false;
    async function fetchVideoToken() {
      setStreamUrl(null);
      if (!activeLesson?.videoAssetId || !activeProg?.unlocked) return;
      try {
        const res = await apiFetch<{ streamUrl: string }>('/integrations/video/playback-token', {
          method: 'POST',
          body: JSON.stringify({ lessonId: activeLesson.id }),
        });
        if (!cancelled) setStreamUrl(res.streamUrl);
      } catch {
        if (!cancelled) setStreamUrl(null);
      }
    }
    void fetchVideoToken();
    return () => {
      cancelled = true;
    };
  }, [activeLesson?.id, activeLesson?.videoAssetId, activeProg?.unlocked]);

  const completeLesson = async (lessonId: string) => {
    setBusy(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await apiFetch(`/progress/lessons/${lessonId}/heartbeat`, {
        method: 'POST',
        body: JSON.stringify({ watchedSecondsDelta: 60 }),
      });
      await apiFetch(`/progress/lessons/${lessonId}/complete`, { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['course-progress', params.courseId] });
      await queryClient.invalidateQueries({ queryKey: ['cert-eligibility', params.courseId] });
      await queryClient.invalidateQueries({ queryKey: ['my-enrollments'] });
      setFeedback('Lesson marked completed! Progress recalculated on server.');
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Unable to complete lesson');
    } finally {
      setBusy(false);
    }
  };

  const issueCertificate = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const cert = await apiFetch<{ verificationCode: string }>('/certificates/issue', {
        method: 'POST',
        body: JSON.stringify({ courseId: params.courseId }),
      });
      router.push(`/certificates/${cert.verificationCode}`);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Certificate verification failed');
    } finally {
      setBusy(false);
    }
  };

  const downloadAttachment = async (assetId: string) => {
    const token = getStoredAccessToken();
    const res = await fetch(`/api/v1/integrations/storage/${assetId}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lesson-resource.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!user) {
    return (
      <div className="rounded-2xl bg-white p-8 text-center">
        <Link href="/login" className="font-semibold text-indigo-600 underline">
          Sign in to open the lesson player
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Sidebar Curriculum */}
      <aside className="space-y-4 lg:col-span-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Course Progress</div>
          <h1 className="mt-1 text-lg font-bold text-slate-900">{course?.title || 'Loading...'}</h1>
          <div className="mt-3 flex items-center justify-between text-xs font-medium text-slate-600">
            <span>Completion</span>
            <span>{progress?.enrollment?.progressPercent ?? 0}%</span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full bg-indigo-600"
              style={{ width: `${progress?.enrollment?.progressPercent ?? 0}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="px-2 text-xs font-bold uppercase tracking-wide text-slate-500">Lessons</h2>
          <div className="mt-2 space-y-3">
            {course?.topics.map((topic) => (
              <div key={topic.id}>
                <div className="px-2 text-xs font-semibold text-slate-700">{topic.title}</div>
                <div className="mt-1 space-y-1">
                  {topic.lessons.map((lesson) => {
                    const st = progress?.lessons.find((p) => p.lessonId === lesson.id);
                    const isSelected = activeLesson?.id === lesson.id;
                    return (
                      <button
                        key={lesson.id}
                        type="button"
                        onClick={() => setSelectedLessonId(lesson.id)}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition ${
                          isSelected ? 'bg-indigo-50 font-semibold text-indigo-700' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          {st?.status === 'completed' ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                          ) : st?.unlocked ? (
                            <PlayCircle className="h-4 w-4 shrink-0 text-indigo-600" />
                          ) : (
                            <Lock className="h-4 w-4 shrink-0 text-amber-500" />
                          )}
                          <span className="truncate">{lesson.title}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Assessments & Assignments */}
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="px-1 text-xs font-bold uppercase tracking-wide text-slate-500">Assessments &amp; Labs</h2>
          {course?.assessments.map((a) => (
            <Link
              key={a.id}
              href={`/assessments/${a.id}`}
              className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40"
            >
              <span className="flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-indigo-600" />
                {a.title}
              </span>
              <span className="text-xs text-slate-500">{a.passingScorePercent}% pass</span>
            </Link>
          ))}
          {course?.assignments.map((asg) => (
            <Link
              key={asg.id}
              href={`/assignments/${asg.id}`}
              className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40"
            >
              <span className="flex items-center gap-2">
                <FileCheck className="h-4 w-4 text-emerald-600" />
                {asg.title}
              </span>
              <span className="text-xs text-slate-500">{asg.maxPoints} pts</span>
            </Link>
          ))}
        </div>

        {/* Certificate Eligibility Card */}
        {eligibility && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Award className="h-4 w-4 text-indigo-600" />
              Certificate Eligibility
            </h2>
            {eligibility.eligible ? (
              <div className="mt-3 space-y-3">
                <p className="text-xs text-emerald-700">
                  All requirements met! Final weighted score: <strong>{eligibility.finalScorePercent}%</strong>.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void issueCertificate()}
                  className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  Issue Verified Certificate
                </button>
              </div>
            ) : (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600">
                {eligibility.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </aside>

      {/* Main Lesson Player */}
      <section className="lg:col-span-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          {!activeLesson ? (
            <div className="py-12 text-center text-sm text-slate-500">Select a lesson to begin.</div>
          ) : !activeProg?.unlocked ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
              <Lock className="mx-auto h-10 w-10 text-amber-600" />
              <h2 className="mt-3 text-xl font-bold text-amber-950">Lesson Locked by Sequential Prerequisite Policy</h2>
              <p className="mt-2 text-sm text-amber-800">
                {activeProg?.lockReasons.join(' ') || 'Complete the previous required lesson to unlock this step.'}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold uppercase text-indigo-700">
                    {activeLesson.lessonType}
                  </span>
                  <h2 className="mt-2 text-2xl font-bold text-slate-900">{activeLesson.title}</h2>
                </div>
                {activeLesson.attachmentAssetId && (
                  <button
                    type="button"
                    onClick={() => void downloadAttachment(activeLesson.attachmentAssetId!)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-4 w-4" />
                    Study Guide
                  </button>
                )}
              </div>

              {activeLesson.videoAssetId && (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950">
                  {streamUrl ? (
                    <video controls className="aspect-video w-full" src={streamUrl}>
                      Your browser does not support HTML5 video playback.
                    </video>
                  ) : (
                    <div className="flex aspect-video items-center justify-center text-sm text-slate-400">
                      Authorizing signed video playback token...
                    </div>
                  )}
                </div>
              )}

              <div className="prose max-w-none whitespace-pre-wrap rounded-2xl bg-slate-50 p-5 text-sm leading-relaxed text-slate-800">
                {activeLesson.contentMarkdown}
              </div>

              {errorMsg && (
                <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
                  {errorMsg}
                </div>
              )}
              {feedback && <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{feedback}</div>}

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs font-medium text-slate-500">
                  Status: <strong className="uppercase text-slate-800">{activeProg?.status}</strong>
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void completeLesson(activeLesson.id)}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {activeProg?.status === 'completed' ? 'Completed (Re-sync)' : 'Mark Lesson Complete'}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
