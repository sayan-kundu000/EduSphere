'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSpreadsheet, Plus, Rocket } from 'lucide-react';
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface StaffCourse {
  id: string;
  slug: string;
  title: string;
  category: string;
  level: string;
  status: string;
  currentVersion: number;
  priceCents: number;
}

export default function InstructorStudioPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [category, setCategory] = useState('Cloud Architecture');
  const [level, setLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate');
  const [description, setDescription] = useState('');
  const [priceDollars, setPriceDollars] = useState('0');

  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [topicTitle, setTopicTitle] = useState('');
  const [lessonTopicId, setLessonTopicId] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonMarkdown, setLessonMarkdown] = useState('');

  const [csvCourseId, setCsvCourseId] = useState('22222222-2222-4222-8222-222222222201');
  const [csvAssessmentId, setCsvAssessmentId] = useState('55555555-5555-4555-8555-555555555501');
  const [csvText, setCsvText] = useState(
    'prompt,question_type,options,correct_answers,points,partial_credit\n' +
      '"Which HTTP code indicates resource conflict?",single_choice,"200|404|409|500","409",20,false'
  );

  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: courses = [] } = useQuery({
    queryKey: ['staff-courses', user?.id],
    queryFn: () => apiFetch<StaffCourse[]>('/courses?includeDrafts=true&pageSize=30'),
    enabled: Boolean(user),
  });

  const { data: selectedCourseDetail } = useQuery({
    queryKey: ['staff-course-detail', selectedCourseId],
    queryFn: () =>
      apiFetch<{ topics: Array<{ id: string; title: string }>; assessments: Array<{ id: string; title: string }> }>(
        `/courses/${selectedCourseId}`
      ),
    enabled: Boolean(selectedCourseId),
  });

  if (!user || !['course_author', 'instructor', 'administrator'].includes(user.role)) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center text-sm text-amber-900">
        Author Studio requires Instructor, Course Author, or Administrator role.
      </div>
    );
  }

  const createCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setErrorMsg(null);
    try {
      const created = await apiFetch<StaffCourse>('/courses', {
        method: 'POST',
        body: JSON.stringify({
          title,
          slug,
          category,
          level,
          description,
          priceCents: Math.round(Number(priceDollars || 0) * 100),
          sequentialLock: true,
        }),
      });
      setTitle('');
      setSlug('');
      setDescription('');
      setSelectedCourseId(created.id);
      setMessage(`Created draft course "${created.title}" (v${created.currentVersion}).`);
      await queryClient.invalidateQueries({ queryKey: ['staff-courses'] });
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to create course');
    }
  };

  const publishCourse = async (courseId: string) => {
    setMessage(null);
    setErrorMsg(null);
    try {
      const pub = await apiFetch<StaffCourse>(`/courses/${courseId}/publish`, { method: 'POST' });
      setMessage(`Published "${pub.title}" (v${pub.currentVersion}) to catalog.`);
      await queryClient.invalidateQueries({ queryKey: ['staff-courses'] });
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Publish failed');
    }
  };

  const addTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId) return;
    setErrorMsg(null);
    try {
      const created = await apiFetch<{ id: string; title: string }>(`/courses/${selectedCourseId}/topics`, {
        method: 'POST',
        body: JSON.stringify({ title: topicTitle }),
      });
      setTopicTitle('');
      setLessonTopicId(created.id);
      setMessage(`Added topic "${created.title}".`);
      await queryClient.invalidateQueries({ queryKey: ['staff-course-detail', selectedCourseId] });
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Add topic failed');
    }
  };

  const addLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId || !lessonTopicId) return;
    setErrorMsg(null);
    try {
      await apiFetch(`/courses/${selectedCourseId}/lessons`, {
        method: 'POST',
        body: JSON.stringify({
          topicId: lessonTopicId,
          title: lessonTitle,
          lessonType: 'reading',
          contentMarkdown: lessonMarkdown,
          durationSeconds: 300,
        }),
      });
      setLessonTitle('');
      setLessonMarkdown('');
      setMessage('Added lesson to module!');
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Add lesson failed');
    }
  };

  const importCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ importedCount: number; newVersionNumber: number }>(
        `/courses/${csvCourseId}/import-questions-csv`,
        {
          method: 'POST',
          body: JSON.stringify({ assessmentId: csvAssessmentId, csvText }),
        }
      );
      setMessage(
        `FastAPI validated & imported ${res.importedCount} questions into Assessment Version v${res.newVersionNumber}!`
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'CSV import failed');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Instructor &amp; Course Author Studio</h1>
        <p className="mt-1 text-sm text-slate-600">
          Author courses, manage curriculum hierarchy, publish versioned snapshots, and import question banks via FastAPI.
        </p>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {errorMsg}
        </div>
      )}
      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">{message}</div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Create Course */}
        <form onSubmit={createCourse} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Plus className="h-5 w-5 text-indigo-600" />
            Create New Course
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Course Title"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
              placeholder="url-slug-name"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Category"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as 'beginner' | 'intermediate' | 'advanced')}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
            <input
              type="number"
              min="0"
              value={priceDollars}
              onChange={(e) => setPriceDollars(e.target.value)}
              placeholder="Price ($)"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <textarea
            required
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Course learning outcomes and overview..."
            className="w-full rounded-xl border border-slate-300 p-3 text-sm"
          />
          <button
            type="submit"
            className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Save Course Draft
          </button>
        </form>

        {/* Course Builder: Topics & Lessons */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">Curriculum Builder (Topics &amp; Lessons)</h2>
          <select
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Select a course to add topics/lessons...</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} ({c.status} v{c.currentVersion})
              </option>
            ))}
          </select>

          <form onSubmit={addTopic} className="flex gap-2">
            <input
              required
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              placeholder="New Module / Topic Title"
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={!selectedCourseId}
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              Add Topic
            </button>
          </form>

          <form onSubmit={addLesson} className="space-y-3 border-t border-slate-100 pt-3">
            <select
              value={lessonTopicId}
              onChange={(e) => setLessonTopicId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Select Topic...</option>
              {(selectedCourseDetail?.topics || []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
            <input
              required
              value={lessonTitle}
              onChange={(e) => setLessonTitle(e.target.value)}
              placeholder="Lesson Title"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              rows={2}
              value={lessonMarkdown}
              onChange={(e) => setLessonMarkdown(e.target.value)}
              placeholder="Lesson Markdown content..."
              className="w-full rounded-xl border border-slate-300 p-2.5 text-sm"
            />
            <button
              type="submit"
              disabled={!lessonTopicId}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              Add Lesson
            </button>
          </form>
        </div>
      </div>

      {/* Course Inventory Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">Course Governance &amp; Publishing</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2">Course</th>
                <th className="py-2">Category</th>
                <th className="py-2">Status</th>
                <th className="py-2">Version</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {courses.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 font-semibold text-slate-900">{c.title}</td>
                  <td className="py-3 text-slate-600">{c.category}</td>
                  <td className="py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase ${
                        c.status === 'published' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="py-3 text-slate-600">v{c.currentVersion}</td>
                  <td className="flex justify-end gap-2 py-3">
                    <Link
                      href={`/courses/${c.slug}`}
                      className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700"
                    >
                      Preview
                    </Link>
                    <button
                      type="button"
                      onClick={() => void publishCourse(c.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white"
                    >
                      <Rocket className="h-3.5 w-3.5" />
                      Publish Snapshot
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* CSV Question Bank Importer */}
      <form onSubmit={importCsv} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
          CSV Assessment Question Bank Importer (FastAPI Validated)
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            value={csvCourseId}
            onChange={(e) => setCsvCourseId(e.target.value)}
            placeholder="Course UUID"
            className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
          />
          <input
            value={csvAssessmentId}
            onChange={(e) => setCsvAssessmentId(e.target.value)}
            placeholder="Assessment UUID"
            className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
          />
        </div>
        <textarea
          rows={4}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs"
        />
        <button
          type="submit"
          className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          Validate &amp; Publish New Assessment Version
        </button>
      </form>
    </div>
  );
}
