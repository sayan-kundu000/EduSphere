'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Lock, Search } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface CourseItem {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: string;
  level: string;
  priceCents: number;
  sequentialLock: boolean;
  prerequisiteCourseId: string | null;
  instructorName: string | null;
}

export default function CoursesCatalogPage() {
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('');
  const [category, setCategory] = useState('');

  const { data: courses = [], isLoading, error } = useQuery({
    queryKey: ['courses', search, level, category],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (level) params.set('level', level);
      if (category) params.set('category', category);
      return apiFetch<CourseItem[]>(`/courses?${params.toString()}`);
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Course Catalog</h1>
          <p className="mt-1 text-sm text-slate-600">
            Browse published courses, check prerequisite tracks, and enroll securely.
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <div className="relative">
          <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search courses"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by keyword..."
            className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Categories</option>
          <option value="Cloud Architecture">Cloud Architecture</option>
          <option value="Security">Security</option>
          <option value="Databases">Databases</option>
        </select>

        <select
          aria-label="Filter by level"
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Levels</option>
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Failed to load catalog. Make sure the backend API is running.
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-5 md:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-56 animate-pulse rounded-2xl border border-slate-200 bg-white p-6" />
          ))}
        </div>
      ) : courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
          No courses match your current filters.
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-3">
          {courses.map((course) => (
            <Link
              key={course.id}
              href={`/courses/${course.slug}`}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-indigo-300 hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-indigo-700">{course.category}</span>
                  <span className="uppercase text-slate-500">{course.level}</span>
                </div>
                <h2 className="mt-3 text-lg font-bold text-slate-900">{course.title}</h2>
                <p className="mt-2 text-sm text-slate-600">{course.subtitle}</p>
              </div>
              <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{course.instructorName || 'Orion Faculty'}</span>
                  <span className="font-bold text-slate-900">
                    {course.priceCents === 0 ? 'Free' : `$${(course.priceCents / 100).toFixed(2)}`}
                  </span>
                </div>
                {course.sequentialLock && (
                  <div className="flex items-center gap-1.5 text-xs text-amber-700">
                    <Lock className="h-3.5 w-3.5" /> Sequential progression enforced
                  </div>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
