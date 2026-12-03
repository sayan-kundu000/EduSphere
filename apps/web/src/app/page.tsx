'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Cpu,
  Database,
  Lock,
  PlayCircle,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface CourseCard {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: string;
  level: string;
  priceCents: number;
  instructorName: string | null;
}

export default function HomePage() {
  const router = useRouter();
  const [certCode, setCertCode] = useState('');

  const { data: courses = [], isLoading } = useQuery({
    queryKey: ['featured-courses'],
    queryFn: () => apiFetch<CourseCard[]>('/courses?page=1&pageSize=6'),
  });

  return (
    <div className="space-y-12 pb-12">
      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-3xl bg-slate-900 px-6 py-12 text-white shadow-xl sm:px-12 sm:py-16">
        <div className="max-w-3xl space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/20 px-3.5 py-1 text-xs font-semibold tracking-wide text-indigo-200">
            <ShieldCheck className="h-4 w-4" />
            ORION LMS • ENTERPRISE LEARNING & ASSESSMENT PLATFORM
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">
            Build, teach, assess, and certify with <span className="text-indigo-400">server-verified integrity</span>.
          </h1>
          <p className="text-base leading-relaxed text-slate-300 sm:text-lg">
            EduSphere pairs a Next.js App Router portal with a modular Express.js REST API, transactional PostgreSQL
            constraints, and a Python FastAPI service for deterministic grading and transparent cohort analytics.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/courses"
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500"
            >
              <BookOpen className="h-4 w-4" />
              Explore Course Catalog
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-600 bg-slate-800/70 px-5 py-3 text-sm font-semibold text-slate-100 transition hover:bg-slate-800"
            >
              <PlayCircle className="h-4 w-4" />
              Interactive Role Demo Sign-In
            </Link>
            <Link
              href="/api-docs"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 px-4 py-3 text-sm font-medium text-slate-300 transition hover:bg-slate-800"
            >
              OpenAPI / Swagger
            </Link>
          </div>
        </div>
      </section>

      {/* Architecture Highlights */}
      <section className="grid gap-5 md:grid-cols-4">
        {[
          {
            icon: Lock,
            title: 'Server-Enforced Locks',
            desc: 'Sequential lesson prerequisites, attempt limits with FOR UPDATE locks, and signed video playback.',
          },
          {
            icon: Cpu,
            title: 'FastAPI Grading Engine',
            desc: 'Deterministic basis-point MCQ grading, weighted rubric aggregation, CSV validation, and at-risk scoring.',
          },
          {
            icon: Database,
            title: 'PostgreSQL Integrity',
            desc: '20 normalized tables with unique constraints, versioned snapshots, audit trails, and idempotency keys.',
          },
          {
            icon: Award,
            title: 'HMAC Certificates',
            desc: 'Certificates issue strictly after server verification of 100% progress and passing scores.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-3 inline-flex rounded-xl bg-indigo-50 p-2.5 text-indigo-600">
                <Icon className="h-5 w-5" />
              </div>
              <h2 className="text-base font-bold text-slate-900">{card.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{card.desc}</p>
            </div>
          );
        })}
      </section>

      {/* Featured Catalog */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Featured Learning Tracks</h2>
            <p className="text-sm text-slate-600">Enroll in free or sandbox-paid courses with full curriculum tracking.</p>
          </div>
          <Link href="/courses" className="text-sm font-semibold text-indigo-600 hover:text-indigo-700">
            View all courses &rarr;
          </Link>
        </div>

        {isLoading ? (
          <div className="grid gap-5 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-52 animate-pulse rounded-2xl border border-slate-200 bg-white p-6" />
            ))}
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-3">
            {courses.map((course) => (
              <Link
                key={course.id}
                href={`/courses/${course.slug}`}
                className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-indigo-300 hover:shadow-md"
              >
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">{course.category}</span>
                    <span className="uppercase text-indigo-600">{course.level}</span>
                  </div>
                  <h3 className="mt-3 text-lg font-bold text-slate-900 group-hover:text-indigo-600">{course.title}</h3>
                  <p className="mt-2 line-clamp-2 text-sm text-slate-600">{course.subtitle}</p>
                </div>
                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-sm">
                  <span className="font-medium text-slate-500">
                    {course.instructorName ? `By ${course.instructorName}` : 'Orion Faculty'}
                  </span>
                  <span className="font-bold text-slate-900">
                    {course.priceCents === 0 ? 'Free' : `$${(course.priceCents / 100).toFixed(2)}`}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Public Certificate Verification */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              Public Credential Verification
            </div>
            <h2 className="text-xl font-bold text-slate-900">Verify an EduSphere Certificate</h2>
            <p className="text-sm text-slate-600">
              Enter a certificate verification code (for example <code className="rounded bg-slate-100 px-1.5 py-0.5">EDU-...</code>) to inspect its HMAC-SHA256 cryptographic signature and status.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (certCode.trim()) router.push(`/certificates/${encodeURIComponent(certCode.trim())}`);
            }}
            className="flex w-full max-w-md gap-2"
          >
            <input
              type="text"
              aria-label="Certificate verification code"
              value={certCode}
              onChange={(e) => setCertCode(e.target.value)}
              placeholder="Enter EDU-XXXXXXXXXXXX"
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Verify
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
