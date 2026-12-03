'use client';

import { ExternalLink, FileJson, Server } from 'lucide-react';

export default function ApiDocsPortalPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">EduSphere OpenAPI 3.1 &amp; Swagger Explorer</h1>
          <p className="mt-1 text-sm text-slate-600">
            Interactive API specification served by Express API and proxied through Next.js on localhost:3000.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/docs"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <ExternalLink className="h-4 w-4" />
            Open Swagger UI
          </a>
          <a
            href="/api/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileJson className="h-4 w-4" />
            OpenAPI JSON
          </a>
          <a
            href="http://127.0.0.1:8000/docs"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Server className="h-4 w-4" />
            FastAPI Docs (:8000)
          </a>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <iframe title="EduSphere Swagger UI" src="/api/docs" className="h-[760px] w-full border-0" />
      </div>
    </div>
  );
}
