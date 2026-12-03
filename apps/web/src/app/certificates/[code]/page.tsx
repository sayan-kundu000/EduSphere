'use client';

import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Award, CheckCircle2, Printer, XCircle } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface CertificateVerifyResponse {
  valid: boolean;
  signatureValid: boolean;
  status: string;
  revocationReason: string | null;
  verificationCode: string;
  learnerName: string;
  courseTitle: string;
  finalScorePercent: number;
  issuedAt: string;
}

export default function CertificateVerifyPage() {
  const params = useParams<{ code: string }>();

  const { data, isLoading, error } = useQuery({
    queryKey: ['verify-cert', params.code],
    queryFn: () => apiFetch<CertificateVerifyResponse>(`/certificates/verify/${encodeURIComponent(params.code)}`),
  });

  if (isLoading) return <div className="h-64 animate-pulse rounded-2xl bg-white p-8" />;
  if (error || !data) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-white p-10 text-center">
        <XCircle className="mx-auto h-12 w-12 text-red-600" />
        <h1 className="mt-3 text-xl font-bold text-slate-900">Certificate Not Found</h1>
        <p className="mt-1 text-sm text-slate-600">No valid certificate matches code {params.code}.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-6">
      <div className="no-print flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-5 py-3 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold">
          {data.valid ? (
            <>
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <span className="text-emerald-700">Cryptographic HMAC-SHA256 Signature Verified</span>
            </>
          ) : (
            <>
              <XCircle className="h-5 w-5 text-red-600" />
              <span className="text-red-700">Certificate Status: {data.status.toUpperCase()}</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Printer className="h-4 w-4" />
          Print / Save PDF
        </button>
      </div>

      {/* Printable Certificate */}
      <div className="rounded-3xl border-4 border-indigo-900 bg-white p-10 text-center shadow-lg sm:p-14">
        <Award className="mx-auto h-14 w-14 text-indigo-600" />
        <div className="mt-3 text-xs font-bold uppercase tracking-[0.25em] text-indigo-700">
          EduSphere &bull; Orion LMS Credential
        </div>
        <h1 className="mt-3 text-3xl font-extrabold text-slate-900 sm:text-4xl">Certificate of Mastery</h1>
        <p className="mt-6 text-sm text-slate-600">This certifies that</p>
        <div className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">{data.learnerName}</div>
        <p className="mt-4 text-sm text-slate-600">has completed all required coursework and assessments for</p>
        <div className="mt-2 text-xl font-bold text-indigo-700">{data.courseTitle}</div>

        <div className="mt-8 grid gap-4 border-t border-slate-200 pt-6 text-xs text-slate-600 sm:grid-cols-3">
          <div>
            <div className="font-semibold uppercase text-slate-400">Final Score</div>
            <div className="mt-1 text-base font-bold text-slate-900">{data.finalScorePercent}%</div>
          </div>
          <div>
            <div className="font-semibold uppercase text-slate-400">Verification Code</div>
            <div className="mt-1 font-mono text-sm font-bold text-slate-900">{data.verificationCode}</div>
          </div>
          <div>
            <div className="font-semibold uppercase text-slate-400">Issued On</div>
            <div className="mt-1 text-sm font-bold text-slate-900">
              {new Date(data.issuedAt).toLocaleDateString()}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
