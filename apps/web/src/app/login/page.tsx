'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

const LoginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginForm = z.infer<typeof LoginSchema>;

const DEMO_ACCOUNTS = [
  { label: 'Learner (Aarav)', email: 'learner@edusphere.dev', dest: '/dashboard', role: 'learner' },
  { label: 'Instructor (Dr. Rohan)', email: 'instructor@edusphere.dev', dest: '/instructor', role: 'instructor' },
  { label: 'Course Author (Elena)', email: 'author@edusphere.dev', dest: '/instructor', role: 'course_author' },
  { label: 'Assessor (Marcus)', email: 'assessor@edusphere.dev', dest: '/assessor', role: 'assessor' },
  { label: 'Admin (Sayan)', email: 'admin@edusphere.dev', dest: '/admin', role: 'administrator' },
];

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const [busyEmail, setBusyEmail] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(LoginSchema),
  });

  const onSubmit = async (values: LoginForm) => {
    setServerError(null);
    try {
      const user = await login(values.email, values.password);
      if (user.role === 'administrator') router.push('/admin');
      else if (user.role === 'assessor') router.push('/assessor');
      else if (user.role === 'instructor' || user.role === 'course_author') router.push('/instructor');
      else router.push('/dashboard');
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to sign in');
    }
  };

  const quickDemoLogin = async (email: string, dest: string) => {
    setServerError(null);
    setBusyEmail(email);
    try {
      await login(email, 'Password123!');
      router.push(dest);
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Demo sign-in failed');
    } finally {
      setBusyEmail(null);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-8 py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">Sign in to EduSphere</h1>
        <p className="mt-1 text-sm text-slate-600">
          Authenticate with JWT access &amp; rotating refresh tokens enforced by Express + PostgreSQL.
        </p>

        {serverError && (
          <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-slate-700">
              Email address
            </label>
            <input
              id="email"
              type="email"
              {...register('email')}
              placeholder="learner@edusphere.dev"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
            />
            {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-slate-700">
              Password
            </label>
            <input
              id="password"
              type="password"
              {...register('password')}
              placeholder="••••••••"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
            />
            {errors.password && <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            {isSubmitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="mt-4 text-center text-sm text-slate-600">
          New learner?{' '}
          <Link href="/register" className="font-semibold text-indigo-600 hover:underline">
            Create an account
          </Link>
        </p>
      </div>

      {/* Synthetic Demo Role Switcher */}
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-6">
        <h2 className="text-sm font-bold uppercase tracking-wide text-indigo-900">
          Seeded Local Demo Accounts (Password: Password123!)
        </h2>
        <p className="mt-1 text-xs text-indigo-800">
          Click any role below to perform a real API login and explore that role&apos;s permissions and portal.
        </p>
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {DEMO_ACCOUNTS.map((acc) => (
            <button
              key={acc.email}
              type="button"
              disabled={busyEmail !== null}
              onClick={() => void quickDemoLogin(acc.email, acc.dest)}
              className="flex items-center justify-between rounded-xl border border-indigo-200 bg-white px-4 py-2.5 text-left text-sm transition hover:border-indigo-400 hover:bg-indigo-50"
            >
              <div>
                <div className="font-semibold text-slate-900">{acc.label}</div>
                <div className="text-xs text-slate-500">{acc.email}</div>
              </div>
              <span className="rounded-md bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                {busyEmail === acc.email ? '...' : acc.role}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
